# FocusLock — Local AI Study Accountability App

FocusLock is a 100% local PC study hub built around **Google, YouTube, YouTube Music, and Gemini**. It watches your desk through your webcam on your local GPU (zero cloud uploads), locks out distracting sites/apps, punishes slacking off with Study Debt + mandatory written excuses, and rewards real focus with **unlockable entertainment screen-time tokens** (plus a big **2-hour jackpot reward**).

## Quick Start

1. Double-click **`Launch_FocusLock.bat`** (or run `python app.py`).
   - This opens the **FocusLock Study Hub** standalone window (`http://127.0.0.1:8765`) and the **always-on-top Floating Mini HUD**.
2. Click **Enable Camera** and grant webcam permission.
   - Tip: Look straight at your screen and click **Calibrate Gaze** so head-turn alerts match your exact HP camera angle.
3. Click **Lock In & Start** (try `120m / 2h Jackpot`!). Keep the Study Hub window open behind your study tabs — don't minimize or close it, or the camera guard will flag `Camera Feed Lost`.

## Install the Chrome / Edge Companion Extension (Recommended)

This is what guards **Google, YouTube, YouTube Music, and Gemini**, blocks **YouTube Shorts / distracting sites**, auto-pauses music on breach, and unlocks entertainment sites when you spend earned tokens:

1. Open `chrome://extensions` (or `edge://extensions`)
2. Turn on **Developer mode**
3. Click **Load unpacked**
4. Select: `C:\Users\saatv\.gemini\antigravity\scratch\FocusLock\extension`

## How the Reward & Punishment System Works

- **Earn Tokens:** Stay locked in to earn **1 token every 5 focused minutes** (faster with combo multipliers: `1.25x` at 15m, `1.5x` at 30m, `2.0x` at 60m!).
- **2-Hour Jackpot:** Reach `2:00:00` of focused study to trigger a celebratory bonus of **+30 tokens** (~55–65+ min of guilt-free gaming/YouTube!).
- **Spend Tokens:** Redeem rewards in the **Reward Store** (or right on a blocked site's lock screen) to temporarily unlock blocked entertainment sites. When the timer hits `0:00`, FocusLock automatically re-locks everything!
- **Breaches & Study Debt:**
  - **Left Desk** (+3m debt) · **Phone Detected** (+5m debt) · **Looking Away** (+2m debt) · **Camera Covered/Frozen/Closed** (+5m debt) · **YouTube Shorts / Blocked Site / App** (+2m debt)
  - Alarm siren sounds, voice prompt calls you out, YouTube/YT Music pauses, combo resets to `1.0x`, and an always-on-top **Breach Check-In Lock** forces you to write an honest explanation (anti-gibberish checked!) saved forever to your **Wall of Shame**.
  - On **repeat breaches** (2+ in a session in Punishing mode), you must also type a refocus pledge verbatim.
  - While you owe **Study Debt**, reward redemptions are locked until you pay it off with focused minutes!
- **Bio Breaks:** 1 free 3-minute break per hour (requires typing a short reason; entertainment sites stay locked).
- **Privacy:** Everything — webcam frames, PyTorch CUDA AI inference, SQLite history, and excuse logs — stays 100% on your PC.

## Useful Flags

- `python app.py --no-hud` — Run backend + browser dashboard only
- `python tests/test_core.py` — Run automated backend, economy, API, and anti-cheat tests
