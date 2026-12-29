use std::sync::Arc;
use chrono::Utc;
use parking_lot::Mutex;

use crate::config::{default_study_links, trigger_label, PLEDGE_PHRASES, QUIT_CONFIRM_PHRASE};
use crate::db::FocusDB;
use crate::models::{
    ActionResult, ActiveBreach, ActiveWindowInfo, AppSnapshot, SessionInfo, Settings,
    VisionTelemetry, WarningState,
};
use crate::win_tracker::{check_blocked_app, get_active_window_info, AlarmController};

fn now_unix() -> f64 {
    Utc::now().timestamp_millis() as f64 / 1000.0
}

const KEYBOARD_MASH: &[&str] = &[
    "asdf", "qwer", "zxcv", "hjkl", "jkl;", "1234", "0987", "abcd", "aaaa", "bbbb", "ssss", "xxxx",
    "zzzz",
];

pub fn validate_reason(text: &str, min_chars: usize) -> Result<String, String> {
    let cleaned = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if cleaned.len() < min_chars {
        return Err(format!(
            "Write an honest reason (at least {min_chars} characters; currently {}).",
            cleaned.len()
        ));
    }
    let low = cleaned.to_lowercase();
    for bad in KEYBOARD_MASH {
        if low.contains(bad) {
            return Err("No keyboard mashing — write the actual reason you lost focus.".into());
        }
    }
    let words: Vec<&str> = low
        .split(|c: char| !c.is_ascii_alphabetic())
        .filter(|w| w.len() >= 2)
        .collect();
    if words.len() < 4 {
        return Err("Use at least 4 real words explaining why you left or got distracted.".into());
    }
    let mut unique = std::collections::HashSet::new();
    for w in &words {
        unique.insert(*w);
    }
    if unique.len() < 3 {
        return Err("Stop repeating the same word — be specific about what happened.".into());
    }
    let letters: Vec<char> = low.chars().filter(|c| c.is_ascii_alphabetic()).collect();
    if !letters.is_empty() {
        let mut counts = std::collections::HashMap::new();
        for c in &letters {
            *counts.entry(*c).or_insert(0usize) += 1;
        }
        let max_freq = *counts.values().max().unwrap_or(&0) as f64 / letters.len() as f64;
        if max_freq > 0.45 {
            return Err("Too many repeated letters. Please write a genuine explanation.".into());
        }
    }
    Ok(cleaned)
}

struct InnerState {
    session: Option<SessionInfo>,
    combo_seconds: f64,
    warning: Option<WarningState>,
    active_breach: Option<ActiveBreach>,
    vision: VisionTelemetry,
    active_window: ActiveWindowInfo,
    last_ext_heartbeat: f64,
    bio_breaks_used: u32,
    last_tick: f64,
    last_distraction_trigger: Option<(String, String)>,
    distraction_elapsed: f64,
    camera_lost_elapsed: f64,
    token_accumulator: f64,
    db_sync_elapsed: f64,
}

pub struct AccountabilityEngine {
    db: Arc<FocusDB>,
    alarm: AlarmController,
    state: Mutex<InnerState>,
}

impl AccountabilityEngine {
    pub fn new(db: Arc<FocusDB>) -> Self {
        Self {
            db,
            alarm: AlarmController::new(),
            state: Mutex::new(InnerState {
                session: None,
                combo_seconds: 0.0,
                warning: None,
                active_breach: None,
                vision: VisionTelemetry::default(),
                active_window: ActiveWindowInfo {
                    title: String::new(),
                    process: String::new(),
                },
                last_ext_heartbeat: 0.0,
                bio_breaks_used: 0,
                last_tick: now_unix(),
                last_distraction_trigger: None,
                distraction_elapsed: 0.0,
                camera_lost_elapsed: 0.0,
                token_accumulator: 0.0,
                db_sync_elapsed: 0.0,
            }),
        }
    }

    fn combo_multiplier(combo_seconds: f64, allow: bool) -> f64 {
        if !allow {
            return 1.0;
        }
        let mins = combo_seconds / 60.0;
        if mins >= 60.0 {
            2.0
        } else if mins >= 30.0 {
            1.5
        } else if mins >= 15.0 {
            1.25
        } else {
            1.0
        }
    }

    fn debt_minutes_for(trigger: &str, settings: &Settings) -> u32 {
        let base = match trigger {
            "LEFT_DESK" => settings.debt_left_desk_min,
            "PHONE_DETECTED" => settings.debt_phone_min,
            "LOOKING_AWAY" => settings.debt_look_away_min,
            "CAMERA_BLOCKED" | "CAMERA_LOST" => settings.debt_camera_blocked_min,
            _ => settings.debt_distraction_min,
        };
        match settings.strictness.as_str() {
            "chill" => base.saturating_sub(1).max(1),
            "punishing" => base,
            _ => base,
        }
    }

    pub fn snapshot(&self) -> AppSnapshot {
        let settings = self.db.load_settings();
        let wallet = self.db.get_wallet();
        let active_unlock = self.db.get_active_unlock();
        let now = now_unix();
        let is_break = active_unlock.mode != "none"
            && active_unlock.ends_at.map(|e| e > now).unwrap_or(false);

        let st = self.state.lock();
        let phase = if st.active_breach.is_some() {
            "breach"
        } else if is_break {
            "break"
        } else if st.warning.is_some() {
            "warning"
        } else if st.session.is_some() {
            "focusing"
        } else {
            "idle"
        }
        .to_string();

        AppSnapshot {
            phase,
            session: st.session.clone(),
            wallet,
            combo_multiplier: Self::combo_multiplier(st.combo_seconds, settings.allow_combo_bonus),
            combo_seconds: st.combo_seconds,
            active_unlock,
            warning: st.warning.clone(),
            active_breach: st.active_breach.clone(),
            active_window: st.active_window.clone(),
            vision: st.vision.clone(),
            extension_connected: (now - st.last_ext_heartbeat) < 8.0,
            settings,
            rewards: self.db.list_rewards(),
            breaches: self.db.list_breaches(50),
            study_links: default_study_links(),
            quit_phrase: QUIT_CONFIRM_PHRASE.into(),
            today_focused_seconds: self.db.today_focused_seconds(),
            bio_breaks_used: st.bio_breaks_used,
        }
    }

    pub fn start_session(&self, subject: String, goal_minutes: u32) -> ActionResult {
        let goal_sec = goal_minutes.clamp(5, 360) * 60;
        let clean_subject = if subject.trim().is_empty() {
            "Deep Study".into()
        } else {
            subject.trim().to_string()
        };
        let sid = match self.db.start_session(&clean_subject, goal_sec) {
            Ok(id) => id,
            Err(e) => return ActionResult { ok: false, message: e },
        };
        let mut st = self.state.lock();
        st.session = Some(SessionInfo {
            id: sid,
            subject: clean_subject,
            goal_seconds: goal_sec,
            started_at: now_unix(),
            focused_seconds: 0.0,
            breach_count: 0,
            tokens_earned: 0.0,
            milestone_claimed: false,
        });
        st.combo_seconds = 0.0;
        st.warning = None;
        st.active_breach = None;
        st.distraction_elapsed = 0.0;
        st.camera_lost_elapsed = 0.0;
        st.last_tick = now_unix();
        st.bio_breaks_used = 0;
        self.db.touch_study_streak();
        ActionResult {
            ok: true,
            message: "Locked in. Stay focused!".into(),
        }
    }

    pub fn end_session(&self, confirm_phrase: String, reason: String) -> ActionResult {
        let has_session = self.state.lock().session.is_some();
        if !has_session {
            return ActionResult {
                ok: false,
                message: "No active session.".into(),
            };
        }
        if confirm_phrase.trim().to_lowercase() != QUIT_CONFIRM_PHRASE.to_lowercase() {
            return ActionResult {
                ok: false,
                message: format!("Type the exact confirmation phrase: \"{QUIT_CONFIRM_PHRASE}\""),
            };
        }
        let cleaned = match validate_reason(&reason, 12) {
            Ok(c) => c,
            Err(e) => return ActionResult { ok: false, message: e },
        };
        self.alarm.stop();
        let mut st = self.state.lock();
        if let Some(s) = st.session.take() {
            self.db.update_session(
                s.id,
                s.focused_seconds,
                s.breach_count,
                s.tokens_earned,
                s.milestone_claimed,
            );
            self.db.end_session(s.id, "ended", Some(&cleaned));
        }
        st.warning = None;
        st.active_breach = None;
        st.combo_seconds = 0.0;
        ActionResult {
            ok: true,
            message: "Session ended cleanly.".into(),
        }
    }

    pub fn update_vision(&self, telemetry: VisionTelemetry) {
        let mut st = self.state.lock();
        st.vision = telemetry;
        if st.vision.camera_active {
            st.camera_lost_elapsed = 0.0;
        }
    }

    pub fn report_extension_event(&self, trigger: Option<String>, detail: String) {
        let mut st = self.state.lock();
        st.last_ext_heartbeat = now_unix();
        if let Some(t) = trigger {
            if st.session.is_some() && st.active_breach.is_none() {
                st.last_distraction_trigger = Some((t, detail));
            }
        }
    }

    pub fn resolve_breach(&self, reason: String, pledge: String) -> ActionResult {
        let settings = self.db.load_settings();
        let (breach_id, require_pledge, expected_pledge, away_seconds) = {
            let st = self.state.lock();
            match &st.active_breach {
                Some(b) => (b.id, b.require_pledge, b.pledge_phrase.clone(), b.away_seconds),
                None => {
                    return ActionResult {
                        ok: false,
                        message: "No active breach.".into(),
                    }
                }
            }
        };

        let cleaned = match validate_reason(&reason, settings.min_reason_chars) {
            Ok(c) => c,
            Err(e) => return ActionResult { ok: false, message: e },
        };

        if require_pledge && pledge.trim().to_lowercase() != expected_pledge.to_lowercase() {
            return ActionResult {
                ok: false,
                message: format!("Type the pledge verbatim: \"{expected_pledge}\""),
            };
        }

        self.db.resolve_breach(breach_id, away_seconds, &cleaned);
        self.alarm.stop();
        let mut st = self.state.lock();
        st.active_breach = None;
        st.warning = None;
        st.distraction_elapsed = 0.0;
        st.last_distraction_trigger = None;
        st.camera_lost_elapsed = 0.0;
        st.last_tick = now_unix();
        ActionResult {
            ok: true,
            message: "Check-in saved to Wall of Shame. Back to work!".into(),
        }
    }

    pub fn redeem_reward(&self, reward_id: i64) -> ActionResult {
        let wallet = self.db.get_wallet();
        if wallet.debt_seconds > 1.0 {
            return ActionResult {
                ok: false,
                message: "Pay off your Study Debt with focused minutes before redeeming rewards.".into(),
            };
        }
        let rewards = self.db.list_rewards();
        let Some(reward) = rewards.into_iter().find(|r| r.id == reward_id) else {
            return ActionResult {
                ok: false,
                message: "Reward not found.".into(),
            };
        };
        if wallet.tokens + 1e-6 < reward.cost_tokens {
            return ActionResult {
                ok: false,
                message: format!("Need {:.1} tokens (you have {:.1}).", reward.cost_tokens, wallet.tokens),
            };
        }
        let now = now_unix();
        let ends = now + (reward.unlock_minutes as f64 * 60.0);
        self.db.add_tokens(-reward.cost_tokens, "redeem", &reward.title);
        self.db.increment_reward_redeemed(reward.id);
        self.db
            .set_active_unlock(Some(&reward.title), Some(now), Some(ends), "reward");
        ActionResult {
            ok: true,
            message: format!("Unlocked '{}' for {}m!", reward.title, reward.unlock_minutes),
        }
    }

    pub fn start_bio_break(&self, reason: String) -> ActionResult {
        let settings = self.db.load_settings();
        let cleaned = match validate_reason(&reason, 8) {
            Ok(c) => c,
            Err(e) => return ActionResult { ok: false, message: e },
        };
        let mut st = self.state.lock();
        if st.bio_breaks_used >= settings.free_bio_breaks_per_hour {
            return ActionResult {
                ok: false,
                message: "Free bio breaks for this hour are already used.".into(),
            };
        }
        st.bio_breaks_used += 1;
        st.warning = None;
        let now = now_unix();
        let ends = now + settings.bio_break_seconds as f64;
        self.db.set_active_unlock(
            Some(&format!("Bio Break — {cleaned}")),
            Some(now),
            Some(ends),
            "bio",
        );
        ActionResult {
            ok: true,
            message: "Bio break started. Entertainment sites stay locked.".into(),
        }
    }

    pub fn end_break(&self) -> ActionResult {
        self.db.set_active_unlock(None, None, None, "none");
        let mut st = self.state.lock();
        st.last_tick = now_unix();
        ActionResult {
            ok: true,
            message: "Welcome back! Locking in.".into(),
        }
    }

    pub fn save_settings(&self, settings: Settings) -> ActionResult {
        match self.db.save_settings(&settings) {
            Ok(()) => ActionResult {
                ok: true,
                message: "Guardrails saved.".into(),
            },
            Err(e) => ActionResult { ok: false, message: e },
        }
    }

    pub fn tick(&self) {
        let settings = self.db.load_settings();
        let now = now_unix();
        let active_unlock = self.db.get_active_unlock();
        if active_unlock.mode != "none" {
            if let Some(ends) = active_unlock.ends_at {
                if ends <= now {
                    self.db.set_active_unlock(None, None, None, "none");
                }
            }
        }
        let is_break = self.db.get_active_unlock().mode != "none";

        let win_info = if settings.enable_window_tracker {
            get_active_window_info()
        } else {
            ActiveWindowInfo {
                title: String::new(),
                process: String::new(),
            }
        };

        let mut trigger_to_fire: Option<(String, String, u32, f64)> = None;

        {
            let mut st = self.state.lock();
            let dt = (now - st.last_tick).clamp(0.0, 2.0);
            st.last_tick = now;
            st.active_window = win_info.clone();

            if let Some(breach) = &mut st.active_breach {
                breach.away_seconds += dt;
                return;
            }

            if st.session.is_none() {
                st.warning = None;
                return;
            }

            if is_break {
                st.warning = None;
                return;
            }

            // Determine current distraction signal
            let mut candidate: Option<(String, String, f64)> = None;

            if settings.enable_window_tracker {
                if let Some(app) = check_blocked_app(&win_info, &settings.blocked_apps) {
                    candidate = Some((
                        "DISTRACTING_APP".into(),
                        format!("Opened {app}"),
                        settings.distraction_tab_breach_seconds as f64,
                    ));
                }
            }

            if candidate.is_none() {
                if let Some((t, d)) = st.last_distraction_trigger.take() {
                    candidate = Some((t, d, settings.distraction_tab_breach_seconds as f64));
                }
            }

            if candidate.is_none() && settings.enable_camera_ai {
                if !st.vision.camera_active {
                    st.camera_lost_elapsed += dt;
                    if st.camera_lost_elapsed >= 2.0 {
                        candidate = Some((
                            "CAMERA_LOST".into(),
                            "Webcam feed paused or disconnected".into(),
                            settings.camera_lost_breach_seconds as f64,
                        ));
                    }
                } else if st.vision.camera_blocked {
                    candidate = Some((
                        "CAMERA_BLOCKED".into(),
                        "Camera lens covered or frozen frame".into(),
                        settings.camera_lost_breach_seconds as f64,
                    ));
                } else if settings.enable_phone_detection && st.vision.phone {
                    candidate = Some((
                        "PHONE_DETECTED".into(),
                        "Phone spotted in frame".into(),
                        settings.phone_breach_seconds as f64,
                    ));
                } else if !st.vision.person {
                    candidate = Some((
                        "LEFT_DESK".into(),
                        "No person detected at desk".into(),
                        settings.breach_delay_seconds as f64,
                    ));
                } else if settings.enable_gaze_detection && st.vision.looking_away {
                    candidate = Some((
                        "LOOKING_AWAY".into(),
                        "Head turned away from screen".into(),
                        settings.look_away_breach_seconds as f64,
                    ));
                }
            }

            if let Some((trig, detail, thr)) = candidate {
                st.distraction_elapsed += dt;
                if st.distraction_elapsed >= thr {
                    let debt_min = Self::debt_minutes_for(&trig, &settings);
                    let pen = settings.token_penalty_breach;
                    trigger_to_fire = Some((trig, detail, debt_min, pen));
                } else {
                    st.warning = Some(WarningState {
                        label: trigger_label(&trig).into(),
                        trigger_type: trig,
                        detail,
                        elapsed: st.distraction_elapsed,
                        threshold: thr,
                    });
                }
            } else {
                st.distraction_elapsed = (st.distraction_elapsed - dt * 1.5).max(0.0);
                st.warning = None;
                st.combo_seconds += dt;

                let mut granted_tokens = 0.0;
                let wallet = self.db.get_wallet();
                if wallet.debt_seconds > 0.0 {
                    self.db.add_debt_seconds(-dt);
                } else {
                    let mult = Self::combo_multiplier(st.combo_seconds, settings.allow_combo_bonus);
                    let rate = (1.0 / (settings.minutes_per_token.max(1.0) * 60.0)) * mult;
                    st.token_accumulator += dt * rate;
                    if st.token_accumulator >= 0.1 {
                        let grant = (st.token_accumulator * 10.0).floor() / 10.0;
                        st.token_accumulator -= grant;
                        granted_tokens = grant;
                        self.db.add_tokens(grant, "focus", "Focused study time");
                        self.db.add_daily_focus(0.0, grant);
                    }
                }

                st.db_sync_elapsed += dt;
                let sync_dt = if st.db_sync_elapsed >= 5.0 {
                    let v = st.db_sync_elapsed;
                    st.db_sync_elapsed = 0.0;
                    Some(v)
                } else {
                    None
                };

                if let Some(session) = st.session.as_mut() {
                    session.focused_seconds += dt;
                    session.tokens_earned += granted_tokens;

                    // 2-hour jackpot milestone bonus
                    if !session.milestone_claimed
                        && session.focused_seconds >= (settings.milestone_minutes as f64 * 60.0)
                    {
                        session.milestone_claimed = true;
                        session.tokens_earned += settings.milestone_bonus_tokens;
                        self.db.add_tokens(
                            settings.milestone_bonus_tokens,
                            "jackpot",
                            "Deep study milestone jackpot!",
                        );
                        self.alarm.speak(
                            "Incredible! You hit your deep study jackpot bonus.",
                            settings.tts_enabled,
                        );
                    }

                    if let Some(elapsed_sync) = sync_dt {
                        self.db.add_daily_focus(elapsed_sync, 0.0);
                        self.db.update_session(
                            session.id,
                            session.focused_seconds,
                            session.breach_count,
                            session.tokens_earned,
                            session.milestone_claimed,
                        );
                    }
                }
            }
        }

        if let Some((trig, detail, debt_min, pen)) = trigger_to_fire {
            let sid = self.state.lock().session.as_ref().map(|s| s.id);
            let bid = self
                .db
                .create_breach(sid, &trig, &detail, debt_min, pen)
                .unwrap_or(0);
            self.db.add_debt_seconds(debt_min as f64 * 60.0);
            self.db.add_tokens(-pen, "penalty", trigger_label(&trig));

            let mut st = self.state.lock();
            let breach_num = if let Some(s) = st.session.as_mut() {
                s.breach_count += 1;
                s.breach_count
            } else {
                1
            };
            let require_pledge = settings.strictness == "punishing" && breach_num >= 2;
            let pledge_phrase =
                PLEDGE_PHRASES[(breach_num as usize) % PLEDGE_PHRASES.len()].to_string();

            st.combo_seconds = 0.0;
            st.warning = None;
            st.distraction_elapsed = 0.0;
            st.active_breach = Some(ActiveBreach {
                id: bid,
                trigger_type: trig.clone(),
                label: trigger_label(&trig).into(),
                detail,
                started_at: now,
                away_seconds: 0.0,
                debt_minutes: debt_min,
                token_penalty: pen,
                require_pledge,
                pledge_phrase,
            });
            drop(st);

            self.alarm.start(settings.alarm_enabled);
            self.alarm.speak(
                &format!("Focus breach detected: {}. Return and explain yourself.", trigger_label(&trig)),
                settings.tts_enabled,
            );
        }
    }
}
