"""Automated verification suite for FocusLock backend, economy, anti-excuse validator, API, and vision."""

from __future__ import annotations

import asyncio
import io
import json
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image
import websockets

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from backend.accountability import AccountabilityEngine, validate_reason
from backend.ai_vision import LocalVisionEngine
from backend.config import QUIT_CONFIRM_PHRASE
from backend.db import FocusDB
from backend.server import FocusServer
from backend.win_tracker import AlarmController


class SilentAlarm(AlarmController):
    """Test double that records calls without beeping during automated tests."""

    def __init__(self) -> None:
        super().__init__()
        self.events: list[str] = []

    def start_alarm(self, enabled: bool = True) -> None:
        self.events.append("start_alarm")

    def stop_alarm(self) -> None:
        self.events.append("stop_alarm")

    def play_chime(self, kind: str = "warning") -> None:
        self.events.append(f"chime:{kind}")

    def speak(self, text: str, enabled: bool = True, min_interval: float = 12.0) -> None:
        self.events.append("speak")


def test_reason_validator() -> None:
    bad_cases = [
        "",
        "too short",
        "asdfghjkl qwerty zxcvbnm ok",
        "sorry sorry sorry sorry sorry sorry",
        "eeeeeeeeeeeeeeeeee ok fine yeah",
        "12345678901234567890123456",
    ]
    for txt in bad_cases:
        ok, _ = validate_reason(txt, min_chars=20)
        assert not ok, f"Expected gibberish to be rejected: {txt!r}"

    ok, err = validate_reason("I picked up my phone to answer a message from my friend.", min_chars=20)
    assert ok, f"Expected honest reason to pass, got: {err}"
    print("[PASS] Anti-gibberish reason validator")


def test_economy_debt_and_breach_lifecycle() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = FocusDB(Path(td) / "test.db")
        try:
            alarm = SilentAlarm()
            eng = AccountabilityEngine(db, alarm=alarm)
            # Shorten cooldown for fast test
            db.update_settings({"breach_cooldown_seconds": 0, "require_camera_return": False})

            # Start 2-hour session
            snap = eng.start_session("Physics Exam", goal_minutes=120)
            assert snap["state"] == "FOCUSED"

            # Simulate 30m focused -> should earn tokens & unlock 1.5x combo
            eng._credit_focus_seconds(1800, db.get_settings())
            snap = eng.get_snapshot()
            assert snap["wallet"]["tokens_display"] >= 5.0, snap["wallet"]
            assert snap["combo_multiplier"] == 1.5

            # Trigger phone breach -> adds 5m debt, resets combo, deducts tokens, enters BREACH
            eng.trigger_breach("PHONE_DETECTED", "Phone held in frame")
            snap = eng.get_snapshot()
            assert snap["state"] == "BREACH"
            assert snap["wallet"]["debt_seconds"] == 300.0
            assert snap["combo_multiplier"] == 1.0
            assert "start_alarm" in alarm.events

            # Redeem reward during active breach -> must be refused!
            rewards = db.get_rewards()
            ok, err, _ = eng.redeem_reward(rewards[0]["id"])
            assert not ok and "breach" in err.lower(), err

            # Resolve breach with bad excuse -> refused
            ok, _, _ = eng.resolve_breach("asdf asdf asdf asdf asdf")
            assert not ok

            # Resolve breach with honest excuse -> succeeds and stops alarm
            ok, err, snap = eng.resolve_breach("I checked my phone for a notification and got pulled into scrolling.")
            assert ok, err
            assert snap["state"] == "FOCUSED"
            assert "stop_alarm" in alarm.events

            # Redeem reward while out of breach but STILL IN DEBT -> must be refused!
            ok, err, _ = eng.redeem_reward(rewards[0]["id"])
            assert not ok and "debt" in err.lower(), err

            # Repeat breach -> must require pledge phrase!
            eng.trigger_breach("LEFT_DESK", "Walked away")
            assert eng.get_snapshot()["breach"]["require_pledge"] is True
            pledge = eng.get_snapshot()["breach"]["pledge_phrase"]
            ok, _, _ = eng.resolve_breach("I went to get a snack from the kitchen instead of studying.", pledge_text="wrong")
            assert not ok
            ok, err, _ = eng.resolve_breach("I went to get a snack from the kitchen instead of studying.", pledge_text=pledge)
            assert ok, err

            # Pay down 8m debt (480s) + reach 2-hour milestone (total 7200s) -> +30 jackpot tokens!
            eng._credit_focus_seconds(5400, db.get_settings())
            snap = eng.get_snapshot()
            assert snap["wallet"]["debt_seconds"] == 0.0
            assert snap["milestone_claimed"] is True
            assert snap["wallet"]["tokens_display"] >= 30.0, snap["wallet"]
            assert snap["state"] == "COMPLETED"

            # Now redeem 5-token break -> unlocks sites!
            ok, err, snap = eng.redeem_reward(rewards[0]["id"])
            assert ok, err
            assert snap["unlock"]["active"] is True
            assert snap["extension_rules"]["sites_locked"] is False

            # Start another session and test bio break + quit friction
            eng.end_break_early()
            eng.start_session("Math", goal_minutes=60)
            ok, err, _ = eng.start_bio_break("Going to the bathroom quickly")
            assert ok, err
            assert eng.get_snapshot()["extension_rules"]["sites_locked"] is True
            ok, _, _ = eng.start_bio_break("Trying a second free break")
            assert not ok  # hourly limit enforced

            eng.end_break_early()
            ok, _, _ = eng.request_quit_session("nope", "I am tired right now and want to stop.")
            assert not ok
            ok, err, snap = eng.request_quit_session(QUIT_CONFIRM_PHRASE, "I finished reviewing all chapters I planned tonight.")
            assert ok, err
            assert snap["state"] == "IDLE"

            # Wall of Shame recorded both breaches
            breaches = db.get_breaches()
            assert len(breaches) == 2 and breaches[0]["reason"]
        finally:
            db.close()
    print("[PASS] Economy, Study Debt, 2-hour Jackpot, Repeat Pledge, Bio Break & Quit Friction")


def test_vision_anticheat() -> None:
    vision = LocalVisionEngine()
    settings = {"person_confidence": 0.45}

    # Pitch-black lens cover frame
    black = Image.fromarray(np.zeros((240, 320, 3), dtype=np.uint8))
    buf = io.BytesIO()
    black.save(buf, format="JPEG")
    res = vision.analyze_jpeg(buf.getvalue(), settings)
    assert res["ok"] and res["camera_blocked"] is True

    # Flat tape/solid color frame
    flat = Image.fromarray(np.full((240, 320, 3), 140, dtype=np.uint8))
    buf = io.BytesIO()
    flat.save(buf, format="JPEG")
    res = vision.analyze_jpeg(buf.getvalue(), settings)
    assert res["ok"] and res["camera_blocked"] is True

    # Frozen spoofed static photo (noisy textured frame repeated 12 times)
    rng = np.random.default_rng(42)
    noisy = Image.fromarray(rng.integers(30, 220, (240, 320, 3), dtype=np.uint8))
    buf = io.BytesIO()
    noisy.save(buf, format="JPEG")
    raw = buf.getvalue()
    last = None
    for _ in range(12):
        last = vision.analyze_jpeg(raw, settings)
    assert last and last["camera_blocked"] is True
    print("[PASS] Vision anti-cheat (covered lens, solid block, frozen spoof)")


def test_http_and_ws_server() -> None:
    with tempfile.TemporaryDirectory() as td:
        db = FocusDB(Path(td) / "srv.db")
        eng = AccountabilityEngine(db, alarm=SilentAlarm())
        vis = LocalVisionEngine()
        srv = FocusServer(db, eng, vis, http_port=18765, ws_port=18766)
        srv.start(load_vision=False)
        try:
            def get_json(path: str):
                with urllib.request.urlopen(f"http://127.0.0.1:18765{path}", timeout=5) as r:
                    return r.status, json.loads(r.read().decode("utf-8"))

            def post_json(path: str, payload: dict):
                req = urllib.request.Request(
                    f"http://127.0.0.1:18765{path}",
                    data=json.dumps(payload).encode("utf-8"),
                    headers={"Content-Type": "application/json"},
                    method="POST",
                )
                with urllib.request.urlopen(req, timeout=5) as r:
                    return r.status, json.loads(r.read().decode("utf-8"))

            code, h = get_json("/api/health")
            assert code == 200 and h["ok"] is True

            # Static HTML check
            with urllib.request.urlopen("http://127.0.0.1:18765/", timeout=5) as r:
                html = r.read().decode("utf-8")
                assert "FocusLock" in html and "Reward Store" in html

            code, started = post_json("/api/session/start", {"subject": "Chemistry", "goal_minutes": 120})
            assert code == 200 and started["state"]["state"] == "FOCUSED"

            # Extension report endpoint
            code, rep = post_json(
                "/api/extension/report",
                {"url": "https://www.youtube.com/shorts/abc", "domain": "youtube.com", "is_shorts": True, "is_distracting": False},
            )
            assert code == 200 and rep["extension_rules"]["sites_locked"] is True

            # Create custom reward
            code, rew = post_json(
                "/api/rewards",
                {"title": "Anime Episode", "description": "1 episode", "cost_tokens": 20, "unlock_minutes": 25, "icon": "🎬"},
            )
            assert code == 201 and rew["reward"]["title"] == "Anime Episode"

            # Verify WebSocket state & ping
            async def ws_check() -> None:
                async with websockets.connect("ws://127.0.0.1:18766") as ws:
                    first = json.loads(await ws.recv())
                    assert first["type"] == "state" and first["data"]["subject"] == "Chemistry"
                    await ws.send(json.dumps({"type": "ping"}))
                    reply = json.loads(await ws.recv())
                    while reply.get("type") != "pong":
                        reply = json.loads(await ws.recv())
                    assert reply["type"] == "pong"

            asyncio.run(ws_check())
        finally:
            srv.stop()
            db.close()
    print("[PASS] HTTP REST API, Static UI, Extension Sync & WebSocket Hub")


if __name__ == "__main__":
    test_reason_validator()
    test_economy_debt_and_breach_lifecycle()
    test_vision_anticheat()
    test_http_and_ws_server()
    print("ALL FOCUSLOCK CORE TESTS PASSED!")
