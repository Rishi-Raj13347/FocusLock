"""Thread-safe SQLite database layer for FocusLock."""

from __future__ import annotations

import json
import math
import sqlite3
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Any

from .config import DATA_DIR, DB_PATH, DEFAULT_REWARDS, DEFAULT_SETTINGS


def _today_key() -> str:
    return datetime.now().strftime("%Y-%m-%d")


class FocusDB:
    def __init__(self, db_path: Path | None = None) -> None:
        self.db_path = db_path or DB_PATH
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._closed = False
        self._conn = sqlite3.connect(str(self.db_path), check_same_thread=False, timeout=5.0)
        self._conn.row_factory = sqlite3.Row
        with self._lock:
            self._conn.execute("PRAGMA journal_mode=WAL;")
            self._conn.execute("PRAGMA synchronous=NORMAL;")
            self._conn.execute("PRAGMA busy_timeout=5000;")
            self._conn.execute("PRAGMA foreign_keys=ON;")
            self._init_schema()
            self._seed_defaults()

    def close(self) -> None:
        with self._lock:
            if not self._closed:
                self._closed = True
                self._conn.close()

    def _init_schema(self) -> None:
        self._conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS wallet (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                tokens REAL NOT NULL DEFAULT 0,
                lifetime_earned REAL NOT NULL DEFAULT 0,
                lifetime_spent REAL NOT NULL DEFAULT 0,
                debt_seconds REAL NOT NULL DEFAULT 0,
                streak_days INTEGER NOT NULL DEFAULT 0,
                best_streak_days INTEGER NOT NULL DEFAULT 0,
                last_study_date TEXT
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                subject TEXT NOT NULL DEFAULT 'General Study',
                goal_seconds INTEGER NOT NULL,
                started_at REAL NOT NULL,
                ended_at REAL,
                focused_seconds REAL NOT NULL DEFAULT 0,
                breach_count INTEGER NOT NULL DEFAULT 0,
                tokens_earned REAL NOT NULL DEFAULT 0,
                milestone_claimed INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'active',
                quit_reason TEXT
            );

            CREATE TABLE IF NOT EXISTS breaches (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id INTEGER,
                trigger_type TEXT NOT NULL,
                detail TEXT NOT NULL DEFAULT '',
                started_at REAL NOT NULL,
                resolved_at REAL,
                away_seconds REAL NOT NULL DEFAULT 0,
                debt_minutes INTEGER NOT NULL DEFAULT 0,
                token_penalty REAL NOT NULL DEFAULT 0,
                reason TEXT,
                date_key TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS rewards (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                cost_tokens REAL NOT NULL,
                unlock_minutes INTEGER NOT NULL DEFAULT 0,
                category TEXT NOT NULL DEFAULT 'break',
                icon TEXT NOT NULL DEFAULT '🎁',
                times_redeemed INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS token_ledger (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                amount REAL NOT NULL,
                kind TEXT NOT NULL,
                note TEXT NOT NULL,
                created_at REAL NOT NULL
            );

            CREATE TABLE IF NOT EXISTS active_unlock (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                reward_title TEXT,
                started_at REAL,
                ends_at REAL,
                mode TEXT NOT NULL DEFAULT 'none'
            );

            CREATE TABLE IF NOT EXISTS daily_stats (
                date_key TEXT PRIMARY KEY,
                focused_seconds REAL NOT NULL DEFAULT 0,
                breach_count INTEGER NOT NULL DEFAULT 0,
                tokens_earned REAL NOT NULL DEFAULT 0,
                tokens_spent REAL NOT NULL DEFAULT 0,
                milestones_hit INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS bio_breaks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id INTEGER,
                reason TEXT NOT NULL,
                started_at REAL NOT NULL,
                duration_seconds INTEGER NOT NULL
            );
            """
        )
        self._conn.commit()

    def _seed_defaults(self) -> None:
        self._conn.execute("INSERT OR IGNORE INTO wallet (id, tokens) VALUES (1, 0)")
        self._conn.execute("INSERT OR IGNORE INTO active_unlock (id, mode) VALUES (1, 'none')")
        for key, value in DEFAULT_SETTINGS.items():
            self._conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (key, json.dumps(value)),
            )
        count = self._conn.execute("SELECT COUNT(*) AS c FROM rewards").fetchone()["c"]
        if count == 0:
            for r in DEFAULT_REWARDS:
                self._conn.execute(
                    """
                    INSERT INTO rewards (title, description, cost_tokens, unlock_minutes, category, icon)
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (
                        r["title"],
                        r["description"],
                        r["cost_tokens"],
                        r["unlock_minutes"],
                        r["category"],
                        r["icon"],
                    ),
                )
        self._conn.commit()

    # ---------- Settings ----------
    def get_settings(self) -> dict[str, Any]:
        with self._lock:
            rows = self._conn.execute("SELECT key, value FROM settings").fetchall()
            data = dict(DEFAULT_SETTINGS)
            for row in rows:
                try:
                    data[row["key"]] = json.loads(row["value"])
                except json.JSONDecodeError:
                    data[row["key"]] = row["value"]
            return data

    def update_settings(self, updates: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            for key, value in updates.items():
                if key in DEFAULT_SETTINGS:
                    self._conn.execute(
                        "INSERT INTO settings (key, value) VALUES (?, ?) "
                        "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                        (key, json.dumps(value)),
                    )
            self._conn.commit()
            return self.get_settings()

    # ---------- Wallet & Debt ----------
    def get_wallet(self) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute("SELECT * FROM wallet WHERE id = 1").fetchone()
            return dict(row) if row else {}

    def adjust_tokens(self, amount: float, kind: str, note: str) -> dict[str, Any]:
        if not math.isfinite(amount):
            raise ValueError("Token amount must be finite")
        with self._lock:
            wallet = self.get_wallet()
            old_tokens = float(wallet["tokens"])
            new_tokens = max(0.0, old_tokens + amount)
            actual_delta = new_tokens - old_tokens
            earned = wallet["lifetime_earned"] + (actual_delta if actual_delta > 0 else 0.0)
            spent = wallet["lifetime_spent"] + (abs(actual_delta) if actual_delta < 0 else 0.0)
            self._conn.execute(
                "UPDATE wallet SET tokens = ?, lifetime_earned = ?, lifetime_spent = ? WHERE id = 1",
                (round(new_tokens, 3), round(earned, 3), round(spent, 3)),
            )
            self._conn.execute(
                "INSERT INTO token_ledger (amount, kind, note, created_at) VALUES (?, ?, ?, ?)",
                (round(actual_delta, 3), kind, note, time.time()),
            )
            today = _today_key()
            self._ensure_daily(today)
            if actual_delta > 0:
                self._conn.execute(
                    "UPDATE daily_stats SET tokens_earned = tokens_earned + ? WHERE date_key = ?",
                    (round(actual_delta, 3), today),
                )
            elif actual_delta < 0:
                self._conn.execute(
                    "UPDATE daily_stats SET tokens_spent = tokens_spent + ? WHERE date_key = ?",
                    (round(abs(actual_delta), 3), today),
                )
            self._conn.commit()
            return self.get_wallet()

    def add_debt_seconds(self, seconds: float) -> float:
        with self._lock:
            self._conn.execute(
                "UPDATE wallet SET debt_seconds = MAX(0, debt_seconds + ?) WHERE id = 1",
                (seconds,),
            )
            self._conn.commit()
            return self.get_wallet()["debt_seconds"]

    def get_debt_seconds(self) -> float:
        return float(self.get_wallet().get("debt_seconds", 0.0))

    def record_study_time(self, seconds: float) -> None:
        today = _today_key()
        with self._lock:
            self._ensure_daily(today)
            self._conn.execute(
                "UPDATE daily_stats SET focused_seconds = focused_seconds + ? WHERE date_key = ?",
                (seconds, today),
            )
            wallet = self.get_wallet()
            last_date = wallet.get("last_study_date")
            if last_date != today:
                # Update streak if studied at least 1 minute today
                row = self._conn.execute(
                    "SELECT focused_seconds FROM daily_stats WHERE date_key = ?",
                    (today,),
                ).fetchone()
                if row and row["focused_seconds"] >= 60:
                    streak = wallet["streak_days"]
                    if last_date:
                        try:
                            prev = datetime.strptime(last_date, "%Y-%m-%d").date()
                            curr = datetime.strptime(today, "%Y-%m-%d").date()
                            diff = (curr - prev).days
                            streak = streak + 1 if diff == 1 else (streak if diff == 0 else 1)
                        except ValueError:
                            streak = 1
                    else:
                        streak = 1
                    best = max(wallet["best_streak_days"], streak)
                    self._conn.execute(
                        "UPDATE wallet SET streak_days = ?, best_streak_days = ?, last_study_date = ? WHERE id = 1",
                        (streak, best, today),
                    )
            self._conn.commit()

    def _ensure_daily(self, date_key: str) -> None:
        self._conn.execute(
            "INSERT OR IGNORE INTO daily_stats (date_key) VALUES (?)",
            (date_key,),
        )

    # ---------- Active Unlock / Break ----------
    def set_unlock(self, title: str, duration_seconds: int, mode: str = "reward") -> dict[str, Any]:
        now = time.time()
        ends_at = now + duration_seconds
        with self._lock:
            self._conn.execute(
                "UPDATE active_unlock SET reward_title = ?, started_at = ?, ends_at = ?, mode = ? WHERE id = 1",
                (title, now, ends_at, mode),
            )
            self._conn.commit()
            return self.get_unlock()

    def clear_unlock(self) -> None:
        with self._lock:
            self._conn.execute(
                "UPDATE active_unlock SET reward_title = NULL, started_at = NULL, ends_at = NULL, mode = 'none' WHERE id = 1"
            )
            self._conn.commit()

    def get_unlock(self) -> dict[str, Any]:
        with self._lock:
            row = self._conn.execute("SELECT * FROM active_unlock WHERE id = 1").fetchone()
            if not row:
                return {"active": False, "mode": "none", "remaining_seconds": 0}
            d = dict(row)
            now = time.time()
            if d["mode"] != "none" and d["ends_at"] and d["ends_at"] > now:
                return {
                    "active": True,
                    "mode": d["mode"],
                    "reward_title": d["reward_title"],
                    "started_at": d["started_at"],
                    "ends_at": d["ends_at"],
                    "remaining_seconds": round(d["ends_at"] - now, 1),
                }
            if d["mode"] != "none":
                self._conn.execute(
                    "UPDATE active_unlock SET reward_title = NULL, started_at = NULL, ends_at = NULL, mode = 'none' WHERE id = 1"
                )
                self._conn.commit()
            return {"active": False, "mode": "none", "remaining_seconds": 0}

    # ---------- Sessions ----------
    def create_session(self, subject: str, goal_seconds: int) -> int:
        with self._lock:
            cur = self._conn.execute(
                "INSERT INTO sessions (subject, goal_seconds, started_at, status) VALUES (?, ?, ?, 'active')",
                (subject or "General Study", goal_seconds, time.time()),
            )
            self._conn.commit()
            return int(cur.lastrowid)

    def update_session(self, session_id: int, **fields: Any) -> None:
        if not fields:
            return
        cols = ", ".join(f"{k} = ?" for k in fields.keys())
        vals = list(fields.values()) + [session_id]
        with self._lock:
            self._conn.execute(f"UPDATE sessions SET {cols} WHERE id = ?", vals)
            self._conn.commit()

    def increment_milestone_hit(self) -> None:
        today = _today_key()
        with self._lock:
            self._ensure_daily(today)
            self._conn.execute(
                "UPDATE daily_stats SET milestones_hit = milestones_hit + 1 WHERE date_key = ?",
                (today,),
            )
            self._conn.commit()

    def get_recent_sessions(self, limit: int = 20) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM sessions ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
            return [dict(r) for r in rows]

    # ---------- Breaches (Wall of Shame) ----------
    def create_breach(
        self,
        session_id: int | None,
        trigger_type: str,
        detail: str,
        debt_minutes: int,
        token_penalty: float,
    ) -> int:
        now = time.time()
        today = _today_key()
        with self._lock:
            self._ensure_daily(today)
            cur = self._conn.execute(
                """
                INSERT INTO breaches
                (session_id, trigger_type, detail, started_at, debt_minutes, token_penalty, date_key)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (session_id, trigger_type, detail, now, debt_minutes, token_penalty, today),
            )
            self._conn.execute(
                "UPDATE daily_stats SET breach_count = breach_count + 1 WHERE date_key = ?",
                (today,),
            )
            if session_id:
                self._conn.execute(
                    "UPDATE sessions SET breach_count = breach_count + 1 WHERE id = ?",
                    (session_id,),
                )
            self._conn.commit()
            return int(cur.lastrowid)

    def resolve_breach(self, breach_id: int, reason: str, away_seconds: float) -> None:
        with self._lock:
            self._conn.execute(
                "UPDATE breaches SET resolved_at = ?, reason = ?, away_seconds = ? WHERE id = ?",
                (time.time(), reason, round(away_seconds, 1), breach_id),
            )
            self._conn.commit()

    def get_breaches(self, limit: int = 50) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM breaches ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
            return [dict(r) for r in rows]

    def get_today_breach_count(self) -> int:
        with self._lock:
            row = self._conn.execute(
                "SELECT breach_count FROM daily_stats WHERE date_key = ?",
                (_today_key(),),
            ).fetchone()
            return int(row["breach_count"]) if row else 0

    def get_today_stats(self) -> dict[str, Any]:
        today = _today_key()
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM daily_stats WHERE date_key = ?", (today,)
            ).fetchone()
            if row:
                return dict(row)
            return {
                "date_key": today,
                "focused_seconds": 0.0,
                "breach_count": 0,
                "tokens_earned": 0.0,
                "tokens_spent": 0.0,
                "milestones_hit": 0,
            }

    def get_weekly_stats(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM daily_stats ORDER BY date_key DESC LIMIT 7"
            ).fetchall()
            return list(reversed([dict(r) for r in rows]))

    # ---------- Rewards ----------
    def get_rewards(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM rewards ORDER BY cost_tokens ASC, id ASC").fetchall()
            return [dict(r) for r in rows]

    def add_reward(
        self, title: str, description: str, cost_tokens: float, unlock_minutes: int, category: str, icon: str
    ) -> dict[str, Any]:
        with self._lock:
            cur = self._conn.execute(
                """
                INSERT INTO rewards (title, description, cost_tokens, unlock_minutes, category, icon)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (title, description, cost_tokens, unlock_minutes, category, icon or "🎁"),
            )
            self._conn.commit()
            row = self._conn.execute("SELECT * FROM rewards WHERE id = ?", (cur.lastrowid,)).fetchone()
            return dict(row)

    def delete_reward(self, reward_id: int) -> None:
        with self._lock:
            self._conn.execute("DELETE FROM rewards WHERE id = ?", (reward_id,))
            self._conn.commit()

    def get_reward(self, reward_id: int) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute("SELECT * FROM rewards WHERE id = ?", (reward_id,)).fetchone()
            return dict(row) if row else None

    def mark_reward_redeemed(self, reward_id: int) -> None:
        with self._lock:
            self._conn.execute(
                "UPDATE rewards SET times_redeemed = times_redeemed + 1 WHERE id = ?",
                (reward_id,),
            )
            self._conn.commit()

    def get_ledger(self, limit: int = 30) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM token_ledger ORDER BY id DESC LIMIT ?", (limit,)
            ).fetchall()
            return [dict(r) for r in rows]

    def record_bio_break(self, session_id: int | None, reason: str, duration_seconds: int) -> None:
        with self._lock:
            self._conn.execute(
                "INSERT INTO bio_breaks (session_id, reason, started_at, duration_seconds) VALUES (?, ?, ?, ?)",
                (session_id, reason, time.time(), duration_seconds),
            )
            self._conn.commit()

    def count_recent_bio_breaks(self, window_seconds: int = 3600) -> int:
        cutoff = time.time() - window_seconds
        with self._lock:
            row = self._conn.execute(
                "SELECT COUNT(*) AS c FROM bio_breaks WHERE started_at >= ?", (cutoff,)
            ).fetchone()
            return int(row["c"]) if row else 0
