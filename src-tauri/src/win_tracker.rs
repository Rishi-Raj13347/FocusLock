use crate::models::ActiveWindowInfo;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

#[cfg(windows)]
pub fn get_active_window_info() -> ActiveWindowInfo {
    use std::path::Path;
    use windows::core::PWSTR;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.0.is_null() {
            return ActiveWindowInfo {
                title: String::new(),
                process: String::new(),
            };
        }

        let len = GetWindowTextLengthW(hwnd);
        let title = if len > 0 {
            let mut buf = vec![0u16; (len + 1) as usize];
            let copied = GetWindowTextW(hwnd, &mut buf);
            String::from_utf16_lossy(&buf[..copied.max(0) as usize]).trim().to_string()
        } else {
            String::new()
        };

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));

        let mut process = String::new();
        if pid != 0 {
            if let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                let mut buf = vec![0u16; 1024];
                let mut size = buf.len() as u32;
                let ok = QueryFullProcessImageNameW(
                    handle,
                    PROCESS_NAME_WIN32,
                    PWSTR(buf.as_mut_ptr()),
                    &mut size,
                )
                .is_ok();
                let _ = CloseHandle(handle);
                if ok && size > 0 {
                    let full = String::from_utf16_lossy(&buf[..size as usize]);
                    process = Path::new(&full)
                        .file_name()
                        .map(|n| n.to_string_lossy().to_lowercase())
                        .unwrap_or_default();
                }
            }
        }

        ActiveWindowInfo { title, process }
    }
}

#[cfg(not(windows))]
pub fn get_active_window_info() -> ActiveWindowInfo {
    ActiveWindowInfo {
        title: String::new(),
        process: String::new(),
    }
}

fn is_study_browser_title(title: &str) -> bool {
    ["focuslock", "gemini", "youtube music", "google", "docs", "scholar", "localhost"]
        .iter()
        .any(|k| title.contains(k))
}

pub fn check_blocked_app(info: &ActiveWindowInfo, blocked_apps: &[String]) -> Option<String> {
    let proc_name = info.process.to_lowercase();
    let title = info.title.to_lowercase();
    if proc_name.is_empty() && title.is_empty() {
        return None;
    }

    for app in blocked_apps {
        let target = app.trim().to_lowercase();
        if target.is_empty() {
            continue;
        }
        let stem = target.strip_suffix(".exe").unwrap_or(&target);
        if proc_name == target || (!stem.is_empty() && proc_name == stem) {
            return Some(app.clone());
        }
        if stem.len() >= 5
            && title.contains(stem)
            && !is_study_browser_title(&title)
            && !matches!(
                proc_name.as_str(),
                "chrome.exe" | "msedge.exe" | "firefox.exe" | "brave.exe" | "code.exe" | "focuslock.exe"
            )
        {
            return Some(app.clone());
        }
    }

    // Anti-tamper guard
    if matches!(
        proc_name.as_str(),
        "taskmgr.exe" | "processhacker.exe" | "systeminformer.exe"
    ) {
        return Some("Task Manager (anti-bypass)".into());
    }

    // Fallback distraction title check when Chrome/Edge extension is disconnected
    if matches!(
        proc_name.as_str(),
        "chrome.exe" | "msedge.exe" | "firefox.exe" | "brave.exe"
    ) && !is_study_browser_title(&title)
    {
        for kw in [
            "youtube shorts",
            "#shorts",
            "whatsapp web",
            "instagram",
            "tiktok",
            "netflix",
            "twitch",
            "discord",
        ] {
            if title.contains(kw) {
                return Some(kw.into());
            }
        }
    }

    None
}

pub struct AlarmController {
    running: Arc<AtomicBool>,
}

impl AlarmController {
    pub fn new() -> Self {
        Self {
            running: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn start(&self, enabled: bool) {
        if !enabled || self.running.swap(true, Ordering::SeqCst) {
            return;
        }
        let running = self.running.clone();
        std::thread::spawn(move || {
            #[cfg(windows)]
            {
                while running.load(Ordering::SeqCst) {
                    let _ = std::process::Command::new("powershell")
                        .args([
                            "-NoProfile",
                            "-WindowStyle",
                            "Hidden",
                            "-Command",
                            "[console]::beep(980,180); Start-Sleep -Milliseconds 90; [console]::beep(740,180)",
                        ])
                        .output();
                    std::thread::sleep(Duration::from_millis(900));
                }
            }
            #[cfg(not(windows))]
            {
                while running.load(Ordering::SeqCst) {
                    std::thread::sleep(Duration::from_millis(500));
                }
            }
        });
    }

    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
    }

    pub fn speak(&self, text: &str, enabled: bool) {
        if !enabled {
            return;
        }
        let msg = text.replace('\'', " ");
        #[cfg(windows)]
        std::thread::spawn(move || {
            let cmd = format!(
                "Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).Speak('{msg}')"
            );
            let _ = std::process::Command::new("powershell")
                .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &cmd])
                .output();
        });
    }
}
