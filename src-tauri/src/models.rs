use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StudyLink {
    pub id: String,
    pub name: String,
    pub url: String,
    pub color: String,
    pub icon: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    pub session_goal_minutes: u32,
    pub minutes_per_token: f64,
    pub milestone_minutes: u32,
    pub milestone_bonus_tokens: f64,
    pub allow_combo_bonus: bool,
    pub free_bio_breaks_per_hour: u32,
    pub bio_break_seconds: u32,
    pub warning_delay_seconds: u32,
    pub breach_delay_seconds: u32,
    pub look_away_breach_seconds: u32,
    pub phone_breach_seconds: u32,
    pub distraction_tab_breach_seconds: u32,
    pub camera_lost_breach_seconds: u32,
    pub enable_camera_ai: bool,
    pub enable_phone_detection: bool,
    pub enable_gaze_detection: bool,
    pub enable_window_tracker: bool,
    pub enable_content_filter: bool,
    pub person_confidence: f64,
    pub phone_confidence: f64,
    pub gaze_yaw_threshold: f64,
    pub gaze_pitch_up_threshold: f64,
    pub gaze_pitch_down_threshold: f64,
    pub notebook_mode: bool,
    pub gaze_baseline_yaw: f64,
    pub gaze_baseline_pitch: f64,
    pub strictness: String,
    pub debt_left_desk_min: u32,
    pub debt_phone_min: u32,
    pub debt_look_away_min: u32,
    pub debt_distraction_min: u32,
    pub debt_camera_blocked_min: u32,
    pub token_penalty_breach: f64,
    pub min_reason_chars: usize,
    pub require_camera_return: bool,
    pub pause_media_on_breach: bool,
    pub alarm_enabled: bool,
    pub tts_enabled: bool,
    pub focus_tube_hide_feed: bool,
    pub focus_tube_hide_sidebar: bool,
    pub block_youtube_shorts: bool,
    pub blocked_domains: Vec<String>,
    pub blocked_apps: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Wallet {
    pub tokens: f64,
    pub lifetime_earned: f64,
    pub lifetime_spent: f64,
    pub debt_seconds: f64,
    pub streak_days: u32,
    pub best_streak_days: u32,
    pub last_study_date: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RewardItem {
    pub id: i64,
    pub title: String,
    pub description: String,
    pub cost_tokens: f64,
    pub unlock_minutes: u32,
    pub category: String,
    pub icon: String,
    pub times_redeemed: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BreachRecord {
    pub id: i64,
    pub session_id: Option<i64>,
    pub trigger_type: String,
    pub detail: String,
    pub started_at: f64,
    pub resolved_at: Option<f64>,
    pub away_seconds: f64,
    pub debt_minutes: u32,
    pub token_penalty: f64,
    pub reason: Option<String>,
    pub date_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveUnlock {
    pub reward_title: Option<String>,
    pub started_at: Option<f64>,
    pub ends_at: Option<f64>,
    pub mode: String, // "none" | "reward" | "bio"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveBreach {
    pub id: i64,
    pub trigger_type: String,
    pub label: String,
    pub detail: String,
    pub started_at: f64,
    pub away_seconds: f64,
    pub debt_minutes: u32,
    pub token_penalty: f64,
    pub require_pledge: bool,
    pub pledge_phrase: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WarningState {
    pub trigger_type: String,
    pub label: String,
    pub detail: String,
    pub elapsed: f64,
    pub threshold: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionInfo {
    pub id: i64,
    pub subject: String,
    pub goal_seconds: u32,
    pub started_at: f64,
    pub focused_seconds: f64,
    pub breach_count: u32,
    pub tokens_earned: f64,
    pub milestone_claimed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActiveWindowInfo {
    pub title: String,
    pub process: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VisionTelemetry {
    pub camera_active: bool,
    pub person: bool,
    pub phone: bool,
    pub looking_away: bool,
    pub camera_blocked: bool,
    pub has_face: bool,
    pub yaw: f64,
    pub pitch: f64,
    pub fps: f64,
    pub latency_ms: f64,
    pub model_status: String,
    pub status_text: String,
}

impl Default for VisionTelemetry {
    fn default() -> Self {
        Self {
            camera_active: false,
            person: true,
            phone: false,
            looking_away: false,
            camera_blocked: false,
            has_face: false,
            yaw: 0.0,
            pitch: 0.0,
            fps: 0.0,
            latency_ms: 0.0,
            model_status: "idle".into(),
            status_text: "Camera idle".into(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSnapshot {
    pub phase: String, // "idle" | "focusing" | "warning" | "breach" | "break"
    pub session: Option<SessionInfo>,
    pub wallet: Wallet,
    pub combo_multiplier: f64,
    pub combo_seconds: f64,
    pub active_unlock: ActiveUnlock,
    pub warning: Option<WarningState>,
    pub active_breach: Option<ActiveBreach>,
    pub active_window: ActiveWindowInfo,
    pub vision: VisionTelemetry,
    pub extension_connected: bool,
    pub settings: Settings,
    pub rewards: Vec<RewardItem>,
    pub breaches: Vec<BreachRecord>,
    pub study_links: Vec<StudyLink>,
    pub quit_phrase: String,
    pub today_focused_seconds: f64,
    pub bio_breaks_used: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ActionResult {
    pub ok: bool,
    pub message: String,
}
