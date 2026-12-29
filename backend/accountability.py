"""Core FocusLock accountability state machine, token economy, and anti-excuse validator."""

from __future__ import annotations

import re
import threading
import time
from typing import Any

from .config import PLEDGE_PHRASES, QUIT_CONFIRM_PHRASE, TRIGGER_LABELS
from .db import FocusDB
from .screen_ai import DirectScreenMonitor
from .win_tracker import AlarmController, check_blocked_app, get_active_window_info

KEYBOARD_MASH_SUBSTRINGS = (
    "asdf",
    "qwer",
    "zxcv",
    "hjkl",
    "jkl;",
    "1234",
    "0987",
    "abcd",
    "aaaa",
    "bbbb",
    "ssss",
    "xxxx",
    "zzzz",
)


def validate_reason(text: str, min_chars: int = 20) -> tuple[bool, str]:
    """Validate that a written excuse/reason is genuine rather than keyboard mashing."""
    cleaned = re.sub(r"\s+", " ", (text or "")).strip()
    if len(cleaned) < min_chars:
        return False, f"Write an honest reason (at least {min_chars} characters; currently {len(cleaned)})."

    low = cleaned.lower()
    for bad in KEYBOARD_MASH_SUBSTRINGS:
        if bad in low:
            return False, "No keyboard mashing! Write the actual reason you got distracted."

    words = re.findall(r"[a-zA-Z]{2,}", low)
    if len(words) < 4:
        return False, "Use at least 4 real words explaining why you left or lost focus."

    unique_words = set(words)
    if len(unique_words) < 3:
        return False, "Stop repeating the same word. Explain specifically what happened."

    # Check single character dominance (e.g. "eeeeeeeeeeeeeee hi there bro")
    letters = re.findall(r"[a-zA-Z]", low)
    if letters:
        top_freq = max(letters.count(ch) for ch in set(letters)) / len(letters)
        if top_freq > 0.45:
            return False, "Too many repeated letters. Please write a real explanation."

    return True, ""


STUDY_ALLOWLIST_DOMAINS = (
    "127.0.0.1",
    "localhost",
    "gemini.google.com",
    "music.youtube.com",
    "scholar.google.",
    "docs.google.",
    "drive.google.",
    "classroom.google.",
    "keep.google.",
    "translate.google.",
    "wikipedia.org",
    "khanacademy.org",
    "coursera.org",
    "edx.org",
    "stackoverflow.com",
    "github.com",
    "arxiv.org",
    "quizlet.com",
    "wolframalpha.com",
    "desmos.com",
    "brilliant.org",
    "mit.edu",
    "stanford.edu",
    "ncert.nic.in",
    "geeksforgeeks.org",
    "w3schools.com",
    "developer.mozilla.org",
    "python.org",
    "pytorch.org",
)

STUDY_KEYWORDS = (
    "study", "lecture", "tutorial", "course", "lesson", "exam", "homework", "assignment",
    "math", "calculus", "algebra", "geometry", "trigonometry", "statistics", "probability",
    "physics", "chemistry", "biology", "history", "economics", "geography", "literature",
    "programming", "coding", "python", "javascript", "typescript", "java", "c++", "algorithm",
    "data structure", "machine learning", "neural", "science", "explained", "notes", "revision",
    "ncert", "jee", "neet", "sat", "chapter", "problem", "solution", "theorem", "proof",
    "research", "university", "professor", "documentation", "guide", "flashcard", "syllabus",
    "crash course", "3blue1brown", "khan academy", "mit", "stanford", "nptel", "textbook",
)

DISTRACTION_KEYWORDS = (
    "gaming", "gameplay", "funny", "prank", "vlog", "meme", "drama", "reaction", "roast",
    "stream", "highlights", "trailer", "movie", "episode", "unboxing", "mukbang",
    "celebrity", "gossip", "esports", "montage", "valorant", "minecraft", "fortnite",
    "gta", "roblox", "bgmi", "pubg", "comedy", "standup", "shorts", "reels",
)


def evaluate_page_study_relevance(url: str, domain: str, title: str, page_text: str) -> tuple[bool, str]:
    """Classify locally whether the current web page is study-related."""
    dom = (domain or "").lower().strip()
    u = (url or "").lower()
    if not dom and not u:
        return True, ""
    if any(dom == a or dom.endswith("." + a) or (a.endswith(".") and dom.startswith(a)) for a in STUDY_ALLOWLIST_DOMAINS):
        return True, ""

    haystack = f"{title} {page_text}".lower()
    study_hits = sum(1 for kw in STUDY_KEYWORDS if kw in haystack)
    distract_hits = sum(1 for kw in DISTRACTION_KEYWORDS if kw in haystack)

    # Google search: allow unless clearly entertainment/gaming with no study terms
    if dom.startswith("google.") and ("/search" in u or u.endswith("google.com/") or u.endswith("google.com")):
        if distract_hits > 0 and study_hits == 0:
            return False, "Non-study search detected"
        return True, ""

    # YouTube: allow homepage/search briefly, require study relevance on watch pages
    if dom == "youtube.com" or dom.endswith(".youtube.com"):
        if "/shorts" in u:
            return False, "YouTube Shorts blocked"
        if "/watch" in u:
            if distract_hits > study_hits:
                return False, "YouTube video looks like entertainment"
            if study_hits >= 1:
                return True, ""
            return False, "YouTube video does not appear study-related"
        return True, ""

    # General websites: require at least 1 study signal and no dominant distraction signal
    if distract_hits > study_hits:
        return False, "Page content looks like entertainment"
    if study_hits >= 1:
        return True, ""
    return False, "Page content does not appear study-related"


def compute_combo_multiplier(continuous_focus_seconds: float, enabled: bool = True) -> float:
    if not enabled:
        return 1.0
    if continuous_focus_seconds >= 3600:
        return 2.0
    if continuous_focus_seconds >= 1800:
        return 1.5
    if continuous_focus_seconds >= 900:
        return 1.25
    return 1.0


class AccountabilityEngine:
    """Thread-safe study focus engine managing timer, camera signals, browser signals, debt & rewards."""

    def __init__(self, db: FocusDB, alarm: AlarmController | None = None) -> None:
        self.db = db
        self.alarm = alarm or AlarmController()
        self._lock = threading.RLock()

        # Session state
        self.state = "IDLE"  # IDLE | FOCUSED | WARNING | BREACH | BREAK | COMPLETED
        self.session_id: int | None = None
        self.subject = "Deep Study"
        self.goal_seconds = int(db.get_settings()["session_goal_minutes"]) * 60
        self.focused_seconds = 0.0
        self.continuous_focus_seconds = 0.0
        self.session_tokens_earned = 0.0
        self.session_breaches = 0
        self.focus_hp = 100.0
        self.milestone_claimed = False
        self.token_carry_seconds = 0.0
        self.last_milestone_event: dict[str, Any] | None = None

        # Warning & Breach tracking
        self.warning_trigger: str | None = None
        self.warning_detail = ""
        self.warning_started_at: float | None = None
        self.warning_threshold = 10.0

        self.active_breach: dict[str, Any] | None = None
        self._last_breach_resolved_at = 0.0
        self._last_tick = time.time()
        self._last_db_flush = time.time()
        self._last_warn_chime = 0.0
        self._last_win_poll = 0.0

        # Live sensors
        self.last_camera_time: float = 0.0
        self.camera_ever_connected = False
        self.session_started_at: float = 0.0
        self.camera_state: dict[str, Any] = {
            "connected": False,
            "person": False,
            "phone": False,
            "looking_away": False,
            "camera_blocked": False,
            "yaw": 0.0,
            "pitch": 0.0,
            "latency_ms": 0.0,
            "status_text": "Waiting for camera...",
            "model_status": "not_loaded",
            "device": "unknown",
        }
        self.active_window: dict[str, str] = {"title": "", "process": ""}
        self.browser_state: dict[str, Any] = {
            "connected": False,
            "url": "",
            "title": "",
            "domain": "",
            "is_distracting": False,
            "is_shorts": False,
            "last_seen": 0.0,
        }
        self.toast_queue: list[dict[str, Any]] = []
        self.media_command: dict[str, Any] | None = None
        self._break_expiry_warned = False
        self._cached_snapshot: dict[str, Any] = {}
        self.screen_monitor = DirectScreenMonitor()
        self.direct_browser_url: str = ""
        self.direct_browser_ts: float = 0.0

    def _emit_toast(self, title: str, message: str, level: str = "info") -> None:
        self.toast_queue.append(
            {"id": time.time_ns(), "title": title, "message": message, "level": level, "ts": time.time()}
        )
        if len(self.toast_queue) > 20:
            self.toast_queue = self.toast_queue[-20:]

    def _issue_media_command(self, action: str) -> None:
        """Ask the Chrome/Edge extension to pause or resume YouTube/YT Music."""
        self.media_command = {"id": time.time_ns(), "action": action, "ts": time.time()}

    # ---------- Commands ----------
    def start_session(self, subject: str = "Deep Study", goal_minutes: int | None = None) -> dict[str, Any]:
        with self._lock:
            if self.state == "BREACH":
                self._emit_toast("Active Breach", "Resolve your active breach before starting a new session.", "warning")
                return self.get_snapshot()
            self.alarm.stop_alarm()
            settings = self.db.get_settings()
            mins = int(goal_minutes or settings["session_goal_minutes"])
            mins = max(5, min(480, mins))
            self.subject = (subject or "Deep Study").strip()[:80]
            self.goal_seconds = mins * 60
            self.focused_seconds = 0.0
            self.continuous_focus_seconds = 0.0
            self.session_tokens_earned = 0.0
            self.session_breaches = 0
            self.focus_hp = 100.0
            self.milestone_claimed = False
            self.token_carry_seconds = 0.0
            self.active_breach = None
            self.warning_trigger = None
            self.warning_started_at = None
            self.warning_detail = ""
            self.session_started_at = time.time()
            self._last_tick = time.time()
            self._last_db_flush = time.time()
            self.session_id = self.db.create_session(self.subject, self.goal_seconds)
            self.state = "FOCUSED"
            self.db.clear_unlock()
            self._emit_toast("Session Locked In", f"{self.subject} ({mins}m goal). Camera & tabs armed!", "success")
            self.alarm.play_chime("lock_back")
            return self.get_snapshot()

    def request_quit_session(self, confirmation_phrase: str, reason: str) -> tuple[bool, str, dict[str, Any]]:
        with self._lock:
            if self.state in ("IDLE", "COMPLETED"):
                return True, "", self.get_snapshot()
            if self.state == "BREACH":
                return False, "Resolve your active breach first before ending the session.", self.get_snapshot()
            if (confirmation_phrase or "").strip().lower() != QUIT_CONFIRM_PHRASE.lower():
                return False, f'Type the exact phrase: "{QUIT_CONFIRM_PHRASE}"', self.get_snapshot()
            ok, err = validate_reason(reason, min_chars=15)
            if not ok:
                return False, err, self.get_snapshot()
            self.alarm.stop_alarm()
            if self.session_id:
                self.db.update_session(
                    self.session_id,
                    ended_at=time.time(),
                    focused_seconds=round(self.focused_seconds, 1),
                    tokens_earned=round(self.session_tokens_earned, 3),
                    status="aborted",
                    quit_reason=reason.strip(),
                )
            self.state = "IDLE"
            self.active_breach = None
            self.warning_trigger = None
            self.warning_started_at = None
            self.continuous_focus_seconds = 0.0
            self.session_id = None
            self._emit_toast("Session Ended Early", "Combo & unbanked milestone reset.", "warning")
            return True, "", self.get_snapshot()

    def start_bio_break(self, reason: str) -> tuple[bool, str, dict[str, Any]]:
        with self._lock:
            settings = self.db.get_settings()
            if self.state == "BREACH":
                return False, "Resolve your active breach first before taking a break.", self.get_snapshot()
            used = self.db.count_recent_bio_breaks(3600)
            limit = int(settings["free_bio_breaks_per_hour"])
            if used >= limit:
                return False, f"Free bio break limit reached ({used}/{limit} this hour). Spend break tokens instead.", self.get_snapshot()
            ok, err = validate_reason(reason, min_chars=10)
            if not ok:
                return False, err, self.get_snapshot()
            secs = int(settings["bio_break_seconds"])
            self.db.record_bio_break(self.session_id, reason.strip(), secs)
            self.db.set_unlock("Quick Bio Break", secs, mode="bio")
            self.warning_trigger = None
            self.warning_started_at = None
            self.state = "BREAK"
            self._break_expiry_warned = False
            self._emit_toast("Bio Break Started", f"{secs // 60}m timer started. Blocked sites stay locked.", "info")
            return True, "", self.get_snapshot()

    def end_break_early(self) -> dict[str, Any]:
        with self._lock:
            if self.state == "BREACH":
                return self.get_snapshot()
            self.alarm.stop_alarm()
            self.db.clear_unlock()
            if self.session_id:
                self.state = "FOCUSED"
                self._last_tick = time.time()
                self._last_breach_resolved_at = time.time()
                self._emit_toast("Back to Studying", "Focus shield re-armed!", "success")
                self.alarm.play_chime("lock_back")
            else:
                self.state = "IDLE"
            return self.get_snapshot()

    def redeem_reward(self, reward_id: int) -> tuple[bool, str, dict[str, Any]]:
        with self._lock:
            if self.state == "BREACH":
                return False, "Cannot redeem rewards during a focus breach!", self.get_snapshot()
            debt = self.db.get_debt_seconds()
            if debt > 1.0:
                mins = int((debt + 59) // 60)
                return (
                    False,
                    f"Locked by Study Debt ({mins}m remaining). Pay off your debt with focused study first!",
                    self.get_snapshot(),
                )
            reward = self.db.get_reward(reward_id)
            if not reward:
                return False, "Reward not found.", self.get_snapshot()
            wallet = self.db.get_wallet()
            cost = float(reward["cost_tokens"])
            if wallet["tokens"] + 1e-6 < cost:
                return (
                    False,
                    f"Need {cost:.1f} tokens (you have {wallet['tokens']:.1f}). Keep studying to unlock!",
                    self.get_snapshot(),
                )
            self.db.adjust_tokens(-cost, "redeem", f"Redeemed: {reward['title']}")
            self.db.mark_reward_redeemed(reward_id)
            unlock_mins = int(reward["unlock_minutes"] or 0)
            if unlock_mins > 0:
                self.db.set_unlock(reward["title"], unlock_mins * 60, mode="reward")
                self.state = "BREAK"
                self.warning_trigger = None
                self.warning_started_at = None
                self._break_expiry_warned = False
                self._emit_toast(
                    f"Unlocked: {reward['title']}",
                    f"Entertainment sites unlocked for {unlock_mins}m. Enjoy — timer auto-locks at 0:00!",
                    "success",
                )
            else:
                self._emit_toast(f"Reward Claimed: {reward['title']}", "You earned it!", "success")
            self.alarm.play_chime("reward")
            return True, "", self.get_snapshot()

    def quick_spend_unlock(self, minutes: int = 5) -> tuple[bool, str, dict[str, Any]]:
        """Allow instant 1-token-per-minute unlock from the blocked page if out of debt."""
        with self._lock:
            minutes = max(1, min(60, int(minutes)))
            if self.state == "BREACH":
                return False, "Resolve your active breach first.", self.get_snapshot()
            if self.db.get_debt_seconds() > 1.0:
                mins = int((self.db.get_debt_seconds() + 59) // 60)
                return False, f"Pay off {mins}m Study Debt before unlocking entertainment sites.", self.get_snapshot()
            wallet = self.db.get_wallet()
            if wallet["tokens"] + 1e-6 < minutes:
                return False, f"Need {minutes} tokens (have {wallet['tokens']:.1f}).", self.get_snapshot()
            self.db.adjust_tokens(-minutes, "quick_unlock", f"Instant {minutes}m site unlock")
            self.db.set_unlock(f"{minutes}m Site Unlock", minutes * 60, mode="reward")
            self.state = "BREAK"
            self.warning_trigger = None
            self.warning_started_at = None
            self._break_expiry_warned = False
            self.alarm.play_chime("reward")
            self._emit_toast("Sites Unlocked", f"Enjoy your {minutes}m earned break!", "success")
            return True, "", self.get_snapshot()

    def resolve_breach(self, reason: str, pledge_text: str = "") -> tuple[bool, str, dict[str, Any]]:
        with self._lock:
            if self.state != "BREACH" or not self.active_breach:
                return True, "", self.get_snapshot()

            settings = self.db.get_settings()
            now = time.time()
            cooldown = int(settings["breach_cooldown_seconds"])
            elapsed = now - self.active_breach["started_at"]
            if elapsed < cooldown:
                rem = int(cooldown - elapsed) + 1
                return False, f"Cooldown active ({rem}s). Breathe and refocus before resuming.", self.get_snapshot()

            # Check camera presence if required and camera is live
            cam_live = (now - self.last_camera_time) < 4.5 and self.camera_state.get("connected", False)
            override_needed = bool(settings["require_camera_return"]) and cam_live and (
                not self.camera_state.get("person", False) or self.camera_state.get("camera_blocked", False)
            )
            min_chars = int(settings["min_reason_chars"])
            if override_needed:
                min_chars = max(min_chars, 55)
                if len((reason or "").strip()) < min_chars:
                    return (
                        False,
                        "Camera doesn't see you back at the desk yet! Sit down in front of the camera (or write 55+ chars if it's a camera issue).",
                        self.get_snapshot(),
                    )

            ok, err = validate_reason(reason, min_chars=min_chars)
            if not ok:
                return False, err, self.get_snapshot()

            # On repeat offenses (2+ in a session), also require typing the pledge phrase!
            if self.active_breach.get("require_pledge"):
                expected = self.active_breach["pledge_phrase"].strip().lower()
                if (pledge_text or "").strip().lower() != expected:
                    return (
                        False,
                        "Repeat breach! Type the exact pledge phrase below to lock back in.",
                        self.get_snapshot(),
                    )

            away = now - self.active_breach["started_at"]
            self.db.resolve_breach(self.active_breach["id"], reason.strip(), away)
            self.alarm.stop_alarm()
            if settings.get("pause_media_on_breach", True):
                self._issue_media_command("resume")
            self.active_breach = None
            self.warning_trigger = None
            self.warning_started_at = None
            self.warning_detail = ""
            self._last_breach_resolved_at = now
            self._last_tick = now
            self.state = "FOCUSED" if self.session_id else "IDLE"
            self.alarm.play_chime("lock_back")
            self._emit_toast("Logged & Locked Back In", "Excuse saved to Wall of Shame. Stay sharp!", "warning")
            return True, "", self.get_snapshot()

    def trigger_breach(self, trigger_type: str, detail: str = "") -> dict[str, Any]:
        """Force a breach immediately (used by internal detector, extension Shorts lock, or test button)."""
        with self._lock:
            if self.state == "BREACH":
                return self.get_snapshot()
            settings = self.db.get_settings()
            debt_map = {
                "LEFT_DESK": int(settings["debt_left_desk_min"]),
                "PHONE_DETECTED": int(settings["debt_phone_min"]),
                "LOOKING_AWAY": int(settings["debt_look_away_min"]),
                "CAMERA_BLOCKED": int(settings["debt_camera_blocked_min"]),
                "CAMERA_LOST": int(settings["debt_camera_blocked_min"]),
                "DISTRACTING_SITE": int(settings["debt_distraction_min"]),
                "YOUTUBE_SHORTS": int(settings["debt_distraction_min"]),
                "DISTRACTING_APP": int(settings["debt_distraction_min"]),
                "MANUAL_LOCK": 1,
            }
            strict = settings.get("strictness", "punishing")
            debt_mult = 1.0 if strict == "punishing" else (0.5 if strict == "balanced" else 0.0)
            debt_mins = round(debt_map.get(trigger_type, 2) * debt_mult)
            tok_penalty = float(settings["token_penalty_breach"]) if strict == "punishing" else (
                float(settings["token_penalty_breach"]) * 0.5 if strict == "balanced" else 0.0
            )
            hp_penalty = float(settings["hp_penalty_breach"]) if strict == "punishing" else (
                float(settings["hp_penalty_breach"]) * 0.6 if strict == "balanced" else 5.0
            )

            if debt_mins > 0:
                self.db.add_debt_seconds(debt_mins * 60)
            if tok_penalty > 0:
                wallet = self.db.get_wallet()
                actual_pen = min(wallet["tokens"], tok_penalty)
                if actual_pen > 0:
                    self.db.adjust_tokens(-actual_pen, "penalty", f"Breach penalty: {TRIGGER_LABELS.get(trigger_type, trigger_type)}")
                    tok_penalty = actual_pen
                else:
                    tok_penalty = 0.0

            self.focus_hp = max(0.0, self.focus_hp - hp_penalty)
            self.continuous_focus_seconds = 0.0
            self.session_breaches += 1
            self.warning_trigger = None
            self.warning_started_at = None

            breach_id = self.db.create_breach(
                self.session_id,
                trigger_type,
                detail,
                debt_mins,
                tok_penalty,
            )
            require_pledge = strict == "punishing" and self.session_breaches >= 2
            pledge = PLEDGE_PHRASES[(self.session_breaches - 1) % len(PLEDGE_PHRASES)]
            self.active_breach = {
                "id": breach_id,
                "trigger_type": trigger_type,
                "label": TRIGGER_LABELS.get(trigger_type, trigger_type),
                "detail": detail,
                "started_at": time.time(),
                "debt_minutes": debt_mins,
                "token_penalty": round(tok_penalty, 2),
                "hp_penalty": hp_penalty,
                "require_pledge": require_pledge,
                "pledge_phrase": pledge,
            }
            self.state = "BREACH"
            self.alarm.start_alarm(bool(settings.get("alarm_enabled", True)))
            label = TRIGGER_LABELS.get(trigger_type, trigger_type)
            self.alarm.speak(
                f"Focus breach! {label}. Return to your desk and explain why you lost focus.",
                enabled=bool(settings.get("tts_enabled", True)),
            )
            if settings.get("pause_media_on_breach", True):
                self._issue_media_command("pause")
            self._emit_toast(
                f"BREACH: {label}",
                f"+{debt_mins}m Study Debt, combo reset! Write why you left to unlock.",
                "danger",
            )
            return self.get_snapshot()

    # ---------- Sensor Feeds ----------
    def update_camera(self, metrics: dict[str, Any]) -> None:
        with self._lock:
            now = time.time()
            self.last_camera_time = now
            self.camera_ever_connected = True
            self.camera_state = {**self.camera_state, **metrics, "connected": True}

    def update_browser(self, payload: dict[str, Any]) -> None:
        with self._lock:
            now = time.time()
            url = str(payload.get("url", ""))[:500]
            title = str(payload.get("title", ""))[:200]
            domain = str(payload.get("domain", "")).lower()[:120]
            page_text = str(payload.get("page_text", ""))[:1200]
            settings = self.db.get_settings()

            content_blocked = False
            content_reason = ""
            if settings.get("enable_content_filter", True) and url:
                is_study, reason = evaluate_page_study_relevance(url, domain, title, page_text)
                if not is_study:
                    content_blocked = True
                    content_reason = reason

            self.browser_state = {
                "connected": True,
                "url": url,
                "title": title,
                "domain": domain,
                "is_distracting": bool(payload.get("is_distracting", False)),
                "is_shorts": bool(payload.get("is_shorts", False)),
                "content_blocked": content_blocked,
                "content_reason": content_reason,
                "last_seen": now,
            }

    def _on_direct_browser_url(self, url: str) -> None:
        with self._lock:
            self.direct_browser_url = url
            self.direct_browser_ts = time.time()

    # ---------- Tick Loop ----------
    def tick(self) -> dict[str, Any]:
        """Advance timer, evaluate distraction rules, earn tokens, hit 2-hr milestones."""
        now_pre = time.time()
        polled_window: dict[str, str] | None = None
        if now_pre - self._last_win_poll >= 1.0:
            settings_pre = self.db.get_settings()
            if settings_pre.get("enable_window_tracker", True):
                polled_window = get_active_window_info()

        with self._lock:
            now = time.time()
            dt = max(0.0, min(2.0, now - self._last_tick))
            self._last_tick = now
            settings = self.db.get_settings()

            # Check camera connection staleness
            if now - self.last_camera_time > 4.5:
                self.camera_state["connected"] = False
            if now - self.browser_state.get("last_seen", 0.0) > 6.0:
                self.browser_state["connected"] = False

            if polled_window is not None:
                self._last_win_poll = now
                self.active_window = polled_window
                if not self.browser_state.get("connected") and self.state in ("FOCUSED", "WARNING"):
                    self.screen_monitor.get_active_browser_url_async(
                        polled_window.get("process", ""),
                        self._on_direct_browser_url,
                    )

            # Check active unlock/break expiry
            unlock = self.db.get_unlock()
            if self.state == "BREAK":
                if not unlock["active"]:
                    if self.session_id:
                        self.state = "FOCUSED"
                        self._last_breach_resolved_at = now
                        self.alarm.play_chime("lock_back")
                        self.alarm.speak("Break time is over! Back to studying.", bool(settings.get("tts_enabled", True)), min_interval=2.0)
                        self._emit_toast("Break Over!", "Sites re-locked. Back to focus!", "warning")
                    else:
                        self.state = "IDLE"
                        self.alarm.play_chime("lock_back")
                        self._emit_toast("Unlock Expired", "Entertainment sites re-locked.", "info")
                elif unlock["remaining_seconds"] <= 30 and not self._break_expiry_warned:
                    self._break_expiry_warned = True
                    self.alarm.play_chime("warning")
                    self._emit_toast("30 Seconds Left", "Your break is about to end!", "warning")

            # While actively studying, evaluate distractions + credit time
            if self.state in ("FOCUSED", "WARNING"):
                # Small grace period right after resolving a breach so user doesn't instantly double-breach
                in_grace = (now - self._last_breach_resolved_at) < 3.0
                trigger, detail, threshold = (None, "", 10.0) if in_grace else self._evaluate_distraction(now, settings)

                if trigger:
                    if self.warning_trigger != trigger:
                        self.warning_trigger = trigger
                        self.warning_detail = detail
                        self.warning_started_at = now
                        self.warning_threshold = threshold
                    else:
                        self.warning_detail = detail
                        self.warning_threshold = threshold

                    elapsed = now - (self.warning_started_at or now)
                    self.state = "WARNING"
                    if elapsed >= float(settings["warning_delay_seconds"]) and now - self._last_warn_chime >= 2.2:
                        self._last_warn_chime = now
                        self.alarm.play_chime("warning")
                    if elapsed >= threshold:
                        self.trigger_breach(trigger, detail)
                else:
                    # Focused! Clear warnings & reward time
                    self.warning_trigger = None
                    self.warning_started_at = None
                    self.warning_detail = ""
                    self.state = "FOCUSED"
                    self._credit_focus_seconds(dt, settings)

            # Periodic DB flush every 3s while session active
            if self.session_id and (now - self._last_db_flush >= 3.0):
                self._last_db_flush = now
                self.db.update_session(
                    self.session_id,
                    focused_seconds=round(self.focused_seconds, 1),
                    tokens_earned=round(self.session_tokens_earned, 3),
                    milestone_claimed=1 if self.milestone_claimed else 0,
                )

            return self.get_snapshot()

    def _evaluate_distraction(
        self, now: float, settings: dict[str, Any]
    ) -> tuple[str | None, str, float]:
        # 1. Distracting Windows app
        if settings.get("enable_window_tracker", True):
            hit_app = check_blocked_app(self.active_window, settings.get("blocked_apps", []))
            if hit_app:
                return (
                    "DISTRACTING_APP",
                    f"Opened {hit_app} ({self.active_window.get('title', '')[:45]})",
                    float(settings["distraction_tab_breach_seconds"]),
                )

        # 2. Browser extension distraction detection
        if self.browser_state.get("connected"):
            if self.browser_state.get("is_shorts") and settings.get("block_youtube_shorts", True):
                return (
                    "YOUTUBE_SHORTS",
                    "Scrolling YouTube Shorts during study mode",
                    2.5,
                )
            if self.browser_state.get("is_distracting"):
                dom = self.browser_state.get("domain") or "blocked site"
                return (
                    "DISTRACTING_SITE",
                    f"Visited {dom}",
                    float(settings["distraction_tab_breach_seconds"]),
                )
            if settings.get("enable_content_filter", True) and self.browser_state.get("content_blocked"):
                dom = self.browser_state.get("domain") or "this page"
                reason = self.browser_state.get("content_reason") or "Not study-related"
                return (
                    "DISTRACTING_SITE",
                    f"{dom}: {reason}",
                    float(settings["distraction_tab_breach_seconds"]),
                )

        # 2b. Direct UIA Browser URL fallback (works even without Chrome extension!)
        elif (now - self.direct_browser_ts) < 6.0 and self.direct_browser_url:
            u = self.direct_browser_url.lower()
            if "youtube.com/shorts" in u and settings.get("block_youtube_shorts", True):
                return ("YOUTUBE_SHORTS", "Scrolling YouTube Shorts during study mode", 2.5)
            for dom in settings.get("blocked_domains", []):
                d = dom.lower().strip().lstrip("www.")
                if d and d in u:
                    return ("DISTRACTING_SITE", f"Visited {d}", float(settings["distraction_tab_breach_seconds"]))
            if settings.get("enable_content_filter", True):
                title = self.active_window.get("title", "")
                is_study, reason = evaluate_page_study_relevance(u, u.split("/")[0], title, title)
                if not is_study:
                    return ("DISTRACTING_SITE", f"{reason} ({title[:40]})", float(settings["distraction_tab_breach_seconds"]))

        # 3. Camera AI checks
        if settings.get("enable_camera_ai", True):
            model_st = str(self.camera_state.get("model_status", ""))
            ai_loading = model_st.startswith("loading") or model_st == "initializing"
            cam_live = self.camera_state.get("connected", False)
            if not cam_live:
                # Only trigger CAMERA_LOST if AI is ready and camera connected before or > 15s into session
                if not ai_loading and (self.camera_ever_connected or (now - self.session_started_at) > 15.0):
                    return (
                        "CAMERA_LOST",
                        "Camera window closed or stopped sending frames",
                        float(settings["camera_lost_breach_seconds"]),
                    )
            else:
                if self.camera_state.get("camera_blocked"):
                    return (
                        "CAMERA_BLOCKED",
                        "Camera lens looks covered, pitch dark, or frozen",
                        4.0,
                    )
                if settings.get("enable_phone_detection", True) and self.camera_state.get("phone"):
                    return (
                        "PHONE_DETECTED",
                        "Phone detected in frame!",
                        float(settings["phone_breach_seconds"]),
                    )
                if not self.camera_state.get("person"):
                    return (
                        "LEFT_DESK",
                        "No one detected at the study desk",
                        float(settings["breach_delay_seconds"]),
                    )
                if settings.get("enable_gaze_detection", True) and self.camera_state.get("looking_away"):
                    yaw = self.camera_state.get("yaw", 0.0)
                    pitch = self.camera_state.get("pitch", 0.0)
                    direction = "sideways" if abs(yaw) >= float(settings["gaze_yaw_threshold"]) else "away from screen"
                    return (
                        "LOOKING_AWAY",
                        f"Head turned {direction} (yaw {yaw:+.2f}, pitch {pitch:+.2f})",
                        float(settings["look_away_breach_seconds"]),
                    )

        return None, "", 10.0

    def _credit_focus_seconds(self, dt: float, settings: dict[str, Any]) -> None:
        if dt <= 0:
            return
        self.focused_seconds += dt
        self.continuous_focus_seconds += dt
        self.db.record_study_time(dt)

        # Slow HP recovery while staying focused
        if self.focus_hp < 100.0:
            self.focus_hp = min(100.0, self.focus_hp + dt * 0.08)

        # First pay down Study Debt!
        debt = self.db.get_debt_seconds()
        if debt > 0:
            paid = min(debt, dt)
            self.db.add_debt_seconds(-paid)
            leftover = dt - paid
            if debt - paid <= 0.01:
                self._emit_toast("Debt Paid Off!", "You're clear! Tokens are flowing again.", "success")
                self.alarm.play_chime("lock_back")
        else:
            leftover = dt

        # Earn tokens once out of debt
        if leftover > 0:
            mult = compute_combo_multiplier(
                self.continuous_focus_seconds,
                bool(settings.get("allow_combo_bonus", True)),
            )
            sec_per_token = max(60.0, float(settings["minutes_per_token"]) * 60.0)
            earned = (leftover * mult) / sec_per_token
            self.token_carry_seconds += leftover
            # Flush integer/0.1 token increments to wallet ledger every 30s of focus to keep ledger readable
            if self.token_carry_seconds >= 30.0:
                chunk = (self.token_carry_seconds * mult) / sec_per_token
                self.token_carry_seconds = 0.0
                self.session_tokens_earned += chunk
                self.db.adjust_tokens(chunk, "study", f"Focused {self.subject} ({mult:.2f}x combo)")
            else:
                # Keep live fraction visible in snapshot
                _ = earned

        # 2-Hour Milestone Jackpot!
        milestone_secs = int(settings["milestone_minutes"]) * 60
        if not self.milestone_claimed and self.focused_seconds >= milestone_secs:
            self.milestone_claimed = True
            bonus = float(settings["milestone_bonus_tokens"])
            self.session_tokens_earned += bonus
            self.db.adjust_tokens(bonus, "milestone", f"🎉 {int(settings['milestone_minutes'])}m Milestone Jackpot!")
            self.db.increment_milestone_hit()
            self.last_milestone_event = {
                "id": time.time_ns(),
                "bonus_tokens": bonus,
                "minutes": int(settings["milestone_minutes"]),
                "ts": time.time(),
            }
            self.alarm.play_chime("reward")
            self.alarm.speak(
                f"Incredible work! You hit your {settings['milestone_minutes']} minute milestone and unlocked {int(bonus)} bonus entertainment tokens!",
                bool(settings.get("tts_enabled", True)),
                min_interval=1.0,
            )
            self._emit_toast(
                f"JACKPOT! +{int(bonus)} Bonus Tokens!",
                f"You crushed {settings['milestone_minutes']} minutes of focused study!",
                "jackpot",
            )

        # Auto-complete session when goal reached (only after milestone claimed and goal hit)
        if self.goal_seconds > 0 and self.focused_seconds >= self.goal_seconds:
            if self.token_carry_seconds > 0:
                mult = compute_combo_multiplier(
                    self.continuous_focus_seconds,
                    bool(settings.get("allow_combo_bonus", True)),
                )
                sec_per_token = max(60.0, float(settings["minutes_per_token"]) * 60.0)
                chunk = (self.token_carry_seconds * mult) / sec_per_token
                self.token_carry_seconds = 0.0
                self.session_tokens_earned += chunk
                self.db.adjust_tokens(chunk, "study", f"Completed {self.subject}")
            if self.session_id:
                self.db.update_session(
                    self.session_id,
                    ended_at=time.time(),
                    focused_seconds=round(self.focused_seconds, 1),
                    tokens_earned=round(self.session_tokens_earned, 3),
                    milestone_claimed=1 if self.milestone_claimed else 0,
                    status="completed",
                )
            self.session_id = None
            self.state = "COMPLETED"
            self.alarm.play_chime("reward")
            self._emit_toast("Study Goal Complete!", "Redeem your earned screen-time tokens in the Reward Store!", "jackpot")

    # ---------- Snapshot ----------
    def get_cached_snapshot(self) -> dict[str, Any]:
        """Lock-free snapshot read for the Tkinter HUD thread."""
        snap = self._cached_snapshot
        return snap if snap else self.get_snapshot()

    def get_snapshot(self) -> dict[str, Any]:
        with self._lock:
            now = time.time()
            settings = self.db.get_settings()
            wallet = self.db.get_wallet()
            unlock = self.db.get_unlock()
            today = self.db.get_today_stats()
            mult = compute_combo_multiplier(
                self.continuous_focus_seconds,
                bool(settings.get("allow_combo_bonus", True)),
            )
            pending_tok = (self.token_carry_seconds * mult) / max(60.0, float(settings["minutes_per_token"]) * 60.0)
            warn_elapsed = (now - self.warning_started_at) if self.warning_started_at else 0.0
            warn_progress = min(1.0, warn_elapsed / max(0.5, self.warning_threshold)) if self.warning_trigger else 0.0

            breach_payload = None
            if self.active_breach:
                away = now - self.active_breach["started_at"]
                rem_cd = max(0.0, float(settings["breach_cooldown_seconds"]) - away)
                breach_payload = {
                    **self.active_breach,
                    "away_seconds": round(away, 1),
                    "cooldown_remaining": round(rem_cd, 1),
                    "min_reason_chars": int(settings["min_reason_chars"]),
                }

            milestone_secs = int(settings["milestone_minutes"]) * 60
            snap = {
                "ts": now,
                "state": self.state,
                "session_id": self.session_id,
                "subject": self.subject,
                "goal_seconds": self.goal_seconds,
                "focused_seconds": round(self.focused_seconds, 1),
                "continuous_focus_seconds": round(self.continuous_focus_seconds, 1),
                "combo_multiplier": mult,
                "focus_hp": round(self.focus_hp, 1),
                "session_tokens_earned": round(self.session_tokens_earned + pending_tok, 2),
                "session_breaches": self.session_breaches,
                "milestone_seconds": milestone_secs,
                "milestone_progress": round(min(1.0, self.focused_seconds / max(1, milestone_secs)), 4),
                "milestone_claimed": self.milestone_claimed,
                "milestone_bonus_tokens": int(settings["milestone_bonus_tokens"]),
                "last_milestone_event": self.last_milestone_event,
                "wallet": {
                    **wallet,
                    "tokens_display": round(wallet.get("tokens", 0.0) + pending_tok, 2),
                    "debt_seconds": round(wallet.get("debt_seconds", 0.0), 1),
                },
                "unlock": unlock,
                "today": today,
                "warning": {
                    "active": self.warning_trigger is not None,
                    "trigger": self.warning_trigger,
                    "label": TRIGGER_LABELS.get(self.warning_trigger or "", ""),
                    "detail": self.warning_detail,
                    "elapsed": round(warn_elapsed, 1),
                    "threshold": round(self.warning_threshold, 1),
                    "progress": round(warn_progress, 3),
                },
                "breach": breach_payload,
                "camera": self.camera_state,
                "browser": self.browser_state,
                "active_window": self.active_window,
                "bio_breaks_used": self.db.count_recent_bio_breaks(3600),
                "bio_breaks_limit": int(settings["free_bio_breaks_per_hour"]),
                "media_command": self.media_command,
                "quit_phrase": QUIT_CONFIRM_PHRASE,
                "toasts": self.toast_queue[-5:],
                "extension_rules": {
                    "blocked_domains": settings.get("blocked_domains", []),
                    "block_youtube_shorts": bool(settings.get("block_youtube_shorts", True)),
                    "focus_tube_hide_feed": bool(settings.get("focus_tube_hide_feed", True)),
                    "focus_tube_hide_sidebar": bool(settings.get("focus_tube_hide_sidebar", True)),
                    "sites_locked": self.state in ("FOCUSED", "WARNING", "BREACH") or (
                        self.state == "BREAK" and unlock.get("mode") == "bio"
                    ),
                    "content_blocked": bool(
                        settings.get("enable_content_filter", True)
                        and self.browser_state.get("connected")
                        and self.browser_state.get("content_blocked")
                    ),
                    "content_reason": self.browser_state.get("content_reason", ""),
                    "unlock_active": bool(unlock.get("active") and unlock.get("mode") == "reward"),
                    "unlock_remaining_seconds": unlock.get("remaining_seconds", 0),
                },
            }
            self._cached_snapshot = snap
            return snap
