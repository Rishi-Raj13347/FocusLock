"""Configuration paths and default rules for FocusLock."""

from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
UI_DIR = BASE_DIR / "ui"
EXTENSION_DIR = BASE_DIR / "extension"
DB_PATH = DATA_DIR / "focuslock.db"

HTTP_HOST = "127.0.0.1"
HTTP_PORT = 8765
WS_HOST = "127.0.0.1"
WS_PORT = 8766

STUDY_LINKS = [
    {"id": "google", "name": "Google", "url": "https://www.google.com", "color": "#4285F4", "icon": "G"},
    {"id": "youtube", "name": "YouTube", "url": "https://www.youtube.com", "color": "#FF3B30", "icon": "YT"},
    {"id": "ytmusic", "name": "YouTube Music", "url": "https://music.youtube.com", "color": "#FF0055", "icon": "♫"},
    {"id": "gemini", "name": "Gemini", "url": "https://gemini.google.com", "color": "#8B5CF6", "icon": "✦"},
]

DEFAULT_BLOCKED_DOMAINS = [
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

DEFAULT_BLOCKED_APPS = [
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

DEFAULT_SETTINGS = {
    # Study & Token Economy
    "session_goal_minutes": 120,
    "minutes_per_token": 5,
    "milestone_minutes": 120,
    "milestone_bonus_tokens": 30,
    "allow_combo_bonus": True,
    "free_bio_breaks_per_hour": 1,
    "bio_break_seconds": 180,
    # Detection & Timing (seconds)
    "warning_delay_seconds": 4,
    "breach_delay_seconds": 10,
    "look_away_breach_seconds": 12,
    "phone_breach_seconds": 3,
    "distraction_tab_breach_seconds": 6,
    "camera_lost_breach_seconds": 8,
    # Vision Sensitivity
    "enable_camera_ai": True,
    "enable_phone_detection": True,
    "enable_gaze_detection": True,
    "enable_window_tracker": True,
    "enable_content_filter": True,
    "person_confidence": 0.45,
    "phone_confidence": 0.42,
    "gaze_yaw_threshold": 0.34,
    "gaze_pitch_up_threshold": -0.35,
    "gaze_pitch_down_threshold": 0.55,
    "notebook_mode": True,
    "gaze_baseline_yaw": 0.0,
    "gaze_baseline_pitch": 0.0,
    # Penalties & Friction
    "strictness": "punishing",  # chill | balanced | punishing
    "debt_left_desk_min": 3,
    "debt_phone_min": 5,
    "debt_look_away_min": 2,
    "debt_distraction_min": 2,
    "debt_camera_blocked_min": 5,
    "hp_penalty_breach": 18,
    "token_penalty_breach": 2,
    "min_reason_chars": 20,
    "breach_cooldown_seconds": 5,
    "require_camera_return": True,
    "pause_media_on_breach": True,
    "alarm_enabled": True,
    "tts_enabled": True,
    "alarm_volume": 0.85,
    # Browser Extension Rules
    "focus_tube_hide_feed": True,
    "focus_tube_hide_sidebar": True,
    "block_youtube_shorts": True,
    "blocked_domains": DEFAULT_BLOCKED_DOMAINS,
    "blocked_apps": DEFAULT_BLOCKED_APPS,
}

DEFAULT_REWARDS = [
    {
        "title": "Quick Snack / Scroll",
        "description": "5-minute guilt-free break. Unlocks blocked sites.",
        "cost_tokens": 5,
        "unlock_minutes": 5,
        "category": "break",
        "icon": "☕",
    },
    {
        "title": "Non-Study YouTube / Social",
        "description": "15 minutes of unlocked YouTube Shorts, Reddit, Instagram, or X.",
        "cost_tokens": 15,
        "unlock_minutes": 15,
        "category": "entertainment",
        "icon": "📺",
    },
    {
        "title": "Gaming / Anime Break",
        "description": "30 minutes of unlocked games, streaming, or anything fun.",
        "cost_tokens": 30,
        "unlock_minutes": 30,
        "category": "gaming",
        "icon": "🎮",
    },
    {
        "title": "2-Hour Reward: Full Hour Pass",
        "description": "60 minutes of total freedom after crushing a deep study block.",
        "cost_tokens": 55,
        "unlock_minutes": 60,
        "category": "jackpot",
        "icon": "🏆",
    },
]

PLEDGE_PHRASES = [
    "I am returning to focus and finishing my study block",
    "Distractions can wait until I earn my break tokens",
    "I choose my future goals over cheap dopamine right now",
    "Back to the desk and locking in with full attention",
]

QUIT_CONFIRM_PHRASE = "I am choosing to stop my study session"

TRIGGER_LABELS = {
    "LEFT_DESK": "Left Desk",
    "PHONE_DETECTED": "Phone Detected",
    "LOOKING_AWAY": "Looking Away",
    "CAMERA_BLOCKED": "Camera Blocked / Covered",
    "CAMERA_LOST": "Camera Feed Lost",
    "DISTRACTING_SITE": "Distracting Website",
    "YOUTUBE_SHORTS": "YouTube Shorts",
    "DISTRACTING_APP": "Distracting App",
    "MANUAL_LOCK": "Manual Lock Check",
}
