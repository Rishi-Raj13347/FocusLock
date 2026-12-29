"""100% local Direct Screen & Browser URL Monitor for FocusLock (works even without extension)."""

from __future__ import annotations

import subprocess
import sys
import threading
import time
from typing import Any

IS_WINDOWS = sys.platform == "win32"


class DirectScreenMonitor:
    """Reads the active browser URL via Windows UI Automation and analyzes screen/window state."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._last_url = ""
        self._last_check = 0.0
        self._checking = False

    def get_active_browser_url_async(self, proc_name: str, callback) -> None:
        """Non-blocking fetch of the active Chrome/Edge/Brave address bar URL via UIA."""
        if not IS_WINDOWS:
            return
        p = (proc_name or "").lower()
        if p not in ("chrome.exe", "msedge.exe", "brave.exe"):
            return
        now = time.time()
        with self._lock:
            if self._checking or (now - self._last_check) < 1.8:
                return
            self._checking = True
            self._last_check = now

        def _worker() -> None:
            url = ""
            try:
                ps = (
                    "Add-Type -AssemblyName UIAutomationClient; "
                    "$root = [System.Windows.Automation.AutomationElement]::FocusedElement; "
                    "if ($root) { "
                    "  $win = $root; "
                    "  while ($win -and $win.Current.ControlType.ProgrammaticName -ne 'ControlType.Window') { "
                    "    $win = [System.Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($win); "
                    "  }; "
                    "  if ($win) { "
                    "    $cond = New-Object System.Windows.Automation.PropertyCondition("
                    "      [System.Windows.Automation.AutomationElement]::ControlTypeProperty, "
                    "      [System.Windows.Automation.ControlType]::Edit); "
                    "    $edits = $win.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond); "
                    "    foreach ($e in $edits) { "
                    "      $n = $e.Current.Name; "
                    "      if ($n -match 'Address and search bar|Address|Search or enter web address') { "
                    "        $vp = $e.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern); "
                    "        if ($vp) { Write-Output $vp.Current.Value; break } "
                    "      } "
                    "    } "
                    "  } "
                    "}"
                )
                res = subprocess.run(
                    ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps],
                    capture_output=True,
                    text=True,
                    timeout=5.0,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                )
                url = (res.stdout or "").strip().splitlines()[0].strip() if res.stdout.strip() else ""
            except Exception:
                url = ""
            finally:
                with self._lock:
                    self._checking = False
                    self._last_url = url
                if url:
                    callback(url)

        threading.Thread(target=_worker, daemon=True).start()
