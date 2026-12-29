/* FocusLock MV3 Service Worker — syncs active tab & enforces site locks with local server */

const API_BASE = "http://127.0.0.1:8765";
let lastState = null;
let lastMediaCmdId = 0;

function extractDomain(urlStr) {
  try {
    const clean = String(urlStr || "").replace(/^view-source:/i, "");
    const u = new URL(clean);
    return u.hostname.toLowerCase().replace(/^www\./, "").replace(/\.+$/, "");
  } catch {
    return "";
  }
}

function isDistractingDomain(domain, blockedDomains) {
  if (!domain) return false;
  return (blockedDomains || []).some((entry) => {
    const d = entry.toLowerCase().trim().replace(/^www\./, "").replace(/\.+$/, "");
    return d && (domain === d || domain.endsWith("." + d));
  });
}

function isYouTubeShorts(urlStr) {
  try {
    const clean = String(urlStr || "").replace(/^view-source:/i, "");
    const u = new URL(clean);
    const host = u.hostname.toLowerCase().replace(/\.+$/, "");
    return (host === "youtube.com" || host.endsWith(".youtube.com")) && u.pathname.startsWith("/shorts");
  } catch {
    return false;
  }
}

async function syncOnce() {
  let tab = null;
  try {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    tab = tabs && tabs[0];
  } catch {}

  const url = tab?.url || "";
  const title = tab?.title || "";
  const domain = extractDomain(url);
  const rules = lastState?.extension_rules || {};
  const blockedDomains = rules.blocked_domains || [];
  const isShorts = isYouTubeShorts(url);
  const isBlockedSite = isDistractingDomain(domain, blockedDomains);

  // Don't double-flag our own extension pages or dashboard
  const isInternal = url.startsWith("chrome://") || url.startsWith("edge://") || url.startsWith("chrome-extension://") || url.startsWith(API_BASE);
  const shouldLock = Boolean(rules.sites_locked) && !isInternal;

  let pageText = "";
  if (tab && tab.id && shouldLock && !isInternal) {
    try {
      const ctx = await chrome.tabs.sendMessage(tab.id, { type: "GET_PAGE_CONTEXT" });
      if (ctx && ctx.page_text) pageText = String(ctx.page_text).slice(0, 1200);
    } catch {}
  }

  const report = {
    url: isInternal ? "" : url,
    title: isInternal ? "" : title,
    domain: isInternal ? "" : domain,
    page_text: isInternal ? "" : pageText,
    is_distracting: shouldLock && isBlockedSite,
    is_shorts: shouldLock && Boolean(rules.block_youtube_shorts) && isShorts,
  };

  try {
    const res = await fetch(`${API_BASE}/api/extension/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
    });
    if (!res.ok) return;
    const snap = await res.json();
    lastState = snap;
    await chrome.storage.local.set({ focuslock_state: snap, focuslock_online: true });

    const newRules = snap.extension_rules || {};
    const lockActive = Boolean(newRules.sites_locked);

    // Enforce redirect to blocked.html for distracting domains, Shorts, or non-study content during focus
    if (tab && tab.id && lockActive && !isInternal) {
      const blockedNow = isDistractingDomain(domain, newRules.blocked_domains || []);
      const shortsNow = Boolean(newRules.block_youtube_shorts) && isShorts;
      const contentBlocked = Boolean(newRules.content_blocked);
      if (blockedNow || shortsNow || contentBlocked) {
        const label = shortsNow ? "YouTube Shorts" : (contentBlocked ? `${domain} (Not study-related)` : domain);
        const target = chrome.runtime.getURL(
          `blocked.html?domain=${encodeURIComponent(label)}&url=${encodeURIComponent(url)}`
        );
        chrome.tabs.update(tab.id, { url: target }).catch(() => {});
      }
    }

    // Broadcast live state & Focus Tube rules to content scripts
    const mc = snap.media_command;
    const sendMedia = mc && mc.id !== lastMediaCmdId;
    if (sendMedia) lastMediaCmdId = mc.id;

    const allTabs = await chrome.tabs.query({});
    for (const t of allTabs) {
      if (!t.id || !t.url || t.url.startsWith("chrome://") || t.url.startsWith("edge://")) continue;
      chrome.tabs.sendMessage(t.id, {
        type: "FOCUSLOCK_SYNC",
        state: snap,
        mediaCommand: sendMedia ? mc.action : null,
      }).catch(() => {});
    }
  } catch {
    await chrome.storage.local.set({ focuslock_online: false });
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "RESOLVE_BREACH") {
    fetch(`${API_BASE}/api/breach/resolve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: msg.reason, pledge_text: msg.pledge_text || "" }),
    })
      .then(async (r) => sendResponse({ ok: r.ok, data: await r.json() }))
      .catch(() => sendResponse({ ok: false, data: { error: "FocusLock server offline." } }));
    return true;
  }
  if (msg?.type === "GET_STATE") {
    sendResponse({ state: lastState });
    return false;
  }
});

// Fast heartbeat loop (1.2s) + MV3 alarm wakeups so SW suspension never stops blocking
if (chrome.alarms) {
  chrome.alarms.create("focuslock_sync", { periodInMinutes: 0.5 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "focuslock_sync") syncOnce();
  });
}
setInterval(syncOnce, 1200);
syncOnce();
