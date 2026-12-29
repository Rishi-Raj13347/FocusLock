/* FocusLock content script: Focus Tube filter, Shorts block, YT/YTM auto-pause, Breach & Unlock overlays */

(() => {
  if (window.__focusLockInjected) return;
  window.__focusLockInjected = true;

  const isLocalDashboard = location.hostname === "127.0.0.1" && location.port === "8765";
  const isYouTube = location.hostname.includes("youtube.com");
  const isYTMusic = location.hostname === "music.youtube.com";

  let autoPausedVideo = false;
  let lastState = null;

  // ---------- Focus Tube CSS Injection ----------
  function ensureFocusTubeStyle(rules) {
    const id = "focuslock-youtube-style";
    let el = document.getElementById(id);
    if (!isYouTube || isYTMusic || !rules?.sites_locked) {
      if (el) el.remove();
      return;
    }
    const parts = [];
    if (rules.block_youtube_shorts) {
      parts.push(`
        ytd-rich-shelf-renderer[is-shorts],
        ytd-reel-shelf-renderer,
        a[title="Shorts"],
        ytd-guide-entry-renderer:has(a[title="Shorts"]),
        ytd-mini-guide-entry-renderer[aria-label="Shorts"] {
          display: none !important;
        }
      `);
    }
    if (rules.focus_tube_hide_feed) {
      parts.push(`
        ytd-browse[page-subtype="home"] ytd-rich-grid-renderer,
        ytd-browse[page-subtype="home"] #primary {
          opacity: 0.04 !important;
          pointer-events: none !important;
        }
      `);
    }
    if (rules.focus_tube_hide_sidebar) {
      parts.push(`
        #secondary #related,
        ytd-watch-next-secondary-results-renderer {
          display: none !important;
        }
      `);
    }
    if (!el) {
      el = document.createElement("style");
      el.id = id;
      document.documentElement.appendChild(el);
    }
    el.textContent = parts.join("\n");
  }

  // ---------- Auto-Pause / Resume YouTube & YouTube Music ----------
  function handleMediaCommand(action) {
    if (!isYouTube && !isYTMusic) return;
    const mediaEls = document.querySelectorAll("video, audio");
    if (action === "pause") {
      mediaEls.forEach((m) => {
        if (!m.paused) {
          m.pause();
          autoPausedVideo = true;
        }
      });
    } else if (action === "resume" && autoPausedVideo) {
      autoPausedVideo = false;
      mediaEls.forEach((m) => {
        m.play().catch(() => {});
      });
    }
  }

  // ---------- Floating Break Unlock Countdown Pill ----------
  function updateBreakPill(snap) {
    const id = "focuslock-break-pill";
    let pill = document.getElementById(id);
    if (isLocalDashboard || !snap?.unlock?.active) {
      if (pill) pill.remove();
      return;
    }
    if (!pill) {
      pill = document.createElement("div");
      pill.id = id;
      pill.style.cssText = `
        position: fixed; top: 14px; right: 14px; z-index: 2147483645;
        background: rgba(6, 182, 212, 0.92); color: #04101a;
        padding: 7px 14px; border-radius: 999px;
        font: 700 13px/1.2 "Segoe UI", system-ui, sans-serif;
        box-shadow: 0 8px 28px rgba(0,0,0,0.45);
        pointer-events: none;
      `;
      document.documentElement.appendChild(pill);
    }
    const rem = Math.max(0, Math.floor(snap.unlock.remaining_seconds || 0));
    const m = Math.floor(rem / 60);
    const s = String(rem % 60).padStart(2, "0");
    pill.textContent = `☕ ${snap.unlock.reward_title || "Break"}: ${m}:${s} left`;
  }

  // ---------- In-Tab Breach Accountability Overlay ----------
  function updateBreachOverlay(snap) {
    const id = "focuslock-breach-overlay";
    let ov = document.getElementById(id);
    if (isLocalDashboard || snap?.state !== "BREACH" || !snap.breach) {
      if (ov) ov.remove();
      return;
    }
    const b = snap.breach;
    if (!ov) {
      ov = document.createElement("div");
      ov.id = id;
      ov.style.cssText = `
        position: fixed; inset: 0; z-index: 2147483647;
        background: radial-gradient(circle, rgba(153,27,27,0.92), rgba(7,6,12,0.98));
        display: flex; align-items: center; justify-content: center;
        font-family: "Segoe UI", system-ui, sans-serif; color: #f8fafc;
        padding: 20px;
      `;
      ov.innerHTML = `
        <div style="width:100%;max-width:480px;background:#0e1220;border:2px solid #ef4444;border-radius:18px;padding:24px;box-shadow:0 24px 80px rgba(0,0,0,0.8);">
          <div style="color:#fca5a5;font-size:12px;font-weight:900;letter-spacing:1.4px;">🚨 FOCUSLOCK BREACH</div>
          <h2 id="fl-b-title" style="margin:6px 0 4px;font-size:26px;color:#fff;"></h2>
          <div id="fl-b-stats" style="font-size:13px;color:#fde68a;margin-bottom:14px;font-weight:700;"></div>
          <label style="font-size:12px;color:#cbd5e1;display:block;margin-bottom:6px;">Write why you left / got distracted (saved to Wall of Shame):</label>
          <textarea id="fl-b-reason" rows="3" style="width:100%;box-sizing:border-box;border-radius:10px;border:1px solid #ef4444;background:#070a14;color:#fff;padding:10px;font-size:13px;resize:none;" placeholder="Explain honestly why you lost focus..."></textarea>
          <div id="fl-b-pledge-wrap" style="display:none;margin-top:10px;">
            <div id="fl-b-pledge-txt" style="font-size:12px;color:#fbbf24;background:rgba(245,158,11,0.12);padding:8px;border-radius:8px;margin-bottom:6px;user-select:none;"></div>
            <input id="fl-b-pledge" style="width:100%;box-sizing:border-box;border-radius:8px;border:1px solid #f59e0b;background:#070a14;color:#fff;padding:8px;font-size:13px;" placeholder="Type pledge phrase verbatim..." />
          </div>
          <div id="fl-b-err" style="color:#fca5a5;font-size:12px;min-height:18px;margin-top:8px;font-weight:700;"></div>
          <button id="fl-b-submit" style="width:100%;margin-top:8px;padding:12px;border:none;border-radius:10px;background:#dc2626;color:#fff;font-size:14px;font-weight:800;cursor:pointer;">Submit Excuse & Lock Back In</button>
        </div>
      `;
      document.documentElement.appendChild(ov);
      ov.querySelector("#fl-b-submit").addEventListener("click", () => {
        const reason = ov.querySelector("#fl-b-reason").value;
        const pledge = ov.querySelector("#fl-b-pledge").value;
        chrome.runtime.sendMessage({ type: "RESOLVE_BREACH", reason, pledge_text: pledge }, (resp) => {
          if (!resp?.ok) {
            ov.querySelector("#fl-b-err").textContent = resp?.data?.error || "Could not unlock.";
          }
        });
      });
    }
    ov.querySelector("#fl-b-title").textContent = b.label || "Focus Breach";
    ov.querySelector("#fl-b-stats").textContent = `Away: ${Math.floor(b.away_seconds || 0)}s · Debt +${b.debt_minutes || 0}m · Tokens -${b.token_penalty || 0}`;
    const pWrap = ov.querySelector("#fl-b-pledge-wrap");
    if (b.require_pledge) {
      pWrap.style.display = "block";
      ov.querySelector("#fl-b-pledge-txt").textContent = `Repeat breach! Type verbatim: ${b.pledge_phrase}`;
    } else {
      pWrap.style.display = "none";
    }
    const cd = Math.ceil(b.cooldown_remaining || 0);
    const btn = ov.querySelector("#fl-b-submit");
    btn.disabled = cd > 0;
    btn.textContent = cd > 0 ? `Refocus cooldown (${cd}s)...` : "Submit Excuse & Lock Back In";
  }

  function extractPageContext() {
    try {
      const parts = [document.title || ""];
      const meta = document.querySelector('meta[name="description"]');
      if (meta && meta.content) parts.push(meta.content);
      const headings = document.querySelectorAll("h1, h2, ytd-watch-metadata #title, #channel-name #text");
      for (let i = 0; i < Math.min(headings.length, 6); i++) {
        const t = (headings[i].innerText || "").trim();
        if (t) parts.push(t);
      }
      const bodyTxt = (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 700);
      if (bodyTxt) parts.push(bodyTxt);
      return parts.join(" | ").slice(0, 1200);
    } catch {
      return document.title || "";
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === "GET_PAGE_CONTEXT") {
      sendResponse({ page_text: extractPageContext() });
      return false;
    }
    if (msg?.type === "FOCUSLOCK_SYNC") {
      lastState = msg.state;
      ensureFocusTubeStyle(lastState?.extension_rules);
      updateBreakPill(lastState);
      updateBreachOverlay(lastState);
      if (msg.mediaCommand) handleMediaCommand(msg.mediaCommand);
    }
  });
})();
