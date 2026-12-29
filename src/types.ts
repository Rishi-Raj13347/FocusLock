export interface StudyLink {
  id: string;
  name: string;
  url: string;
  color: string;
  icon: string;
}

export interface Settings {
  session_goal_minutes: number;
  minutes_per_token: number;
  milestone_minutes: number;
  milestone_bonus_tokens: number;
  allow_combo_bonus: boolean;
  free_bio_breaks_per_hour: number;
  bio_break_seconds: number;
  warning_delay_seconds: number;
  breach_delay_seconds: number;
  look_away_breach_seconds: number;
  phone_breach_seconds: number;
  distraction_tab_breach_seconds: number;
  camera_lost_breach_seconds: number;
  enable_camera_ai: boolean;
  enable_phone_detection: boolean;
  enable_gaze_detection: boolean;
  enable_window_tracker: boolean;
  enable_content_filter: boolean;
  person_confidence: number;
  phone_confidence: number;
  gaze_yaw_threshold: number;
  gaze_pitch_up_threshold: number;
  gaze_pitch_down_threshold: number;
  notebook_mode: boolean;
  gaze_baseline_yaw: number;
  gaze_baseline_pitch: number;
  strictness: "chill" | "balanced" | "punishing" | string;
  debt_left_desk_min: number;
  debt_phone_min: number;
  debt_look_away_min: number;
  debt_distraction_min: number;
  debt_camera_blocked_min: number;
  token_penalty_breach: number;
  min_reason_chars: number;
  require_camera_return: boolean;
  pause_media_on_breach: boolean;
  alarm_enabled: boolean;
  tts_enabled: boolean;
  focus_tube_hide_feed: boolean;
  focus_tube_hide_sidebar: boolean;
  block_youtube_shorts: boolean;
  blocked_domains: string[];
  blocked_apps: string[];
}

export interface Wallet {
  tokens: number;
  lifetime_earned: number;
  lifetime_spent: number;
  debt_seconds: number;
  streak_days: number;
  best_streak_days: number;
  last_study_date: string | null;
}

export interface RewardItem {
  id: number;
  title: string;
  description: string;
  cost_tokens: number;
  unlock_minutes: number;
  category: string;
  icon: string;
  times_redeemed: number;
}

export interface BreachRecord {
  id: number;
  session_id: number | null;
  trigger_type: string;
  detail: string;
  started_at: number;
  resolved_at: number | null;
  away_seconds: number;
  debt_minutes: number;
  token_penalty: number;
  reason: string | null;
  date_key: string;
}

export interface ActiveUnlock {
  reward_title: string | null;
  started_at: number | null;
  ends_at: number | null;
  mode: "none" | "reward" | "bio" | string;
}

export interface ActiveBreach {
  id: number;
  trigger_type: string;
  label: string;
  detail: string;
  started_at: number;
  away_seconds: number;
  debt_minutes: number;
  token_penalty: number;
  require_pledge: boolean;
  pledge_phrase: string;
}

export interface WarningState {
  trigger_type: string;
  label: string;
  detail: string;
  elapsed: number;
  threshold: number;
}

export interface SessionInfo {
  id: number;
  subject: string;
  goal_seconds: number;
  started_at: number;
  focused_seconds: number;
  breach_count: number;
  tokens_earned: number;
  milestone_claimed: boolean;
}

export interface ActiveWindowInfo {
  title: string;
  process: string;
}

export interface VisionTelemetry {
  camera_active: boolean;
  person: boolean;
  phone: boolean;
  looking_away: boolean;
  camera_blocked: boolean;
  has_face: boolean;
  yaw: number;
  pitch: number;
  fps: number;
  latency_ms: number;
  model_status: string;
  status_text: string;
}

export interface AppSnapshot {
  phase: "idle" | "focusing" | "warning" | "breach" | "break" | string;
  session: SessionInfo | null;
  wallet: Wallet;
  combo_multiplier: number;
  combo_seconds: number;
  active_unlock: ActiveUnlock;
  warning: WarningState | null;
  active_breach: ActiveBreach | null;
  active_window: ActiveWindowInfo;
  vision: VisionTelemetry;
  extension_connected: boolean;
  settings: Settings;
  rewards: RewardItem[];
  breaches: BreachRecord[];
  study_links: StudyLink[];
  quit_phrase: string;
  today_focused_seconds: number;
  bio_breaks_used: number;
}

export interface ActionResult {
  ok: boolean;
  message: string;
}

export interface DetectionBox {
  label: string;
  score: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type TabId = "hub" | "camera" | "rewards" | "shame" | "settings";
