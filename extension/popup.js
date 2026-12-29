const API_BASE = "http://127.0.0.1:8765";

function fmtClock(s) {
  s = Math.max(0, Math.floor(s || 0));
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
function fmtMS(s) {
  s = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

async function load() {
  try {
    const res = await fetch(`${API_BASE}/api/state`);
    const s = await res.json();
    document.getElementById("p-state").textContent = s.state === "FOCUSED" ? "LOCKED IN" : s.state;
    document.getElementById("p-timer").textContent = fmtClock(s.focused_seconds);
    document.getElementById("p-tokens").textContent = (s.wallet?.tokens_display ?? 0).toFixed(1);
    document.getElementById("p-debt").textContent = fmtMS(s.wallet?.debt_seconds ?? 0);
    document.getElementById("p-combo").textContent = `${(s.combo_multiplier || 1).toFixed(2)}x`;
  } catch {
    document.getElementById("p-state").textContent = "Desktop app offline";
  }
}

load();
setInterval(load, 1500);
