"""Windows active-window tracker, alarm buzzer, and TTS voice prompts (zero external deps)."""

from __future__ import annotations

import ctypes
import ctypes.wintypes as wt
import os
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

IS_WINDOWS = sys.platform == "win32"

if IS_WINDOWS:
    import winsound

    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    PROCESS_QUERY_LIMITED_INFORMATION = 0x1000

    # Explicit 64-bit Win32 signatures to prevent HWND/HANDLE truncation and OverflowError
    user32.GetForegroundWindow.argtypes = []
    user32.GetForegroundWindow.restype = wt.HWND
    user32.GetWindowTextLengthW.argtypes = [wt.HWND]
    user32.GetWindowTextLengthW.restype = ctypes.c_int
    user32.GetWindowTextW.argtypes = [wt.HWND, wt.LPWSTR, ctypes.c_int]
    user32.GetWindowTextW.restype = ctypes.c_int
    user32.GetWindowThreadProcessId.argtypes = [wt.HWND, ctypes.POINTER(wt.DWORD)]
    user32.GetWindowThreadProcessId.restype = wt.DWORD

    kernel32.OpenProcess.argtypes = [wt.DWORD, wt.BOOL, wt.DWORD]
    kernel32.OpenProcess.restype = wt.HANDLE
    kernel32.QueryFullProcessImageNameW.argtypes = [wt.HANDLE, wt.DWORD, wt.LPWSTR, ctypes.POINTER(wt.DWORD)]
    kernel32.QueryFullProcessImageNameW.restype = wt.BOOL
    kernel32.CloseHandle.argtypes = [wt.HANDLE]
    kernel32.CloseHandle.restype = wt.BOOL


def get_active_window_info() -> dict[str, str]:
    """Return foreground window title and process executable name on Windows."""
    if not IS_WINDOWS:
        return {"title": "", "process": ""}
    try:
        hwnd = user32.GetForegroundWindow()
        if not hwnd:
            return {"title": "", "process": ""}

        length = user32.GetWindowTextLengthW(hwnd)
        title_buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, title_buf, length + 1)
        title = title_buf.value.strip()

        pid = wt.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        proc_name = ""
        if pid.value:
            handle = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, pid.value)
            if handle:
                try:
                    size = wt.DWORD(1024)
                    path_buf = ctypes.create_unicode_buffer(1024)
                    if kernel32.QueryFullProcessImageNameW(handle, 0, path_buf, ctypes.byref(size)):
                        proc_name = Path(path_buf.value).name.lower()
                finally:
                    kernel32.CloseHandle(handle)
        return {"title": title, "process": proc_name}
    except Exception:
        return {"title": "", "process": ""}


def check_blocked_app(info: dict[str, str], blocked_apps: list[str]) -> str | None:
    """Return matching blocked app name if the active window is a distraction app."""
    proc = (info.get("process") or "").lower()
    title = (info.get("title") or "").lower()
    if not proc and not title:
        return None
    for app in blocked_apps:
        target = app.strip().lower()
        if not target:
            continue
        stem = target[:-4] if target.endswith(".exe") else target
        if proc == target or (stem and stem == proc):
            return app
        # Catch common standalone game/social windows when exe differs
        if len(stem) >= 5 and stem in title and not _is_study_browser_title(title):
            if proc not in ("chrome.exe", "msedge.exe", "firefox.exe", "brave.exe", "code.exe"):
                return app
    # Anti-tamper: trying to open Task Manager / process killers during a study lock
    if proc in ("taskmgr.exe", "processhacker.exe", "systeminformer.exe"):
        return "Task Manager (anti-bypass)"
    # Desktop fallback for obvious distraction browser titles if extension is not connected
    if proc in ("chrome.exe", "msedge.exe", "firefox.exe", "brave.exe") and not _is_study_browser_title(title):
        for kw in ("youtube shorts", "#shorts", "whatsapp web", "instagram", "tiktok", "netflix", "twitch", "discord"):
            if kw in title:
                return kw
    return None


def _is_study_browser_title(title: str) -> bool:
    return any(k in title for k in ("focuslock", "gemini", "youtube music", "google", "docs", "scholar"))


class AlarmController:
    """Non-blocking Windows alarm loop + SAPI text-to-speech callouts."""

    def __init__(self) -> None:
        self._stop_event = threading.Event()
        self._alarm_thread: threading.Thread | None = None
        self._last_tts = 0.0
        self._lock = threading.Lock()

    def start_alarm(self, enabled: bool = True) -> None:
        if not IS_WINDOWS or not enabled:
            return
        with self._lock:
            if self._alarm_thread and self._alarm_thread.is_alive() and not self._stop_event.is_set():
                return
            stop_ev = threading.Event()
            self._stop_event = stop_ev
            self._alarm_thread = threading.Thread(target=self._beep_loop, args=(stop_ev,), daemon=True)
            self._alarm_thread.start()

    def stop_alarm(self) -> None:
        with self._lock:
            self._stop_event.set()

    def _beep_loop(self, stop_ev: threading.Event) -> None:
        pattern = [(1040, 190), (820, 190), (1180, 260)]
        while not stop_ev.is_set():
            for freq, dur in pattern:
                if stop_ev.is_set():
                    return
                try:
                    winsound.Beep(freq, dur)
                except Exception:
                    return
            stop_ev.wait(0.55)

    def play_chime(self, kind: str = "warning") -> None:
        if not IS_WINDOWS:
            return

        def _run() -> None:
            try:
                if kind == "warning":
                    winsound.Beep(660, 140)
                elif kind == "reward":
                    for f, d in ((523, 100), (659, 100), (784, 120), (1046, 220)):
                        winsound.Beep(f, d)
                elif kind == "lock_back":
                    winsound.Beep(740, 90)
                    winsound.Beep(988, 130)
            except Exception:
                pass

        threading.Thread(target=_run, daemon=True).start()

    def speak(self, text: str, enabled: bool = True, min_interval: float = 12.0) -> None:
        if not IS_WINDOWS or not enabled:
            return
        now = time.time()
        if now - self._last_tts < min_interval:
            return
        self._last_tts = now
        safe_text = "".join(ch for ch in text if ch.isprintable()).strip()[:220]
        if not safe_text:
            return

        def _run() -> None:
            try:
                env = os.environ.copy()
                env["FOCUSLOCK_TTS_TEXT"] = safe_text
                ps_cmd = (
                    "Add-Type -AssemblyName System.Speech; "
                    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
                    "$s.Rate = 1; "
                    "$s.Speak($env:FOCUSLOCK_TTS_TEXT)"
                )
                subprocess.Popen(
                    ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps_cmd],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    env=env,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
            except Exception:
                pass

        threading.Thread(target=_run, daemon=True).start()


def send_media_play_pause() -> None:
    """Optional media key helper; browser extension handles YouTube/YT Music cleanly without toggling wrong apps."""
    if not IS_WINDOWS:
        return
    try:
        VK_MEDIA_PLAY_PAUSE = 0xB3
        KEYEVENTF_KEYUP = 0x0002
        user32.keybd_event(VK_MEDIA_PLAY_PAUSE, 0, 0, 0)
        user32.keybd_event(VK_MEDIA_PLAY_PAUSE, 0, KEYEVENTF_KEYUP, 0)
    except Exception:
        pass
