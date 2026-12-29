use std::fs;
use std::path::Path;

use chrono::Local;
use parking_lot::Mutex;
use rusqlite::{params, Connection, OptionalExtension};

use crate::config::{default_rewards, default_settings};
use crate::models::{ActiveUnlock, BreachRecord, RewardItem, Settings, Wallet};

pub struct FocusDB {
    conn: Mutex<Connection>,
}

fn today_key() -> String {
    Local::now().format("%Y-%m-%d").to_string()
}

fn now_unix() -> f64 {
    chrono::Utc::now().timestamp_millis() as f64 / 1000.0
}

impl FocusDB {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).map_err(|e| format!("create_dir_all failed: {e}"))?;
        }
        let conn = Connection::open(path).map_err(|e| format!("sqlite open failed: {e}"))?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=NORMAL;
             PRAGMA busy_timeout=5000;",
        )
        .map_err(|e| format!("pragma failed: {e}"))?;

        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        db.seed_defaults()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS settings (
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
                tokens_earned REAL NOT NULL DEFAULT 0
            );",
        )
        .map_err(|e| format!("init_schema failed: {e}"))?;
        Ok(())
    }

    fn seed_defaults(&self) -> Result<(), String> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT OR IGNORE INTO wallet (id, tokens, lifetime_earned, lifetime_spent, debt_seconds, streak_days, best_streak_days)
             VALUES (1, 0, 0, 0, 0, 0, 0)",
            [],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR IGNORE INTO active_unlock (id, mode) VALUES (1, 'none')",
            [],
        )
        .map_err(|e| e.to_string())?;

        let reward_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM rewards", [], |r| r.get(0))
            .unwrap_or(0);
        if reward_count == 0 {
            for r in default_rewards() {
                conn.execute(
                    "INSERT INTO rewards (title, description, cost_tokens, unlock_minutes, category, icon)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![r.title, r.description, r.cost_tokens, r.unlock_minutes, r.category, r.icon],
                )
                .map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    pub fn load_settings(&self) -> Settings {
        let conn = self.conn.lock();
        let mut settings = default_settings();
        if let Ok(Some(raw)) = conn
            .query_row("SELECT value FROM settings WHERE key = 'app_settings_v2'", [], |r| r.get::<_, String>(0))
            .optional()
        {
            if let Ok(parsed) = serde_json::from_str::<Settings>(&raw) {
                settings = parsed;
            }
        }
        settings
    }

    pub fn save_settings(&self, settings: &Settings) -> Result<(), String> {
        let conn = self.conn.lock();
        let raw = serde_json::to_string(settings).map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO settings (key, value) VALUES ('app_settings_v2', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![raw],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn get_wallet(&self) -> Wallet {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT tokens, lifetime_earned, lifetime_spent, debt_seconds, streak_days, best_streak_days, last_study_date
             FROM wallet WHERE id = 1",
            [],
            |r| {
                Ok(Wallet {
                    tokens: r.get(0)?,
                    lifetime_earned: r.get(1)?,
                    lifetime_spent: r.get(2)?,
                    debt_seconds: r.get(3)?,
                    streak_days: r.get::<_, i64>(4)?.max(0) as u32,
                    best_streak_days: r.get::<_, i64>(5)?.max(0) as u32,
                    last_study_date: r.get(6)?,
                })
            },
        )
        .unwrap_or(Wallet {
            tokens: 0.0,
            lifetime_earned: 0.0,
            lifetime_spent: 0.0,
            debt_seconds: 0.0,
            streak_days: 0,
            best_streak_days: 0,
            last_study_date: None,
        })
    }

    pub fn add_tokens(&self, amount: f64, kind: &str, note: &str) {
        let conn = self.conn.lock();
        if amount >= 0.0 {
            let _ = conn.execute(
                "UPDATE wallet SET tokens = tokens + ?1, lifetime_earned = lifetime_earned + ?1 WHERE id = 1",
                params![amount],
            );
        } else {
            let deduct = amount.abs();
            let _ = conn.execute(
                "UPDATE wallet SET tokens = MAX(0, tokens - ?1), lifetime_spent = lifetime_spent + ?1 WHERE id = 1",
                params![deduct],
            );
        }
        let _ = conn.execute(
            "INSERT INTO token_ledger (amount, kind, note, created_at) VALUES (?1, ?2, ?3, ?4)",
            params![amount, kind, note, now_unix()],
        );
    }

    pub fn add_debt_seconds(&self, seconds: f64) {
        let conn = self.conn.lock();
        let _ = conn.execute(
            "UPDATE wallet SET debt_seconds = MAX(0, debt_seconds + ?1) WHERE id = 1",
            params![seconds],
        );
    }

    pub fn touch_study_streak(&self) {
        let today = today_key();
        let yesterday = (Local::now() - chrono::Duration::days(1))
            .format("%Y-%m-%d")
            .to_string();
        let conn = self.conn.lock();
        if let Ok((streak, best, last_date)) = conn.query_row(
            "SELECT streak_days, best_streak_days, last_study_date FROM wallet WHERE id = 1",
            [],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, Option<String>>(2)?)),
        ) {
            if last_date.as_deref() == Some(today.as_str()) {
                return;
            }
            let next = if last_date.as_deref() == Some(yesterday.as_str()) {
                streak + 1
            } else {
                1
            };
            let next_best = best.max(next);
            let _ = conn.execute(
                "UPDATE wallet SET streak_days = ?1, best_streak_days = ?2, last_study_date = ?3 WHERE id = 1",
                params![next, next_best, today],
            );
        }
    }

    pub fn add_daily_focus(&self, seconds: f64, tokens: f64) {
        let conn = self.conn.lock();
        let dk = today_key();
        let _ = conn.execute(
            "INSERT INTO daily_stats (date_key, focused_seconds, breach_count, tokens_earned)
             VALUES (?1, ?2, 0, ?3)
             ON CONFLICT(date_key) DO UPDATE SET
               focused_seconds = focused_seconds + excluded.focused_seconds,
               tokens_earned = tokens_earned + excluded.tokens_earned",
            params![dk, seconds, tokens],
        );
    }

    pub fn today_focused_seconds(&self) -> f64 {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT focused_seconds FROM daily_stats WHERE date_key = ?1",
            params![today_key()],
            |r| r.get(0),
        )
        .unwrap_or(0.0)
    }

    pub fn start_session(&self, subject: &str, goal_seconds: u32) -> Result<i64, String> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO sessions (subject, goal_seconds, started_at, status) VALUES (?1, ?2, ?3, 'active')",
            params![subject, goal_seconds as i64, now_unix()],
        )
        .map_err(|e| e.to_string())?;
        Ok(conn.last_insert_rowid())
    }

    pub fn update_session(&self, id: i64, focused: f64, breaches: u32, tokens: f64, milestone: bool) {
        let conn = self.conn.lock();
        let _ = conn.execute(
            "UPDATE sessions SET focused_seconds = ?1, breach_count = ?2, tokens_earned = ?3, milestone_claimed = ?4 WHERE id = ?5",
            params![focused, breaches as i64, tokens, if milestone { 1 } else { 0 }, id],
        );
    }

    pub fn end_session(&self, id: i64, status: &str, reason: Option<&str>) {
        let conn = self.conn.lock();
        let _ = conn.execute(
            "UPDATE sessions SET ended_at = ?1, status = ?2, quit_reason = ?3 WHERE id = ?4",
            params![now_unix(), status, reason, id],
        );
    }

    pub fn create_breach(
        &self,
        session_id: Option<i64>,
        trigger_type: &str,
        detail: &str,
        debt_minutes: u32,
        token_penalty: f64,
    ) -> Result<i64, String> {
        let conn = self.conn.lock();
        let dk = today_key();
        conn.execute(
            "INSERT INTO breaches (session_id, trigger_type, detail, started_at, debt_minutes, token_penalty, date_key)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                session_id,
                trigger_type,
                detail,
                now_unix(),
                debt_minutes as i64,
                token_penalty,
                dk
            ],
        )
        .map_err(|e| e.to_string())?;
        let bid = conn.last_insert_rowid();
        let _ = conn.execute(
            "INSERT INTO daily_stats (date_key, focused_seconds, breach_count, tokens_earned)
             VALUES (?1, 0, 1, 0)
             ON CONFLICT(date_key) DO UPDATE SET breach_count = breach_count + 1",
            params![dk],
        );
        Ok(bid)
    }

    pub fn resolve_breach(&self, id: i64, away_seconds: f64, reason: &str) {
        let conn = self.conn.lock();
        let _ = conn.execute(
            "UPDATE breaches SET resolved_at = ?1, away_seconds = ?2, reason = ?3 WHERE id = ?4",
            params![now_unix(), away_seconds, reason, id],
        );
    }

    pub fn list_breaches(&self, limit: usize) -> Vec<BreachRecord> {
        let conn = self.conn.lock();
        let mut out = Vec::new();
        if let Ok(mut stmt) = conn.prepare(
            "SELECT id, session_id, trigger_type, detail, started_at, resolved_at, away_seconds, debt_minutes, token_penalty, reason, date_key
             FROM breaches ORDER BY id DESC LIMIT ?1",
        ) {
            if let Ok(rows) = stmt.query_map(params![limit as i64], |r| {
                Ok(BreachRecord {
                    id: r.get(0)?,
                    session_id: r.get(1)?,
                    trigger_type: r.get(2)?,
                    detail: r.get(3)?,
                    started_at: r.get(4)?,
                    resolved_at: r.get(5)?,
                    away_seconds: r.get(6)?,
                    debt_minutes: r.get::<_, i64>(7)?.max(0) as u32,
                    token_penalty: r.get(8)?,
                    reason: r.get(9)?,
                    date_key: r.get(10)?,
                })
            }) {
                for row in rows.flatten() {
                    out.push(row);
                }
            }
        }
        out
    }

    pub fn list_rewards(&self) -> Vec<RewardItem> {
        let conn = self.conn.lock();
        let mut out = Vec::new();
        if let Ok(mut stmt) = conn.prepare(
            "SELECT id, title, description, cost_tokens, unlock_minutes, category, icon, times_redeemed
             FROM rewards ORDER BY cost_tokens ASC",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok(RewardItem {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    description: r.get(2)?,
                    cost_tokens: r.get(3)?,
                    unlock_minutes: r.get::<_, i64>(4)?.max(0) as u32,
                    category: r.get(5)?,
                    icon: r.get(6)?,
                    times_redeemed: r.get::<_, i64>(7)?.max(0) as u32,
                })
            }) {
                for row in rows.flatten() {
                    out.push(row);
                }
            }
        }
        out
    }

    pub fn increment_reward_redeemed(&self, id: i64) {
        let conn = self.conn.lock();
        let _ = conn.execute(
            "UPDATE rewards SET times_redeemed = times_redeemed + 1 WHERE id = ?1",
            params![id],
        );
    }

    pub fn get_active_unlock(&self) -> ActiveUnlock {
        let conn = self.conn.lock();
        conn.query_row(
            "SELECT reward_title, started_at, ends_at, mode FROM active_unlock WHERE id = 1",
            [],
            |r| {
                Ok(ActiveUnlock {
                    reward_title: r.get(0)?,
                    started_at: r.get(1)?,
                    ends_at: r.get(2)?,
                    mode: r.get(3)?,
                })
            },
        )
        .unwrap_or(ActiveUnlock {
            reward_title: None,
            started_at: None,
            ends_at: None,
            mode: "none".into(),
        })
    }

    pub fn set_active_unlock(&self, title: Option<&str>, started: Option<f64>, ends: Option<f64>, mode: &str) {
        let conn = self.conn.lock();
        let _ = conn.execute(
            "UPDATE active_unlock SET reward_title = ?1, started_at = ?2, ends_at = ?3, mode = ?4 WHERE id = 1",
            params![title, started, ends, mode],
        );
    }
}
