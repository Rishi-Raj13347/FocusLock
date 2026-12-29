import type { ActionResult, AppSnapshot, Settings, VisionTelemetry } from "../types";

export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const defaultVision: VisionTelemetry = {
  camera_active: false,
  person: true,
  phone: false,
  looking_away: false,
  camera_blocked: false,
  has_face: false,
  yaw: 0,
  pitch: 0,
  fps: 0,
  latency_ms: 0,
  model_status: "idle",
  status_text: "Camera idle",
};

function createDemoSnapshot(): AppSnapshot {
  return {
    phase: "idle",
    session: null,
    wallet: {
      tokens: 18.5,
      lifetime_earned: 64.0,
      lifetime_spent: 45.5,
      debt_seconds: 0,
      streak_days: 5,
      best_streak_days: 12,
      last_study_date: new Date().toISOString().slice(0, 10),
    },
    combo_multiplier: 1.0,
    combo_seconds: 0,
    active_unlock: {
      reward_title: null,
      started_at: null,
      ends_at: null,
      mode: "none",
    },
    warning: null,
    active_breach: null,
    active_window: {
      title: "FocusLock — Native Study Guard (Browser Preview)",
      process: "focuslock.exe",
    },
    vision: { ...defaultVision },
    extension_connected: false,
    settings: {
      session_goal_minutes: 120,
      minutes_per_token: 5,
      milestone_minutes: 120,
      milestone_bonus_tokens: 30,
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
      gaze_yaw_threshold: 0.3,
      gaze_pitch_up_threshold: -0.28,
      gaze_pitch_down_threshold: 0.42,
      notebook_mode: true,
      gaze_baseline_yaw: 0,
      gaze_baseline_pitch: 0,
      strictness: "punishing",
      debt_left_desk_min: 3,
      debt_phone_min: 5,
      debt_look_away_min: 2,
      debt_distraction_min: 2,
      debt_camera_blocked_min: 5,
      token_penalty_breach: 2,
      min_reason_chars: 20,
      require_camera_return: true,
      pause_media_on_breach: true,
      alarm_enabled: true,
      tts_enabled: true,
      focus_tube_hide_feed: true,
      focus_tube_hide_sidebar: true,
      block_youtube_shorts: true,
      blocked_domains: [
        "instagram.com",
        "tiktok.com",
        "reddit.com",
        "x.com",
        "twitch.tv",
        "netflix.com",
        "discord.com",
      ],
      blocked_apps: [
        "steam.exe",
        "valorant.exe",
        "discord.exe",
        "minecraft.exe",
        "robloxplayerbeta.exe",
        "telegram.exe",
      ],
    },
    rewards: [
      {
        id: 1,
        title: "Quick Snack / Scroll",
        description: "5-minute guilt-free break. Temporarily unlocks blocked sites.",
        cost_tokens: 5,
        unlock_minutes: 5,
        category: "break",
        icon: "☕",
        times_redeemed: 3,
      },
      {
        id: 2,
        title: "Non-Study YouTube / Social",
        description: "15 minutes of unlocked YouTube Shorts, Reddit, Instagram, or X.",
        cost_tokens: 15,
        unlock_minutes: 15,
        category: "entertainment",
        icon: "📺",
        times_redeemed: 1,
      },
      {
        id: 3,
        title: "Gaming / Anime Break",
        description: "30 minutes of unlocked games, streaming, or anything fun.",
        cost_tokens: 30,
        unlock_minutes: 30,
        category: "gaming",
        icon: "🎮",
        times_redeemed: 0,
      },
      {
        id: 4,
        title: "2-Hour Reward: Full Hour Pass",
        description: "60 minutes of total freedom after crushing a deep study block.",
        cost_tokens: 55,
        unlock_minutes: 60,
        category: "jackpot",
        icon: "🏆",
        times_redeemed: 0,
      },
    ],
    breaches: [
      {
        id: 101,
        session_id: 7,
        trigger_type: "PHONE_DETECTED",
        detail: "Phone spotted in frame for 4.2s",
        started_at: Date.now() / 1000 - 3600 * 5,
        resolved_at: Date.now() / 1000 - 3600 * 5 + 38,
        away_seconds: 38,
        debt_minutes: 5,
        token_penalty: 2,
        reason: "Picked up my phone to check a message instead of leaving it face down across the room.",
        date_key: new Date().toISOString().slice(0, 10),
      },
      {
        id: 100,
        session_id: 6,
        trigger_type: "YOUTUBE_SHORTS",
        detail: "Drifted onto youtube.com/shorts during revision",
        started_at: Date.now() / 1000 - 86400,
        resolved_at: Date.now() / 1000 - 86400 + 25,
        away_seconds: 25,
        debt_minutes: 2,
        token_penalty: 2,
        reason: "Clicked a recommended short after finishing the calculus lecture video.",
        date_key: new Date(Date.now() - 86400000).toISOString().slice(0, 10),
      },
    ],
    study_links: [
      { id: "google", name: "Google", url: "https://www.google.com", color: "#4285F4", icon: "G" },
      { id: "youtube", name: "YouTube", url: "https://www.youtube.com", color: "#FF3B30", icon: "YT" },
      { id: "ytmusic", name: "YouTube Music", url: "https://music.youtube.com", color: "#FF0055", icon: "♫" },
      { id: "gemini", name: "Gemini", url: "https://gemini.google.com", color: "#8B5CF6", icon: "✦" },
    ],
    quit_phrase: "I am choosing to stop my study session",
    today_focused_seconds: 2640,
    bio_breaks_used: 0,
  };
}

let demoState: AppSnapshot = createDemoSnapshot();
let demoTimer: number | null = null;
const demoListeners = new Set<(snap: AppSnapshot) => void>();

function emitDemo() {
  const copy = structuredClone(demoState);
  demoListeners.forEach((cb) => cb(copy));
}

function ensureDemoTick() {
  if (demoTimer !== null) return;
  demoTimer = window.setInterval(() => {
    if (demoState.phase === "focusing" && demoState.session) {
      demoState.session.focused_seconds += 1;
      demoState.combo_seconds += 1;
      demoState.today_focused_seconds += 1;
      const mins = demoState.combo_seconds / 60;
      demoState.combo_multiplier = mins >= 60 ? 2 : mins >= 30 ? 1.5 : mins >= 15 ? 1.25 : 1;
      if (demoState.wallet.debt_seconds > 0) {
        demoState.wallet.debt_seconds = Math.max(0, demoState.wallet.debt_seconds - 1);
      } else if (demoState.session.focused_seconds % 30 === 0) {
        const gain = Number((0.1 * demoState.combo_multiplier).toFixed(2));
        demoState.wallet.tokens = Number((demoState.wallet.tokens + gain).toFixed(1));
        demoState.session.tokens_earned = Number((demoState.session.tokens_earned + gain).toFixed(1));
      }
      emitDemo();
    } else if (demoState.phase === "break" && demoState.active_unlock.ends_at) {
      if (demoState.active_unlock.ends_at <= Date.now() / 1000) {
        demoState.active_unlock = { mode: "none", reward_title: null, started_at: null, ends_at: null };
        demoState.phase = demoState.session ? "focusing" : "idle";
      }
      emitDemo();
    }
  }, 1000);
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function subscribeSnapshots(cb: (snap: AppSnapshot) => void): Promise<() => void> {
  if (isTauri) {
    const { listen } = await import("@tauri-apps/api/event");
    const unlisten = await listen<AppSnapshot>("focuslock://snapshot", (ev) => cb(ev.payload));
    const initial = await getSnapshot();
    cb(initial);
    return unlisten;
  }
  ensureDemoTick();
  demoListeners.add(cb);
  cb(structuredClone(demoState));
  return () => demoListeners.delete(cb);
}

export async function getSnapshot(): Promise<AppSnapshot> {
  if (isTauri) return tauriInvoke<AppSnapshot>("get_snapshot");
  return structuredClone(demoState);
}

export async function startSession(subject: string, goalMinutes: number): Promise<ActionResult> {
  if (isTauri) return tauriInvoke<ActionResult>("start_session", { subject, goalMinutes });
  demoState.session = {
    id: Date.now(),
    subject: subject.trim() || "Deep Study",
    goal_seconds: goalMinutes * 60,
    started_at: Date.now() / 1000,
    focused_seconds: 0,
    breach_count: 0,
    tokens_earned: 0,
    milestone_claimed: false,
  };
  demoState.phase = "focusing";
  demoState.combo_seconds = 0;
  demoState.combo_multiplier = 1;
  emitDemo();
  return { ok: true, message: "Locked in (preview mode)." };
}

export async function endSession(confirmPhrase: string, reason: string): Promise<ActionResult> {
  if (isTauri) return tauriInvoke<ActionResult>("end_session", { confirmPhrase, reason });
  if (confirmPhrase.trim().toLowerCase() !== demoState.quit_phrase.toLowerCase()) {
    return { ok: false, message: `Type verbatim: "${demoState.quit_phrase}"` };
  }
  if (reason.trim().length < 12) {
    return { ok: false, message: "Write a real reason (12+ chars)." };
  }
  demoState.session = null;
  demoState.phase = "idle";
  demoState.combo_seconds = 0;
  demoState.combo_multiplier = 1;
  emitDemo();
  return { ok: true, message: "Session ended." };
}

export async function updateVision(telemetry: VisionTelemetry): Promise<void> {
  if (isTauri) return tauriInvoke<void>("update_vision", { telemetry });
  demoState.vision = telemetry;
}

export async function resolveBreach(reason: string, pledge: string): Promise<ActionResult> {
  if (isTauri) return tauriInvoke<ActionResult>("resolve_breach", { reason, pledge });
  if (!demoState.active_breach) return { ok: false, message: "No active breach." };
  if (reason.trim().length < demoState.settings.min_reason_chars) {
    return { ok: false, message: `Write at least ${demoState.settings.min_reason_chars} characters.` };
  }
  if (
    demoState.active_breach.require_pledge &&
    pledge.trim().toLowerCase() !== demoState.active_breach.pledge_phrase.toLowerCase()
  ) {
    return { ok: false, message: "Type the pledge phrase verbatim." };
  }
  demoState.breaches.unshift({
    id: Date.now(),
    session_id: demoState.session?.id ?? null,
    trigger_type: demoState.active_breach.trigger_type,
    detail: demoState.active_breach.detail,
    started_at: demoState.active_breach.started_at,
    resolved_at: Date.now() / 1000,
    away_seconds: demoState.active_breach.away_seconds,
    debt_minutes: demoState.active_breach.debt_minutes,
    token_penalty: demoState.active_breach.token_penalty,
    reason: reason.trim(),
    date_key: new Date().toISOString().slice(0, 10),
  });
  demoState.active_breach = null;
  demoState.phase = demoState.session ? "focusing" : "idle";
  emitDemo();
  return { ok: true, message: "Check-in saved." };
}

export async function redeemReward(rewardId: number): Promise<ActionResult> {
  if (isTauri) return tauriInvoke<ActionResult>("redeem_reward", { rewardId });
  if (demoState.wallet.debt_seconds > 1) {
    return { ok: false, message: "Pay off Study Debt before redeeming rewards." };
  }
  const r = demoState.rewards.find((x) => x.id === rewardId);
  if (!r) return { ok: false, message: "Reward not found." };
  if (demoState.wallet.tokens < r.cost_tokens) {
    return { ok: false, message: `Need ${r.cost_tokens} tokens.` };
  }
  demoState.wallet.tokens = Number((demoState.wallet.tokens - r.cost_tokens).toFixed(1));
  demoState.wallet.lifetime_spent += r.cost_tokens;
  r.times_redeemed += 1;
  const now = Date.now() / 1000;
  demoState.active_unlock = {
    mode: "reward",
    reward_title: r.title,
    started_at: now,
    ends_at: now + r.unlock_minutes * 60,
  };
  demoState.phase = "break";
  emitDemo();
  return { ok: true, message: `Unlocked ${r.title} for ${r.unlock_minutes}m!` };
}

export async function startBioBreak(reason: string): Promise<ActionResult> {
  if (isTauri) return tauriInvoke<ActionResult>("start_bio_break", { reason });
  if (reason.trim().length < 8) return { ok: false, message: "Write a brief reason (8+ chars)." };
  if (demoState.bio_breaks_used >= demoState.settings.free_bio_breaks_per_hour) {
    return { ok: false, message: "Bio break limit reached." };
  }
  demoState.bio_breaks_used += 1;
  const now = Date.now() / 1000;
  demoState.active_unlock = {
    mode: "bio",
    reward_title: `Bio Break — ${reason.trim()}`,
    started_at: now,
    ends_at: now + demoState.settings.bio_break_seconds,
  };
  demoState.phase = "break";
  emitDemo();
  return { ok: true, message: "Bio break started." };
}

export async function endBreak(): Promise<ActionResult> {
  if (isTauri) return tauriInvoke<ActionResult>("end_break");
  demoState.active_unlock = { mode: "none", reward_title: null, started_at: null, ends_at: null };
  demoState.phase = demoState.session ? "focusing" : "idle";
  emitDemo();
  return { ok: true, message: "Back to work!" };
}

export async function saveSettings(settings: Settings): Promise<ActionResult> {
  if (isTauri) return tauriInvoke<ActionResult>("save_settings", { settings });
  demoState.settings = settings;
  emitDemo();
  return { ok: true, message: "Guardrails saved." };
}

export async function toggleHud(show: boolean): Promise<void> {
  if (isTauri) return tauriInvoke<void>("toggle_hud", { show });
}

export async function showMainWindow(): Promise<void> {
  if (isTauri) return tauriInvoke<void>("show_main_window");
}

export function triggerDemoBreach(): void {
  if (isTauri) return;
  demoState.active_breach = {
    id: Date.now(),
    trigger_type: "PHONE_DETECTED",
    label: "Phone Detected",
    detail: "Demo breach simulation (cell phone spotted)",
    started_at: Date.now() / 1000,
    away_seconds: 12,
    debt_minutes: 5,
    token_penalty: 2,
    require_pledge: false,
    pledge_phrase: "I am returning to focus and finishing my study block",
  };
  demoState.phase = "breach";
  demoState.wallet.debt_seconds += 300;
  emitDemo();
}
