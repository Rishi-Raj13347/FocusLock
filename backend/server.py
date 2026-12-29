"""Local HTTP REST + static UI server (8765) and WebSocket live hub (8766)."""

from __future__ import annotations

import asyncio
import json
import math
import mimetypes
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import websockets
from websockets.asyncio.server import ServerConnection

from .accountability import AccountabilityEngine
from .ai_vision import LocalVisionEngine
from .config import HTTP_HOST, HTTP_PORT, STUDY_LINKS, UI_DIR, WS_HOST, WS_PORT
from .db import FocusDB


class FocusServer:
    """Hosts the REST API, dashboard static files, WebSocket AI camera channel, and tick loop."""

    def __init__(
        self,
        db: FocusDB,
        engine: AccountabilityEngine,
        vision: LocalVisionEngine,
        http_host: str = HTTP_HOST,
        http_port: int = HTTP_PORT,
        ws_host: str = WS_HOST,
        ws_port: int = WS_PORT,
    ) -> None:
        self.db = db
        self.engine = engine
        self.vision = vision
        self.http_host = http_host
        self.http_port = http_port
        self.ws_host = ws_host
        self.ws_port = ws_port

        self._stop_event = threading.Event()
        self._http_server: ThreadingHTTPServer | None = None
        self._http_thread: threading.Thread | None = None
        self._ws_thread: threading.Thread | None = None
        self._tick_thread: threading.Thread | None = None
        self._ws_clients: set[ServerConnection] = set()
        self._ws_loop: asyncio.AbstractEventLoop | None = None
        self._ws_ready = threading.Event()
        self._ws_error = ""
        self._stopped = False
        self._ws_stop: asyncio.Future | None = None

    def start(self, load_vision: bool = True) -> None:
        if load_vision:
            self.vision.start_loading_async()

        handler_cls = self._make_http_handler()
        self._http_server = ThreadingHTTPServer((self.http_host, self.http_port), handler_cls)
        self._http_server.daemon_threads = True
        self._http_thread = threading.Thread(target=self._http_server.serve_forever, daemon=True)
        self._http_thread.start()

        self._ws_thread = threading.Thread(target=self._run_ws_loop, daemon=True)
        self._ws_thread.start()
        if not self._ws_ready.wait(timeout=5.0) and not self._ws_error:
            self._ws_error = f"WebSocket server on port {self.ws_port} did not become ready in time."
        if self._ws_error:
            print(f"[FocusLock] WARNING: {self._ws_error}")

        self._tick_thread = threading.Thread(target=self._tick_loop, daemon=True)
        self._tick_thread.start()

    def stop(self) -> None:
        if self._stopped:
            return
        self._stopped = True
        self._stop_event.set()
        self.engine.alarm.stop_alarm()
        if self._http_server:
            try:
                self._http_server.shutdown()
                self._http_server.server_close()
            except Exception:
                pass
        if self._ws_loop and self._ws_stop and not self._ws_stop.done():
            try:
                self._ws_loop.call_soon_threadsafe(self._ws_stop.set_result, None)
            except Exception:
                pass
        for thr in (self._tick_thread, self._ws_thread):
            if thr and thr.is_alive():
                thr.join(timeout=1.5)

    def _tick_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                self.engine.tick()
            except Exception as exc:
                print(f"[FocusLock] tick error: {exc}")
            time.sleep(0.45)

    # ---------- WebSocket Server ----------
    def _run_ws_loop(self) -> None:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        self._ws_loop = loop
        try:
            loop.run_until_complete(self._ws_main())
        except Exception as exc:
            self._ws_error = str(exc)
            self._ws_ready.set()
        finally:
            loop.close()

    async def _ws_main(self) -> None:
        self._ws_stop = asyncio.get_running_loop().create_future()
        async with websockets.serve(
            self._handle_ws,
            self.ws_host,
            self.ws_port,
            origins=None,
            max_size=2 * 1024 * 1024,
        ):
            self._ws_ready.set()
            bcast_task = asyncio.create_task(self._broadcast_state_loop())
            try:
                await self._ws_stop
            finally:
                bcast_task.cancel()

    async def _handle_ws(self, conn: ServerConnection) -> None:
        self._ws_clients.add(conn)
        loop = asyncio.get_running_loop()
        try:
            await conn.send(json.dumps({"type": "state", "data": self.engine.get_snapshot()}))
            async for message in conn:
                if isinstance(message, bytes):
                    settings = self.db.get_settings()
                    result = await loop.run_in_executor(
                        self.vision.executor, self.vision.analyze_jpeg, message, settings
                    )
                    if result.get("ok"):
                        self.engine.update_camera(result)
                    await conn.send(json.dumps({"type": "vision", "data": result}))
                else:
                    try:
                        payload = json.loads(message)
                    except json.JSONDecodeError:
                        continue
                    msg_type = payload.get("type")
                    if msg_type == "browser":
                        self.engine.update_browser(payload.get("data", {}))
                    elif msg_type == "ping":
                        await conn.send(json.dumps({"type": "pong", "ts": time.time()}))
        except websockets.exceptions.ConnectionClosed:
            pass
        finally:
            self._ws_clients.discard(conn)

    async def _broadcast_state_loop(self) -> None:
        while not self._stop_event.is_set():
            await asyncio.sleep(0.5)
            if not self._ws_clients:
                continue
            payload = json.dumps({"type": "state", "data": self.engine.get_snapshot()})
            dead: list[ServerConnection] = []
            for client in list(self._ws_clients):
                try:
                    await client.send(payload)
                except Exception:
                    dead.append(client)
            for client in dead:
                self._ws_clients.discard(client)

    # ---------- HTTP REST & Static Server ----------
    def _make_http_handler(self):
        server_ref = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
                return  # Keep console clean

            def _send_cors(self) -> None:
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
                self.send_header("Access-Control-Allow-Headers", "Content-Type")

            def _send_json(self, code: int, data: Any) -> None:
                raw = json.dumps(data, allow_nan=False).encode("utf-8")
                try:
                    self.send_response(code)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(raw)))
                    self.send_header("Cache-Control", "no-store")
                    self._send_cors()
                    self.end_headers()
                    self.wfile.write(raw)
                except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                    return

            def _read_json(self) -> dict[str, Any]:
                try:
                    length = int(self.headers.get("Content-Length") or 0)
                except ValueError:
                    return {}
                if length <= 0 or length > 1_048_576:
                    return {}
                raw = self.rfile.read(length)
                try:
                    parsed = json.loads(raw.decode("utf-8"))
                    return parsed if isinstance(parsed, dict) else {}
                except (UnicodeDecodeError, json.JSONDecodeError):
                    return {}

            def do_OPTIONS(self) -> None:
                self.send_response(204)
                self._send_cors()
                self.end_headers()

            def do_GET(self) -> None:
                path = urlparse(self.path).path
                if path == "/api/health":
                    self._send_json(
                        200 if not server_ref._ws_error else 503,
                        {
                            "ok": not bool(server_ref._ws_error),
                            "ws_port": server_ref.ws_port,
                            "ws_error": server_ref._ws_error,
                            "model_status": server_ref.vision.model_status,
                        },
                    )
                    return
                if path == "/api/state":
                    snap = server_ref.engine.get_snapshot()
                    snap["ws_port"] = server_ref.ws_port
                    self._send_json(200, snap)
                    return
                if path == "/api/settings":
                    self._send_json(200, server_ref.db.get_settings())
                    return
                if path == "/api/links":
                    self._send_json(200, {"links": STUDY_LINKS})
                    return
                if path == "/api/rewards":
                    self._send_json(200, {"rewards": server_ref.db.get_rewards()})
                    return
                if path == "/api/breaches":
                    self._send_json(200, {"breaches": server_ref.db.get_breaches(80)})
                    return
                if path == "/api/sessions":
                    self._send_json(200, {"sessions": server_ref.db.get_recent_sessions(30)})
                    return
                if path == "/api/ledger":
                    self._send_json(200, {"ledger": server_ref.db.get_ledger(40)})
                    return
                if path == "/api/stats/weekly":
                    self._send_json(200, {"days": server_ref.db.get_weekly_stats()})
                    return

                # Serve static UI files safely (allowlisted web assets only)
                rel = "index.html" if path in ("/", "") else path.lstrip("/")
                ui_root = UI_DIR.resolve()
                target = (ui_root / rel).resolve()
                allowed_exts = {".html", ".js", ".css", ".png", ".svg", ".ico", ".json"}
                if (
                    not target.is_relative_to(ui_root)
                    or not target.is_file()
                    or target.suffix.lower() not in allowed_exts
                ):
                    self._send_json(404, {"error": "Not found"})
                    return
                mime, _ = mimetypes.guess_type(str(target))
                raw = target.read_bytes()
                try:
                    self.send_response(200)
                    self.send_header("Content-Type", mime or "application/octet-stream")
                    self.send_header("Content-Length", str(len(raw)))
                    self.send_header("Cache-Control", "no-store")
                    self._send_cors()
                    self.end_headers()
                    self.wfile.write(raw)
                except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                    return

            def do_POST(self) -> None:
                path = urlparse(self.path).path
                body = self._read_json()

                if path == "/api/settings":
                    updated = server_ref.db.update_settings(body)
                    self._send_json(200, {"ok": True, "settings": updated})
                    return

                if path == "/api/session/start":
                    snap = server_ref.engine.start_session(
                        subject=str(body.get("subject", "Deep Study")),
                        goal_minutes=body.get("goal_minutes"),
                    )
                    self._send_json(200, {"ok": True, "state": snap})
                    return

                if path == "/api/session/quit":
                    ok, err, snap = server_ref.engine.request_quit_session(
                        confirmation_phrase=str(body.get("confirmation_phrase", "")),
                        reason=str(body.get("reason", "")),
                    )
                    self._send_json(200 if ok else 400, {"ok": ok, "error": err, "state": snap})
                    return

                if path == "/api/breach/resolve":
                    ok, err, snap = server_ref.engine.resolve_breach(
                        reason=str(body.get("reason", "")),
                        pledge_text=str(body.get("pledge_text", "")),
                    )
                    self._send_json(200 if ok else 400, {"ok": ok, "error": err, "state": snap})
                    return

                if path == "/api/breach/test":
                    allowed_triggers = {
                        "MANUAL_LOCK",
                        "LEFT_DESK",
                        "PHONE_DETECTED",
                        "LOOKING_AWAY",
                        "CAMERA_BLOCKED",
                        "CAMERA_LOST",
                        "DISTRACTING_SITE",
                        "YOUTUBE_SHORTS",
                        "DISTRACTING_APP",
                    }
                    trigger = str(body.get("trigger_type", "MANUAL_LOCK")).upper()
                    if trigger not in allowed_triggers:
                        trigger = "MANUAL_LOCK"
                    detail = str(body.get("detail", "Test breach triggered from dashboard"))[:180]
                    snap = server_ref.engine.trigger_breach(trigger, detail)
                    self._send_json(200, {"ok": True, "state": snap})
                    return

                if path == "/api/break/bio":
                    ok, err, snap = server_ref.engine.start_bio_break(str(body.get("reason", "")))
                    self._send_json(200 if ok else 400, {"ok": ok, "error": err, "state": snap})
                    return

                if path == "/api/break/end":
                    snap = server_ref.engine.end_break_early()
                    self._send_json(200, {"ok": True, "state": snap})
                    return

                if path == "/api/rewards":
                    title = str(body.get("title", "")).strip()
                    if not title:
                        self._send_json(400, {"ok": False, "error": "Title is required."})
                        return
                    try:
                        cost = float(body.get("cost_tokens", 10))
                        if not math.isfinite(cost):
                            raise ValueError("non-finite")
                        cost = max(1.0, cost)
                        mins = max(0, int(body.get("unlock_minutes", 10)))
                    except (TypeError, ValueError):
                        self._send_json(400, {"ok": False, "error": "Invalid token cost or minutes."})
                        return
                    reward = server_ref.db.add_reward(
                        title=title[:80],
                        description=str(body.get("description", ""))[:200],
                        cost_tokens=cost,
                        unlock_minutes=mins,
                        category=str(body.get("category", "custom"))[:32],
                        icon=str(body.get("icon", "🎁"))[:8],
                    )
                    self._send_json(201, {"ok": True, "reward": reward})
                    return

                if path.startswith("/api/rewards/") and path.endswith("/redeem"):
                    parts = path.strip("/").split("/")
                    try:
                        rid = int(parts[2])
                    except (IndexError, ValueError):
                        self._send_json(400, {"ok": False, "error": "Invalid reward id"})
                        return
                    ok, err, snap = server_ref.engine.redeem_reward(rid)
                    self._send_json(200 if ok else 400, {"ok": ok, "error": err, "state": snap})
                    return

                if path == "/api/unlock/quick":
                    try:
                        mins = int(body.get("minutes", 5))
                    except (TypeError, ValueError):
                        self._send_json(400, {"ok": False, "error": "Invalid minutes."})
                        return
                    ok, err, snap = server_ref.engine.quick_spend_unlock(mins)
                    self._send_json(200 if ok else 400, {"ok": ok, "error": err, "state": snap})
                    return

                if path == "/api/camera/calibrate":
                    cam = server_ref.engine.camera_state
                    if not cam.get("connected"):
                        self._send_json(
                            400,
                            {"ok": False, "error": "Camera isn't active yet. Click 'Enable Camera' first, wait for the preview, then calibrate."},
                        )
                        return
                    if server_ref.vision.model_status not in ("ready", "ready_basic"):
                        self._send_json(
                            400,
                            {"ok": False, "error": f"AI model is still loading ({server_ref.vision.model_status}). Wait a few seconds and retry."},
                        )
                        return
                    has_face, yaw, pitch = server_ref.vision.get_calibration_sample()
                    if not has_face:
                        self._send_json(
                            400,
                            {"ok": False, "error": "Face not clearly detected. Sit centered in better lighting and retry."},
                        )
                        return
                    updated = server_ref.db.update_settings(
                        {"gaze_baseline_yaw": yaw, "gaze_baseline_pitch": pitch}
                    )
                    self._send_json(
                        200,
                        {"ok": True, "yaw": yaw, "pitch": pitch, "settings": updated},
                    )
                    return

                if path == "/api/extension/report":
                    server_ref.engine.update_browser(body)
                    self._send_json(200, server_ref.engine.get_snapshot())
                    return

                self._send_json(404, {"error": "Not found"})

            def do_DELETE(self) -> None:
                path = urlparse(self.path).path
                parts = path.strip("/").split("/")
                if len(parts) == 3 and parts[0] == "api" and parts[1] == "rewards":
                    try:
                        rid = int(parts[2])
                    except ValueError:
                        self._send_json(400, {"ok": False, "error": "Invalid reward id"})
                        return
                    server_ref.db.delete_reward(rid)
                    self._send_json(200, {"ok": True})
                    return
                self._send_json(404, {"error": "Not found"})

        return Handler
