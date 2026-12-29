const API_BASE = "http://127.0.0.1:8765";
const params = new URLSearchParams(location.search);
const domain = params.get("domain") || "This site";
const rawUrl = params.get("url") || "";
let safeOriginalUrl = "";
try {
  const parsed = new URL(rawUrl);
  if (parsed.protocol === "http:" || parsed.protocol === "https:") {
    safeOriginalUrl = parsed.href;
  }
} catch {}

document.getElementById("b-domain").textContent = domain;

function fmtClock(s) {
  s = Math.max(0, Math.floor(s || 0));
  const h = String(Math.floor(s / 3600)).padStart(2, "0");
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const r = String(s % 60).padStart(2, "0");
  return `${h}:${m}:${r}`;
}

function fmtMS(s) {
  s = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

async function refresh() {
  try {
    const res = await fetch(`${API_BASE}/api/state`);
    if (!res.ok) return;
    const s = await res.json();
    document.getElementById("b-tokens").textContent = (s.wallet?.tokens_display ?? 0).toFixed(1);
    document.getElementById("b-debt").textContent = fmtMS(s.wallet?.debt_seconds ?? 0);
    document.getElementById("b-timer").textContent = fmtClock(s.focused_seconds ?? 0);
    if (!s.extension_rules?.sites_locked && safeOriginalUrl) {
      location.href = safeOriginalUrl;
    }
  } catch {
    document.getElementById("b-msg").textContent = "FocusLock desktop app is not running.";
  }
}

const spendBtn = document.getElementById("btn-spend-5");
spendBtn.addEventListener("click", async () => {
  if (spendBtn.disabled) return;
  spendBtn.disabled = true;
  const msg = document.getElementById("b-msg");
  try {
    const res = await fetch(`${API_BASE}/api/unlock/quick`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ minutes: 5 }),
    });
    const data = await res.json();
    if (!res.ok) {
      msg.textContent = data.error || "Cannot unlock right now.";
      spendBtn.disabled = false;
      return;
    }
    if (safeOriginalUrl) location.href = safeOriginalUrl;
    else location.href = "https://www.google.com";
  } catch {
    msg.textContent = "FocusLock desktop app is offline.";
    spendBtn.disabled = false;
  }
});

document.getElementById("btn-back-study").addEventListener("click", () => {
  location.href = "https://gemini.google.com";
});

refresh();
setInterval(refresh, 1500);
