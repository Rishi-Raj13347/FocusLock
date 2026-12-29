"""FocusLock Desktop Launcher — starts local backend, Study Hub app window, and floating HUD."""

from __future__ import annotations

import ctypes
import faulthandler
import logging
from logging.handlers import RotatingFileHandler
import shutil
import subprocess
import sys
import time
import webbrowser
from pathlib import Path

from backend.accountability import AccountabilityEngine
from backend.ai_vision import LocalVisionEngine
from backend.config import DATA_DIR, HTTP_HOST, HTTP_PORT, WS_HOST, WS_PORT
from backend.db import FocusDB
from backend.server import FocusServer
from ui.hud import FocusFloatingHUD


def _acquire_single_instance_mutex():
    """Prevent duplicate FocusLock instances from colliding on ports/SQLite."""
    if sys.platform != "win32":
        return None
    kernel32 = ctypes.windll.kernel32
    kernel32.CreateMutexW.argtypes = [ctypes.c_void_p, ctypes.c_bool, ctypes.c_wchar_p]
    kernel32.CreateMutexW.restype = ctypes.c_void_p
    handle = kernel32.CreateMutexW(None, False, "Local\\FocusLockStudyGuardMutex")
    if handle and kernel32.GetLastError() == 183:  # ERROR_ALREADY_EXISTS
        return False
    return handle


def _find_chromium_app_exe() -> str | None:
    """Find Chrome or Edge to launch the Study Hub as a standalone app window (no tab throttling)."""
    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    ]
    for c in candidates:
        if Path(c).exists():
            return c
    return shutil.which("chrome") or shutil.which("msedge")


def open_study_hub() -> None:
    url = f"http://{HTTP_HOST}:{HTTP_PORT}"
    exe = _find_chromium_app_exe()
    if exe:
        profile_dir = DATA_DIR / "chrome_app_profile"
        profile_dir.mkdir(parents=True, exist_ok=True)
        flags = [
            exe,
            f"--app={url}",
            f"--user-data-dir={profile_dir}",
            "--no-first-run",
            "--no-default-browser-check",
            "--window-size=1280,820",
            "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding",
            "--disable-backgrounding-occluded-windows",
        ]
        try:
            subprocess.Popen(flags, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return
        except Exception:
            pass
    webbrowser.open(url)


def main() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    log_path = DATA_DIR / "focuslock.log"
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(message)s",
        handlers=[RotatingFileHandler(log_path, maxBytes=1_000_000, backupCount=2, encoding="utf-8")],
    )
    try:
        faulthandler.enable(file=open(DATA_DIR / "crash_trace.log", "a", encoding="utf-8"))
    except Exception:
        pass

    mutex = _acquire_single_instance_mutex()
    if mutex is False:
        print("[FocusLock] Another instance is already running — opening Study Hub.")
        open_study_hub()
        return

    no_hud = "--no-hud" in sys.argv
    no_browser = "--no-browser" in sys.argv

    db = FocusDB()
    engine = AccountabilityEngine(db)
    vision = LocalVisionEngine()
    server = FocusServer(
        db=db,
        engine=engine,
        vision=vision,
        http_host=HTTP_HOST,
        http_port=HTTP_PORT,
        ws_host=WS_HOST,
        ws_port=WS_PORT,
    )
    server.start(load_vision=True)

    print(f"[FocusLock] Dashboard : http://{HTTP_HOST}:{HTTP_PORT}")
    print(f"[FocusLock] WebSocket : ws://{WS_HOST}:{WS_PORT}")
    print("[FocusLock] Local AI  : Loading PyTorch CUDA models in background...")

    if not no_browser:
        open_study_hub()

    try:
        if no_hud:
            print("[FocusLock] Running headless (Ctrl+C to stop)...")
            while True:
                time.sleep(1.0)
        else:
            hud = FocusFloatingHUD(engine=engine, on_open_dashboard=open_study_hub, on_exit=server.stop)
            hud.run()
    except KeyboardInterrupt:
        pass
    finally:
        server.stop()
        db.close()
        import os
        os._exit(0)


if __name__ == "__main__":
    main()
