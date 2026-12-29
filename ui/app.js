/* FocusLock Study Hub Dashboard client */

const API = "";
let WS_PORT = 8766;
let ws = null;
let wsRetryTimer = null;
let latestState = null;
let latestSettings = {};
let lastVision = null;
let selectedGoalMins = 120;
let lastSeenToastId = 0;
let lastMilestoneId = 0;
let wasBreach = false;

// Camera capture state
let camStream = null;
let camTimer = null;
let camBusy = false;
let camStarting = false;
let camWatchdog = null;
const offCanvas = document.createElement("canvas");
offCanvas.width = 480;
offCanvas.height = 360;
const offCtx = offCanvas.getContext("2d");

const RING_CIRC = 2 * Math.PI * 94;

// ---------- Helpers ----------
function $(id) { return document.getElementById(id); }

function fmtClock(secs) {
  const s = Math.max(0, Math.floor(secs || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

function fmtMS(secs) {
  const s = Math.max(0, Math.floor(secs || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function fmtAgo(ts) {
  if (!ts) return "";
  const d = new Date(ts * 1000);
  return d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function escapeHtml(s) {
  return String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function api(path, opts = {}) {
  try {
    const signal = opts.signal || (typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined);
    const res = await fetch(`${API}${path}`, {
      headers: { "Content-Type": "application/json" },
      ...opts,
      signal,
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { error: err?.message || "Network error" } };
  }
}

function showToast(title, message, level = "info") {
  const wrap = $("toast-stack");
  const el = document.createElement("div");
  el.className = `toast ${level}`;
  el.innerHTML = `<div><strong>${escapeHtml(title)}</strong><div>${escapeHtml(message)}</div></div><button class="toast-close" type="button" aria-label="Dismiss notification">×</button>`;
  const closeBtn = el.querySelector(".toast-close");
  const dismiss = () => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.25s";
    setTimeout(() => el.remove(), 260);
  };
  closeBtn.addEventListener("click", dismiss);
  wrap.appendChild(el);
  setTimeout(dismiss, 4600);
}

// ---------- Confetti for 2-Hour Jackpot ----------
function launchConfetti() {
  const canvas = $("confetti-canvas");
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ["#8b5cf6", "#06b6d4", "#10b981", "#f59e0b", "#f43f5e"];
  const pieces = Array.from({ length: 140 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * canvas.height * 0.4,
    r: 4 + Math.random() * 6,
    c: colors[Math.floor(Math.random() * colors.length)],
    vx: (Math.random() - 0.5) * 4,
    vy: 3 + Math.random() * 5,
    rot: Math.random() * Math.PI,
  }));
  let frames = 0;
  function step() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.forEach((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.rot += 0.1;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 0.6);
      ctx.restore();
    });
    if (++frames < 220) requestAnimationFrame(step);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  step();
}

// ---------- Navigation ----------
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach((b) => {
      b.classList.remove("active");
      b.removeAttribute("aria-current");
    });
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    btn.setAttribute("aria-current", "page");
    const tab = btn.dataset.tab;
    $(`tab-${tab}`).classList.add("active");
    if (tab === "rewards") loadRewardsAndLedger();
    if (tab === "shame") loadShameAndStats();
    if (tab === "settings" || tab === "camera") loadSettings();
  });
});

// ---------- Theme Toggle (Dark Clay default + Light Clay) ----------
function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  const lbl = $("theme-toggle-label");
  if (lbl) lbl.textContent = next === "dark" ? "Light Clay" : "Dark Clay";
  localStorage.setItem("focuslock_theme", next);
}
const savedTheme = localStorage.getItem("focuslock_theme") || "dark";
applyTheme(savedTheme);
$("btn-theme-toggle")?.addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme") || "dark";
  applyTheme(cur === "dark" ? "light" : "dark");
});

// ---------- Copy Extension Path ----------
$("btn-copy-ext")?.addEventListener("click", async () => {
  const btn = $("btn-copy-ext");
  const txt = $("ext-path")?.textContent || "";
  try {
    await navigator.clipboard.writeText(txt);
    btn.textContent = "Copied!";
    btn.classList.add("copied");
    setTimeout(() => { btn.textContent = "Copy Path"; btn.classList.remove("copied"); }, 1800);
  } catch {
    showToast("Copy Failed", txt, "warning");
  }
});

// ---------- Escape dismiss for optional modals (never Breach lock) ----------
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if ($("bio-modal")?.style.display === "flex") $("bio-modal").style.display = "none";
    if ($("quit-modal")?.style.display === "flex") $("quit-modal").style.display = "none";
  }
});

// ---------- WebSocket Connection ----------
function connectWS() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  try {
    ws = new WebSocket(`ws://127.0.0.1:${WS_PORT}`);
  } catch (e) {
    scheduleReconnect();
    return;
  }
  ws.binaryType = "arraybuffer";
  ws.onopen = () => {
    $("ws-dot").className = "dot on";
    $("ws-label").textContent = "Server linked";
  };
  ws.onmessage = (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === "state") {
        renderState(msg.data);
      } else if (msg.type === "vision") {
        clearTimeout(camWatchdog);
        camBusy = false;
        lastVision = msg.data;
        renderVisionOverlay(msg.data);
      }
    } catch (_) {}
  };
  ws.onclose = () => {
    clearTimeout(camWatchdog);
    camBusy = false;
    window.focusAudio?.stopSiren();
    $("ws-dot").className = "dot err";
    $("ws-label").textContent = "Reconnecting...";
    scheduleReconnect();
  };
  ws.onerror = () => {
    clearTimeout(camWatchdog);
    camBusy = false;
  };
}

function scheduleReconnect() {
  clearTimeout(wsRetryTimer);
  wsRetryTimer = setTimeout(connectWS, 1500);
}

// ---------- Camera Capture & Overlay ----------
async function startCamera() {
  if (camStream || camStarting) return;
  camStarting = true;
  try {
    camStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
      audio: false,
    });
    const track = camStream.getVideoTracks()[0];
    if (track) track.onended = () => stopCamera();
    $("cam-video-mini").srcObject = camStream;
    $("cam-video-lab").srcObject = camStream;
    $("cam-off-overlay").style.display = "none";
    $("cam-off-lab").style.display = "none";
    $("btn-stop-cam").style.display = "inline-flex";
    $("cam-dot").className = "dot on";
    $("cam-label").textContent = "Camera active";
    localStorage.setItem("focuslock_auto_cam", "1");

    // 2.5 FPS frame sender (low overhead, crisp response)
    clearInterval(camTimer);
    camTimer = setInterval(sendCameraFrame, 400);
    showToast("Camera Active", "Local CUDA AI is now monitoring your desk.", "success");
  } catch (err) {
    localStorage.removeItem("focuslock_auto_cam");
    showToast("Camera Permission Needed", err.message || "Allow camera access in browser settings.", "danger");
  } finally {
    camStarting = false;
  }
}

function stopCamera() {
  clearInterval(camTimer);
  camTimer = null;
  if (camStream) {
    camStream.getTracks().forEach((t) => t.stop());
    camStream = null;
  }
  $("cam-video-mini").srcObject = null;
  $("cam-video-lab").srcObject = null;
  $("cam-off-overlay").style.display = "flex";
  $("cam-off-lab").style.display = "flex";
  $("btn-stop-cam").style.display = "none";
  $("cam-dot").className = "dot";
  $("cam-label").textContent = "Camera idle";
  localStorage.removeItem("focuslock_auto_cam");
}

function sendCameraFrame() {
  if (!camStream || !ws || ws.readyState !== WebSocket.OPEN || camBusy) return;
  const vMini = $("cam-video-mini");
  const vLab = $("cam-video-lab");
  const video = (vMini && vMini.videoWidth) ? vMini : vLab;
  if (!video || !video.videoWidth || !video.videoHeight) return;
  camBusy = true;
  clearTimeout(camWatchdog);
  camWatchdog = setTimeout(() => { camBusy = false; }, 3000);
  // Keep raw non-mirrored frame for accurate AI inference
  offCtx.drawImage(video, 0, 0, offCanvas.width, offCanvas.height);
  offCanvas.toBlob(
    async (blob) => {
      if (!blob || !ws || ws.readyState !== WebSocket.OPEN) {
        clearTimeout(camWatchdog);
        camBusy = false;
        return;
      }
      try {
        const buf = await blob.arrayBuffer();
        ws.send(buf);
      } catch (_) {
        clearTimeout(camWatchdog);
        camBusy = false;
      }
    },
    "image/jpeg",
    0.72
  );
}

function drawOnCanvas(canvasId, v) {
  const c = $(canvasId);
  if (!c) return;
  const rect = c.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;
  if (c.width !== Math.round(rect.width) || c.height !== Math.round(rect.height)) {
    c.width = Math.round(rect.width);
    c.height = Math.round(rect.height);
  }
  const ctx = c.getContext("2d");
  ctx.clearRect(0, 0, c.width, c.height);
  if (!v || !v.ok) return;

  // Keep x coordinates unmirrored to match the unmirrored camera preview
  const mx = (nx) => nx * c.width;
  const my = (ny) => ny * c.height;

  (v.boxes || []).forEach((b) => {
    const x1 = b.x * c.width;
    const y1 = b.y * c.height;
    const bw = b.w * c.width;
    const bh = b.h * c.height;
    const color = b.label === "phone" ? "#ef4444" : b.label === "person" ? (v.looking_away ? "#f59e0b" : "#10b981") : "#06b6d4";
    ctx.strokeStyle = color;
    ctx.lineWidth = b.label === "phone" ? 3 : 2;
    ctx.strokeRect(x1, y1, bw, bh);

    ctx.fillStyle = color;
    const tag = `${b.label.toUpperCase()} ${Math.round(b.score * 100)}%`;
    ctx.font = "bold 11px Segoe UI, sans-serif";
    const tw = ctx.measureText(tag).width + 10;
    ctx.fillRect(x1, Math.max(0, y1 - 18), tw, 18);
    ctx.fillStyle = "#04070d";
    ctx.fillText(tag, x1 + 5, Math.max(13, y1 - 5));
  });

  // Draw head/eye/ear/shoulder keypoints
  (v.keypoints || []).forEach((kp) => {
    ctx.beginPath();
    ctx.arc(mx(kp.x), my(kp.y), kp.name === "nose" ? 4.5 : 3, 0, Math.PI * 2);
    ctx.fillStyle = kp.name === "nose" ? (v.looking_away ? "#f59e0b" : "#22d3ee") : "#a78bfa";
    ctx.fill();
  });

  if (v.camera_blocked) {
    ctx.fillStyle = "rgba(239, 68, 68, 0.35)";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#fff";
    ctx.font = "bold 16px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(v.status_text || "CAMERA BLOCKED", c.width / 2, c.height / 2);
    ctx.textAlign = "left";
  }
}

function renderVisionOverlay(v) {
  drawOnCanvas("cam-canvas-mini", v);
  drawOnCanvas("cam-canvas-lab", v);

  const dev = (v.device || "cpu").toUpperCase();
  const ms = v.model_status === "ready" ? `${dev} · ${v.latency_ms}ms` : `${v.model_status}...`;
  $("ai-device-badge").textContent = ms;
  $("ai-lab-badge").textContent = v.model_status === "ready" ? `CUDA READY (${v.latency_ms}ms)` : v.model_status;

  $("pill-person").textContent = v.person ? "Person: Desk ✓" : "Person: AWAY!";
  $("pill-person").className = `pill ${v.person ? "ok" : "bad"}`;
  $("pill-phone").textContent = v.phone ? "Phone: DETECTED!" : "Phone: Clear";
  $("pill-phone").className = `pill ${v.phone ? "bad" : "ok"}`;
  $("pill-gaze").textContent = !v.person ? "Gaze: —" : (v.looking_away ? "Gaze: AWAY!" : "Gaze: Focused");
  $("pill-gaze").className = `pill ${v.looking_away ? "bad" : (v.person ? "ok" : "")}`;

  $("lab-status").textContent = v.status_text || "—";
  $("lab-yaw").textContent = (v.yaw || 0).toFixed(2);
  $("lab-pitch").textContent = (v.pitch || 0).toFixed(2);
  $("lab-latency").textContent = `${v.latency_ms || 0} ms`;
  $("lab-luma").textContent = `${v.mean_luma || 0}`;
}

// ---------- State Rendering ----------
function renderState(s) {
  latestState = s;
  const st = s.state || "IDLE";

  // Topbar badge
  const badge = $("state-badge");
  badge.className = `state-badge ${st.toLowerCase()}`;
  badge.textContent = st === "FOCUSED" ? "LOCKED IN" : st;

  $("top-tokens").textContent = (s.wallet?.tokens_display ?? 0).toFixed(1);
  $("top-debt").textContent = fmtMS(s.wallet?.debt_seconds ?? 0);
  $("top-combo").textContent = `${(s.combo_multiplier || 1).toFixed(2)}x`;
  $("top-streak").textContent = `${s.wallet?.streak_days || 0}d`;

  // Extension indicator
  const extOnline = !!s.browser?.connected;
  $("ext-dot").className = `dot ${extOnline ? "on" : ""}`;
  $("ext-label").textContent = extOnline ? "Extension active" : "Extension offline";

  // Camera dot if stream closed externally
  if (s.camera?.connected) {
    $("cam-dot").className = "dot on";
    $("cam-label").textContent = s.camera.status_text || "Camera active";
  }

  // Ring & timer
  $("main-timer").textContent = fmtClock(s.focused_seconds || 0);
  $("main-goal-label").textContent = `Goal: ${Math.round((s.goal_seconds || 7200) / 60)}m · ${s.subject || "Deep Study"}`;
  const prog = Math.min(1, (s.focused_seconds || 0) / Math.max(1, s.goal_seconds || 7200));
  const ring = $("ring-fg");
  ring.style.strokeDashoffset = String(RING_CIRC * (1 - prog));
  ring.style.stroke = st === "BREACH" ? "var(--danger)" : st === "WARNING" ? "var(--warning)" : st === "BREAK" ? "var(--info)" : "var(--success)";

  const hp = Math.max(0, Math.min(100, s.focus_hp ?? 100));
  $("hp-fill").style.width = `${hp}%`;
  $("hp-fill").style.background = hp < 35
    ? "linear-gradient(90deg, var(--danger-bot), var(--warning))"
    : "linear-gradient(90deg, var(--success-bot), var(--success-top))";
  $("hp-val").textContent = Math.round(hp);

  // Milestone bar
  const mp = Math.round((s.milestone_progress || 0) * 100);
  $("milestone-fill").style.width = `${mp}%`;
  $("milestone-label").textContent = s.milestone_claimed
    ? `CLAIMED! +${s.milestone_bonus_tokens} Tokens`
    : `${mp}% · +${s.milestone_bonus_tokens} Tokens at ${Math.round((s.milestone_seconds || 7200) / 60)}m`;

  // Hub stat boxes
  $("stat-session-tok").textContent = `+${(s.session_tokens_earned || 0).toFixed(1)}`;
  $("stat-debt").textContent = fmtMS(s.wallet?.debt_seconds || 0);
  $("stat-today-focus").textContent = `${Math.floor((s.today?.focused_seconds || 0) / 60)}m`;
  $("stat-today-breach").textContent = `${s.today?.breach_count || 0}`;

  // Buttons visibility
  const activeSession = !!s.session_id && st !== "COMPLETED";
  $("btn-open-quit").style.display = activeSession ? "inline-flex" : "none";
  $("btn-start-session").textContent = activeSession ? "Restart Session" : "Start Focus Lock";

  // Store balance & Debt Lock
  $("store-tokens").textContent = (s.wallet?.tokens_display ?? 0).toFixed(1);
  const debtSec = s.wallet?.debt_seconds || 0;
  if (debtSec > 1) {
    $("debt-lock-box").style.display = "block";
    $("debt-lock-text").textContent = `Pay off ${fmtMS(debtSec)} of Study Debt with focused study before unlocking rewards.`;
  } else {
    $("debt-lock-box").style.display = "none";
  }

  // Active Unlock / Break banner
  if (s.unlock?.active) {
    $("unlock-banner").style.display = "flex";
    $("unlock-title").textContent = s.unlock.reward_title || "Break";
    $("unlock-desc").textContent = s.unlock.mode === "bio" ? " — Bio break (sites stay locked)" : " — Blocked sites unlocked!";
    $("unlock-timer").textContent = fmtMS(s.unlock.remaining_seconds);
  } else {
    $("unlock-banner").style.display = "none";
  }

  // Warning strip
  if (s.warning?.active && st === "WARNING") {
    $("warning-banner").style.display = "flex";
    $("warn-title").textContent = `WARNING: ${s.warning.label}`;
    $("warn-detail").textContent = `${s.warning.detail} (${Math.max(0, s.warning.threshold - s.warning.elapsed).toFixed(1)}s until breach)`;
    $("warn-bar").style.width = `${Math.round((s.warning.progress || 0) * 100)}%`;
  } else {
    $("warning-banner").style.display = "none";
  }

  // Breach overlay & siren audio
  if (st === "BREACH" && s.breach) {
    $("breach-overlay").style.display = "flex";
    $("breach-title").textContent = s.breach.label || "Focus Breach";
    $("breach-detail").textContent = s.breach.detail || "";
    $("breach-away").textContent = fmtMS(s.breach.away_seconds || 0);
    $("breach-debt").textContent = `+${s.breach.debt_minutes || 0}m`;
    $("breach-tok").textContent = `-${s.breach.token_penalty || 0}`;

    const minC = s.breach.min_reason_chars || 20;
    const len = ($("breach-reason").value || "").trim().length;
    $("breach-char-hint").textContent = `${len} / ${minC} chars · Honest words required`;

    if (s.breach.require_pledge) {
      $("pledge-wrap").style.display = "block";
      $("pledge-target").textContent = s.breach.pledge_phrase;
    } else {
      $("pledge-wrap").style.display = "none";
    }

    const camNote = $("breach-cam-note");
    if (s.camera?.connected && (!s.camera.person || s.camera.camera_blocked)) {
      camNote.textContent = "⚠ Camera does not see you back at your desk yet! Sit down before submitting.";
    } else {
      camNote.textContent = "✓ Camera sees you at your desk. Complete your explanation below.";
    }

    const cd = Math.ceil(s.breach.cooldown_remaining || 0);
    const btn = $("btn-resolve-breach");
    if (cd > 0) {
      btn.disabled = true;
      btn.textContent = `Refocus cooldown... (${cd}s)`;
    } else {
      btn.disabled = false;
      btn.textContent = "Submit Excuse & Lock Back In";
    }

    if (!wasBreach && (latestSettings.alarm_enabled !== false)) {
      window.focusAudio.startSiren(0.18 * (latestSettings.alarm_volume ?? 0.85));
    }
    wasBreach = true;
  } else {
    $("breach-overlay").style.display = "none";
    if (wasBreach) {
      window.focusAudio.stopSiren();
      $("breach-reason").value = "";
      $("pledge-input").value = "";
      $("breach-error").textContent = "";
      wasBreach = false;
    }
  }

  // Toasts from backend
  (s.toasts || []).forEach((t) => {
    if (t.id > lastSeenToastId) {
      lastSeenToastId = t.id;
      showToast(t.title, t.message, t.level);
      if (t.level === "warning" && latestSettings.alarm_enabled !== false) {
        window.focusAudio.playWarning();
      }
    }
  });

  // 2-hour jackpot confetti!
  if (s.last_milestone_event && s.last_milestone_event.id > lastMilestoneId) {
    lastMilestoneId = s.last_milestone_event.id;
    launchConfetti();
    window.focusAudio.playFanfare();
  }
}

// ---------- Data Loaders ----------
async function loadSettings() {
  const { ok, data } = await api("/api/settings");
  if (!ok) return;
  latestSettings = data;

  $("cam-notebook-mode").checked = !!data.notebook_mode;
  $("cam-phone-toggle").checked = !!data.enable_phone_detection;
  $("cam-gaze-toggle").checked = !!data.enable_gaze_detection;
  $("rng-person-conf").value = data.person_confidence;
  $("val-person-conf").textContent = Number(data.person_confidence).toFixed(2);
  $("rng-phone-conf").value = data.phone_confidence;
  $("val-phone-conf").textContent = Number(data.phone_confidence).toFixed(2);
  $("rng-yaw-thr").value = data.gaze_yaw_threshold;
  $("val-yaw-thr").textContent = Number(data.gaze_yaw_threshold).toFixed(2);

  $("set-strictness").value = data.strictness || "punishing";
  $("set-goal").value = data.session_goal_minutes;
  $("set-mpt").value = data.minutes_per_token;
  $("set-milestone-min").value = data.milestone_minutes;
  $("set-milestone-bonus").value = data.milestone_bonus_tokens;
  $("set-desk-delay").value = data.breach_delay_seconds;
  $("set-phone-delay").value = data.phone_breach_seconds;
  $("set-gaze-delay").value = data.look_away_breach_seconds;
  $("set-min-chars").value = data.min_reason_chars;
  $("set-debt-desk").value = data.debt_left_desk_min;
  $("set-debt-phone").value = data.debt_phone_min;
  $("set-alarm").checked = !!data.alarm_enabled;
  $("set-tts").checked = !!data.tts_enabled;
  $("set-pause-media").checked = !!data.pause_media_on_breach;
  $("set-req-cam").checked = !!data.require_camera_return;
  $("set-block-shorts").checked = !!data.block_youtube_shorts;
  $("set-hide-feed").checked = !!data.focus_tube_hide_feed;
  $("set-hide-sidebar").checked = !!data.focus_tube_hide_sidebar;
  $("set-blocked-domains").value = (data.blocked_domains || []).join("\n");
  $("set-blocked-apps").value = (data.blocked_apps || []).join("\n");
}

async function loadRewardsAndLedger() {
  const [rRes, lRes] = await Promise.all([api("/api/rewards"), api("/api/ledger")]);
  if (rRes.ok) {
    const grid = $("rewards-grid");
    const items = rRes.data.rewards || [];
    grid.innerHTML = items.length ? items.map((r) => `
      <div class="reward-card">
        <button class="reward-del" type="button" title="Delete reward" aria-label="Delete ${escapeHtml(r.title)}" data-del="${r.id}">×</button>
        <div class="reward-top">
          <div class="reward-ico" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><rect x="2" y="7" width="20" height="5" rx="1"/><path d="M12 22V7"/></svg>
          </div>
          <div class="reward-cost">${r.cost_tokens} Tokens</div>
        </div>
        <div class="reward-title">${escapeHtml(r.title)}</div>
        <div class="reward-desc">${escapeHtml(r.description || "")}</div>
        <button class="btn emerald sm full" type="button" data-redeem="${r.id}">
          Redeem ${r.unlock_minutes ? `(${r.unlock_minutes}m Unlock)` : "Reward"}
        </button>
      </div>
    `).join("") : `<div class="card"><div class="muted">No rewards yet. Create your first study reward below.</div></div>`;
    grid.querySelectorAll("[data-redeem]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (btn.disabled) return;
        btn.disabled = true;
        const { ok, data } = await api(`/api/rewards/${btn.dataset.redeem}/redeem`, { method: "POST" });
        btn.disabled = false;
        if (!ok) showToast("Cannot Redeem", data.error || "Locked", "danger");
        else {
          window.focusAudio.playFanfare();
          loadRewardsAndLedger();
        }
      });
    });
    grid.querySelectorAll("[data-del]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        await api(`/api/rewards/${btn.dataset.del}`, { method: "DELETE" });
        loadRewardsAndLedger();
      });
    });
  }
  if (lRes.ok) {
    $("ledger-list").innerHTML = (lRes.data.ledger || []).map((item) => `
      <div class="ledger-row">
        <span>${escapeHtml(item.note)}</span>
        <strong class="${item.amount >= 0 ? "emerald" : "crimson"}">${item.amount >= 0 ? "+" : ""}${item.amount}</strong>
      </div>
    `).join("") || `<div class="muted sm">No token history yet — start studying!</div>`;
  }
}

async function loadShameAndStats() {
  const [bRes, sRes, wRes] = await Promise.all([
    api("/api/breaches"),
    api("/api/sessions"),
    api("/api/stats/weekly"),
  ]);
  if (wRes.ok) {
    const days = wRes.data.days || [];
    const maxMin = Math.max(30, ...days.map((d) => Math.round((d.focused_seconds || 0) / 60)));
    $("weekly-chart").innerHTML = days.map((d) => {
      const m = Math.round((d.focused_seconds || 0) / 60);
      const pct = Math.max(4, Math.round((m / maxMin) * 100));
      return `
        <div class="bar-col">
          <div class="bar-val">${m}m</div>
          <div class="bar-fill" style="height:${pct}%"></div>
          <div class="bar-lbl">${escapeHtml(d.date_key.slice(5))}</div>
        </div>`;
    }).join("") || `<div class="muted">No data yet. Lock in your first study session!</div>`;
  }
  if (bRes.ok) {
    $("shame-tbody").innerHTML = (bRes.data.breaches || []).map((b) => `
      <tr>
        <td>${escapeHtml(fmtAgo(b.started_at))}</td>
        <td><strong class="crimson">${escapeHtml(b.trigger_type)}</strong></td>
        <td>${fmtMS(b.away_seconds || 0)}</td>
        <td>+${b.debt_minutes || 0}m / -${b.token_penalty || 0}t</td>
        <td>${escapeHtml(b.reason || "(Pending)")}</td>
      </tr>
    `).join("") || `<tr><td colspan="5" class="muted">Clean slate! Zero excuses logged yet.</td></tr>`;
  }
  if (sRes.ok) {
    $("sessions-tbody").innerHTML = (sRes.data.sessions || []).map((s) => `
      <tr>
        <td>${escapeHtml(s.subject)}</td>
        <td>${fmtClock(s.focused_seconds || 0)}</td>
        <td class="emerald">+${Number(s.tokens_earned || 0).toFixed(1)}</td>
        <td>${s.breach_count || 0}</td>
        <td>${escapeHtml(s.status)}</td>
      </tr>
    `).join("") || `<tr><td colspan="5" class="muted">No sessions yet.</td></tr>`;
  }
}

// ---------- Wire Controls ----------
document.querySelectorAll(".chip[data-mins]").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll(".chip[data-mins]").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    selectedGoalMins = Number(chip.dataset.mins);
  });
});

$("btn-start-session").addEventListener("click", async () => {
  const subject = $("subject-input").value.trim() || "Deep Study";
  const { ok, data } = await api("/api/session/start", {
    method: "POST",
    body: JSON.stringify({ subject, goal_minutes: selectedGoalMins }),
  });
  if (ok) {
    renderState(data.state);
    if (!camStream) startCamera();
  }
});

$("btn-test-breach").addEventListener("click", async () => {
  await api("/api/breach/test", {
    method: "POST",
    body: JSON.stringify({ trigger_type: "MANUAL_LOCK", detail: "Previewing your breach alarm & excuse check-in!" }),
  });
});

$("btn-enable-cam").addEventListener("click", startCamera);
$("btn-enable-cam-lab").addEventListener("click", startCamera);
$("btn-stop-cam").addEventListener("click", stopCamera);

async function doCalibrate() {
  const { ok, data } = await api("/api/camera/calibrate", { method: "POST" });
  if (ok) showToast("Gaze Calibrated", `Baseline set (yaw ${data.yaw}, pitch ${data.pitch})`, "success");
  else showToast("Calibration Failed", data.error || "Make sure your face is visible.", "warning");
}
$("btn-calibrate-mini").addEventListener("click", doCalibrate);
$("btn-calibrate-lab").addEventListener("click", doCalibrate);

// Sliders live display
[["rng-person-conf", "val-person-conf"], ["rng-phone-conf", "val-phone-conf"], ["rng-yaw-thr", "val-yaw-thr"]].forEach(([r, v]) => {
  $(r).addEventListener("input", () => { $(v).textContent = Number($(r).value).toFixed(2); });
});

$("btn-save-cam-settings").addEventListener("click", async () => {
  const { ok, data } = await api("/api/settings", {
    method: "POST",
    body: JSON.stringify({
      notebook_mode: $("cam-notebook-mode").checked,
      enable_phone_detection: $("cam-phone-toggle").checked,
      enable_gaze_detection: $("cam-gaze-toggle").checked,
      person_confidence: Number($("rng-person-conf").value),
      phone_confidence: Number($("rng-phone-conf").value),
      gaze_yaw_threshold: Number($("rng-yaw-thr").value),
    }),
  });
  if (ok) {
    latestSettings = data.settings;
    showToast("AI Settings Saved", "Updated camera detection sensitivity.", "success");
  }
});

// Resolve breach
$("btn-resolve-breach").addEventListener("click", async () => {
  const { ok, data } = await api("/api/breach/resolve", {
    method: "POST",
    body: JSON.stringify({
      reason: $("breach-reason").value,
      pledge_text: $("pledge-input").value,
    }),
  });
  if (!ok) {
    $("breach-error").textContent = data.error || "Invalid excuse.";
  } else {
    $("breach-error").textContent = "";
    renderState(data.state);
  }
});

// Bio break modal
$("btn-bio-break").addEventListener("click", () => {
  $("bio-error").textContent = "";
  $("bio-reason").value = "";
  $("bio-modal").style.display = "flex";
});
$("btn-cancel-bio").addEventListener("click", () => { $("bio-modal").style.display = "none"; });
$("btn-confirm-bio").addEventListener("click", async () => {
  const { ok, data } = await api("/api/break/bio", {
    method: "POST",
    body: JSON.stringify({ reason: $("bio-reason").value }),
  });
  if (!ok) $("bio-error").textContent = data.error || "Cannot start bio break.";
  else { $("bio-modal").style.display = "none"; renderState(data.state); }
});
$("btn-end-break").addEventListener("click", async () => {
  const { data } = await api("/api/break/end", { method: "POST" });
  renderState(data.state);
});

// Quit friction modal
$("btn-open-quit").addEventListener("click", () => {
  $("quit-error").textContent = "";
  $("quit-phrase-input").value = "";
  $("quit-reason-input").value = "";
  if (latestState?.quit_phrase) $("quit-phrase-display").textContent = latestState.quit_phrase;
  $("quit-modal").style.display = "flex";
});
$("btn-cancel-quit").addEventListener("click", () => { $("quit-modal").style.display = "none"; });
$("btn-confirm-quit").addEventListener("click", async () => {
  const { ok, data } = await api("/api/session/quit", {
    method: "POST",
    body: JSON.stringify({
      confirmation_phrase: $("quit-phrase-input").value,
      reason: $("quit-reason-input").value,
    }),
  });
  if (!ok) $("quit-error").textContent = data.error || "Check phrase and reason.";
  else { $("quit-modal").style.display = "none"; renderState(data.state); }
});

// Quick spend unlocks
document.querySelectorAll("[data-quick]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const mins = Number(btn.dataset.quick);
    const { ok, data } = await api("/api/unlock/quick", {
      method: "POST",
      body: JSON.stringify({ minutes: mins }),
    });
    if (!ok) showToast("Cannot Unlock", data.error || "Locked", "danger");
    else { window.focusAudio.playFanfare(); loadRewardsAndLedger(); }
  });
});

// Add custom reward
$("btn-add-reward").addEventListener("click", async () => {
  const { ok, data } = await api("/api/rewards", {
    method: "POST",
    body: JSON.stringify({
      title: $("rew-title").value,
      description: $("rew-desc").value,
      cost_tokens: Number($("rew-cost").value),
      unlock_minutes: Number($("rew-mins").value),
      icon: $("rew-icon").value || "🎁",
      category: "custom",
    }),
  });
  if (ok) {
    $("rew-title").value = "";
    $("rew-desc").value = "";
    showToast("Reward Added", "Your custom reward is live in the store!", "success");
    loadRewardsAndLedger();
  } else {
    showToast("Error", data.error || "Invalid reward", "danger");
  }
});

// Save Guardrails & Lists
$("btn-save-settings").addEventListener("click", async () => {
  const { ok, data } = await api("/api/settings", {
    method: "POST",
    body: JSON.stringify({
      strictness: $("set-strictness").value,
      session_goal_minutes: Number($("set-goal").value),
      minutes_per_token: Number($("set-mpt").value),
      milestone_minutes: Number($("set-milestone-min").value),
      milestone_bonus_tokens: Number($("set-milestone-bonus").value),
      breach_delay_seconds: Number($("set-desk-delay").value),
      phone_breach_seconds: Number($("set-phone-delay").value),
      look_away_breach_seconds: Number($("set-gaze-delay").value),
      min_reason_chars: Number($("set-min-chars").value),
      debt_left_desk_min: Number($("set-debt-desk").value),
      debt_phone_min: Number($("set-debt-phone").value),
      alarm_enabled: $("set-alarm").checked,
      tts_enabled: $("set-tts").checked,
      pause_media_on_breach: $("set-pause-media").checked,
      require_camera_return: $("set-req-cam").checked,
    }),
  });
  if (ok) { latestSettings = data.settings; showToast("Guardrails Saved", "Rules updated immediately.", "success"); }
});

$("btn-save-lists").addEventListener("click", async () => {
  const domains = $("set-blocked-domains").value.split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const apps = $("set-blocked-apps").value.split(/\r?\n/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const { ok, data } = await api("/api/settings", {
    method: "POST",
    body: JSON.stringify({
      block_youtube_shorts: $("set-block-shorts").checked,
      focus_tube_hide_feed: $("set-hide-feed").checked,
      focus_tube_hide_sidebar: $("set-hide-sidebar").checked,
      blocked_domains: domains,
      blocked_apps: apps,
    }),
  });
  if (ok) { latestSettings = data.settings; showToast("Blocklists Updated", `${domains.length} sites & ${apps.length} apps guarded.`, "success"); }
});

$("btn-test-sound").addEventListener("click", () => {
  window.focusAudio.startSiren(0.18);
  setTimeout(() => window.focusAudio.stopSiren(), 1800);
});

// ---------- Boot ----------
(async function init() {
  try {
    const health = await api("/api/health");
    if (health.data && health.data.ws_port) WS_PORT = health.data.ws_port;
    connectWS();
    await Promise.allSettled([
      loadSettings(),
      api("/api/state").then((st) => { if (st.ok) renderState(st.data); }),
      loadRewardsAndLedger(),
    ]);
  } catch (_) {
    connectWS();
  }
  $("ext-path").textContent = "C:\\Users\\saatv\\.gemini\\antigravity\\scratch\\FocusLock\\extension";
  if (localStorage.getItem("focuslock_auto_cam") === "1") {
    setTimeout(startCamera, 600);
  }
})();

// ---------- Psychological Accountability, Loss-Aversion & Instant Relief ----------
let recoveryMode = localStorage.getItem("focuslock_recovery") === "1";
let idleStareSeconds = 0;
let idleNudgeShown = false;
let quitHoldTimer = null;
let quitHoldProgress = 0;

function fmtCountdownToMidnight() {
  const now = new Date();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  const diffSec = Math.max(0, Math.floor((midnight - now) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  return { text: `${String(h).padStart(2, "0")}h ${String(m).padStart(2, "0")}m`, hoursLeft: diffSec / 3600 };
}

function updateAccountabilityStrip() {
  const strip = $("guilt-strip");
  if (!strip) return;
  const cd = fmtCountdownToMidnight();
  $("streak-decay-timer").textContent = cd.text;

  const focusedTodayMin = Math.floor((latestState?.today?.focused_seconds || 0) / 60);
  const promisedMin = Math.round((latestState?.goal_seconds || (latestSettings?.session_goal_minutes || 120) * 60) / 60);
  $("goal-vs-reality").textContent = `${promisedMin}m / ${focusedTodayMin}m`;

  const breachesToday = latestState?.today?.breach_count || 0;
  const trust = Math.max(0, Math.min(100, 100 - breachesToday * 14 - (focusedTodayMin === 0 ? 10 : 0)));
  const trustEl = $("self-trust-score");
  trustEl.textContent = `${trust}%`;
  trustEl.className = `guilt-val ${trust >= 75 ? "emerald" : trust >= 55 ? "amber" : "crimson"}`;

  const isActive = latestState?.state === "FOCUSED" || latestState?.state === "BREAK";
  const kicker = $("guilt-kicker");
  const head = $("guilt-headline");
  const sub = $("guilt-sub");
  const recBtn = $("btn-recovery-mode");
  if (recBtn) {
    recBtn.setAttribute("aria-pressed", String(recoveryMode));
    recBtn.textContent = recoveryMode ? "Recovery Active" : "Recovery Day";
  }

  if (recoveryMode) {
    strip.dataset.state = "recovery";
    document.body.dataset.guilt = "active";
    kicker.textContent = "SAFETY GUARDRAIL ACTIVE";
    head.textContent = "Rest counts when you're genuinely recovering";
    sub.textContent = "Accountability copy is softened today. Return to full focus when ready.";
  } else if (isActive || focusedTodayMin >= 15) {
    strip.dataset.state = "safe";
    document.body.dataset.guilt = "active";
    kicker.textContent = isActive ? "INSTANT RELIEF · LOCKED IN" : "NO-ZERO DAY SECURED";
    head.textContent = isActive ? "Your future self just exhaled." : "You kept your word today.";
    sub.textContent = trust < 60
      ? "Rebuild Self-Trust by finishing this session without switching away."
      : `${focusedTodayMin}m banked today. Keep the chain solid.`;
  } else {
    strip.dataset.state = "urgent";
    document.body.dataset.guilt = "bleached";
    kicker.textContent = cd.hoursLeft < 4 ? "URGENT · STREAK EXPIRES SOON" : "ZERO-DAY WARNING";
    head.textContent = cd.hoursLeft < 4
      ? `Only ${cd.text} left before today logs 0m`
      : "Staring at the goal isn't studying";
    sub.textContent = trust < 60
      ? "Right now your promises aren't reliable. Start a 5-minute save to rebuild trust."
      : "Color and calm return the instant you click Start.";
  }
}

setInterval(() => {
  updateAccountabilityStrip();
  if (latestState?.state === "IDLE" && !recoveryMode) {
    idleStareSeconds += 1;
    if (idleStareSeconds >= 60 && !idleNudgeShown) {
      idleNudgeShown = true;
      showToast("Staring Isn't Studying", "You've been idle for 60s. Hit 'Just Do 5 Minutes' to break inertia.", "warning");
    }
  } else {
    idleStareSeconds = 0;
    idleNudgeShown = false;
  }
}, 1000);

// 5-Minute Rescue Micro-Win Escape Hatch
$("btn-rescue-5m")?.addEventListener("click", async () => {
  const subject = $("subject-input").value.trim() || "5-Minute Save";
  const { ok, data } = await api("/api/session/start", {
    method: "POST",
    body: JSON.stringify({ subject, goal_minutes: 5 }),
  });
  if (ok) {
    renderState(data.state);
    updateAccountabilityStrip();
    showToast("Instant Relief", "5-minute rescue started. Momentum is back on your side.", "success");
    if (!camStream) startCamera();
  }
});

// Psychological Safety Guardrail Toggle (Rule 100)
$("btn-recovery-mode")?.addEventListener("click", () => {
  recoveryMode = !recoveryMode;
  localStorage.setItem("focuslock_recovery", recoveryMode ? "1" : "0");
  updateAccountabilityStrip();
  showToast(
    recoveryMode ? "Recovery Day On" : "Recovery Day Off",
    recoveryMode ? "Guilt nudges softened so you can recover safely." : "Full accountability rules re-armed.",
    "info"
  );
});

// Past-Self Letter Modal
$("btn-past-letter")?.addEventListener("click", () => {
  $("letter-input").value = localStorage.getItem("focuslock_past_letter") || "";
  $("letter-modal").style.display = "flex";
});
$("btn-cancel-letter")?.addEventListener("click", () => { $("letter-modal").style.display = "none"; });
$("btn-save-letter")?.addEventListener("click", () => {
  localStorage.setItem("focuslock_past_letter", ($("letter-input").value || "").trim());
  $("letter-modal").style.display = "none";
  showToast("Promise Saved", "Future you will read this before quitting any session.", "success");
});

// Replay Past-Self Letter & Excuse Picker in Quit Modal
$("btn-open-quit")?.addEventListener("click", () => {
  const letter = localStorage.getItem("focuslock_past_letter") || "";
  const box = $("quit-letter-replay");
  if (letter && box) {
    $("quit-letter-text").textContent = `"${letter}"`;
    box.style.display = "block";
  } else if (box) {
    box.style.display = "none";
  }
});
document.querySelectorAll("#quit-excuse-chips .chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.querySelectorAll("#quit-excuse-chips .chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    const exc = chip.dataset.excuse || "";
    $("quit-reason-input").value = exc;
    if (exc.toLowerCase().includes("unwell") || exc.toLowerCase().includes("burnout")) {
      recoveryMode = true;
      localStorage.setItem("focuslock_recovery", "1");
      updateAccountabilityStrip();
    }
  });
});

// Enhanced Wall of Shame: Chain Calendar + Excuse Breakdown
async function loadShameExtras() {
  const [bRes, wRes] = await Promise.all([api("/api/breaches"), api("/api/stats/weekly")]);
  const cal = $("chain-calendar");
  if (cal && wRes.ok) {
    const map = {};
    (wRes.data.days || []).forEach((d) => { map[d.date_key] = Math.round((d.focused_seconds || 0) / 60); });
    const cells = [];
    for (let i = 13; i >= 0; i--) {
      const dt = new Date();
      dt.setDate(dt.getDate() - i);
      const key = dt.toISOString().slice(0, 10);
      const mins = map[key] || 0;
      const cls = mins >= 15 ? "kept" : "missed";
      cells.push(`<div class="chain-cell ${cls}" title="${key}: ${mins}m"><span>${dt.getDate()}</span><span>${mins >= 15 ? `${mins}m` : "×"}</span></div>`);
    }
    cal.innerHTML = cells.join("");
  }
  const ex = $("excuse-chart");
  if (ex && bRes.ok) {
    const counts = {};
    (bRes.data.breaches || []).forEach((b) => {
      const k = b.trigger_type || "OTHER";
      counts[k] = (counts[k] || 0) + 1;
    });
    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const maxC = Math.max(1, ...entries.map((e) => e[1]));
    ex.innerHTML = entries.length
      ? entries.map(([k, v]) => `
          <div class="excuse-row">
            <div class="excuse-row-top"><span>${escapeHtml(k)}</span><span>${v}×</span></div>
            <div class="excuse-track"><div class="excuse-fill" style="width:${Math.round((v / maxC) * 100)}%"></div></div>
          </div>`).join("")
      : `<div class="muted sm">Clean slate — zero breach patterns logged yet.</div>`;
  }
}

document.querySelector('[data-tab="shame"]')?.addEventListener("click", loadShameExtras);
updateAccountabilityStrip();
