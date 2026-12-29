use std::path::PathBuf;

use crate::models::{RewardItem, Settings, StudyLink};

pub const HTTP_PORT: u16 = 8765;
pub const WS_PORT: u16 = 8766;

pub const QUIT_CONFIRM_PHRASE: &str = "I am choosing to stop my study session";

pub const PLEDGE_PHRASES: &[&str] = &[
    "I am returning to focus and finishing my study block",
    "Distractions can wait until I earn my break tokens",
    "I choose my future goals over cheap dopamine right now",
    "Back to the desk and locking in with full attention",
];

pub fn data_dir() -> PathBuf {
    // Reuse existing repo ./data/focuslock.db when running from workspace, otherwise OS app data
    let cwd_data = PathBuf::from("data");
    if cwd_data.join("focuslock.db").exists() {
        return cwd_data;
    }
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        return PathBuf::from(local_app_data).join("FocusLock");
    }
    cwd_data
}

pub fn db_path() -> PathBuf {
    data_dir().join("focuslock.db")
}

pub fn trigger_label(trigger: &str) -> &'static str {
    match trigger {
        "LEFT_DESK" => "Left Desk",
        "PHONE_DETECTED" => "Phone Detected",
        "LOOKING_AWAY" => "Looking Away",
        "CAMERA_BLOCKED" => "Camera Blocked / Covered",
        "CAMERA_LOST" => "Camera Feed Lost",
        "DISTRACTING_SITE" => "Distracting Website",
        "YOUTUBE_SHORTS" => "YouTube Shorts",
        "DISTRACTING_APP" => "Distracting App",
        "MANUAL_LOCK" => "Manual Lock Check",
        _ => "Focus Breach",
    }
}

pub fn default_study_links() -> Vec<StudyLink> {
    vec![
        StudyLink {
            id: "google".into(),
            name: "Google".into(),
            url: "https://www.google.com".into(),
            color: "#4285F4".into(),
            icon: "G".into(),
        },
        StudyLink {
            id: "youtube".into(),
            name: "YouTube".into(),
            url: "https://www.youtube.com".into(),
            color: "#FF3B30".into(),
            icon: "YT".into(),
        },
        StudyLink {
            id: "ytmusic".into(),
            name: "YouTube Music".into(),
            url: "https://music.youtube.com".into(),
            color: "#FF0055".into(),
            icon: "♫".into(),
        },
        StudyLink {
            id: "gemini".into(),
            name: "Gemini".into(),
            url: "https://gemini.google.com".into(),
            color: "#8B5CF6".into(),
            icon: "✦".into(),
        },
    ]
}

pub fn default_settings() -> Settings {
    Settings {
        session_goal_minutes: 120,
        minutes_per_token: 5.0,
        milestone_minutes: 120,
        milestone_bonus_tokens: 30.0,
        allow_combo_bonus: true,
        free_bio_breaks_per_hour: 1,
        bio_break_seconds: 180,
        warning_delay_seconds: 4,
        breach_delay_seconds: 10,
        look_away_breach_seconds: 12,
        phone_breach_seconds: 3,
        distraction_tab_breach_seconds: 6,
        camera_lost_breach_seconds: 8,
        enable_camera_ai: true,
        enable_phone_detection: true,
        enable_gaze_detection: true,
        enable_window_tracker: true,
        enable_content_filter: true,
        person_confidence: 0.45,
        phone_confidence: 0.42,
        gaze_yaw_threshold: 0.30,
        gaze_pitch_up_threshold: -0.28,
        gaze_pitch_down_threshold: 0.42,
        notebook_mode: true,
        gaze_baseline_yaw: 0.0,
        gaze_baseline_pitch: 0.0,
        strictness: "punishing".into(),
        debt_left_desk_min: 3,
        debt_phone_min: 5,
        debt_look_away_min: 2,
        debt_distraction_min: 2,
        debt_camera_blocked_min: 5,
        token_penalty_breach: 2.0,
        min_reason_chars: 20,
        require_camera_return: true,
        pause_media_on_breach: true,
        alarm_enabled: true,
        tts_enabled: true,
        focus_tube_hide_feed: true,
        focus_tube_hide_sidebar: true,
        block_youtube_shorts: true,
        blocked_domains: vec![
            "instagram.com",
            "tiktok.com",
            "reddit.com",
            "x.com",
            "twitter.com",
            "facebook.com",
            "twitch.tv",
            "netflix.com",
            "primevideo.com",
            "disneyplus.com",
            "hotstar.com",
            "9gag.com",
            "pinterest.com",
            "snapchat.com",
            "discord.com",
            "store.steampowered.com",
        ]
        .into_iter()
        .map(String::from)
        .collect(),
        blocked_apps: vec![
            "steam.exe",
            "epicgameslauncher.exe",
            "valorant.exe",
            "valorant-win64-shipping.exe",
            "riotclientservices.exe",
            "discord.exe",
            "spotify.exe",
            "minecraft.exe",
            "robloxplayerbeta.exe",
            "cs2.exe",
            "fortniteclient-win64-shipping.exe",
            "telegram.exe",
            "whatsapp.exe",
        ]
        .into_iter()
        .map(String::from)
        .collect(),
    }
}

pub fn default_rewards() -> Vec<RewardItem> {
    vec![
        RewardItem {
            id: 1,
            title: "Quick Snack / Scroll".into(),
            description: "5-minute guilt-free break. Temporarily unlocks blocked sites.".into(),
            cost_tokens: 5.0,
            unlock_minutes: 5,
            category: "break".into(),
            icon: "☕".into(),
            times_redeemed: 0,
        },
        RewardItem {
            id: 2,
            title: "Non-Study YouTube / Social".into(),
            description: "15 minutes of unlocked YouTube Shorts, Reddit, Instagram, or X.".into(),
            cost_tokens: 15.0,
            unlock_minutes: 15,
            category: "entertainment".into(),
            icon: "📺".into(),
            times_redeemed: 0,
        },
        RewardItem {
            id: 3,
            title: "Gaming / Anime Break".into(),
            description: "30 minutes of unlocked games, streaming, or anything fun.".into(),
            cost_tokens: 30.0,
            unlock_minutes: 30,
            category: "gaming".into(),
            icon: "🎮".into(),
            times_redeemed: 0,
        },
        RewardItem {
            id: 4,
            title: "2-Hour Reward: Full Hour Pass".into(),
            description: "60 minutes of total freedom after crushing a deep study block.".into(),
            cost_tokens: 55.0,
            unlock_minutes: 60,
            category: "jackpot".into(),
            icon: "🏆".into(),
            times_redeemed: 0,
        },
    ]
}
