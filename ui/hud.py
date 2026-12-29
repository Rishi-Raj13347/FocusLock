"""Always-on-top CustomTkinter Floating Mini HUD and Breach Accountability Check-In Modal."""

from __future__ import annotations

import logging
import webbrowser
from typing import Callable

import customtkinter as ctk

from backend.accountability import AccountabilityEngine
from backend.config import HTTP_HOST, HTTP_PORT

DASHBOARD_URL = f"http://{HTTP_HOST}:{HTTP_PORT}"


def _fmt_clock(secs: float) -> str:
    s = max(0, int(secs))
    h, rem = divmod(s, 3600)
    m, r = divmod(rem, 60)
    return f"{h:02d}:{m:02d}:{r:02d}"


def _fmt_ms(secs: float) -> str:
    s = max(0, int(secs))
    m, r = divmod(s, 60)
    return f"{m}:{r:02d}"


STATE_COLORS = {
    "IDLE": "#8b94b0",
    "FOCUSED": "#79c496",
    "WARNING": "#e5b562",
    "BREACH": "#e27070",
    "BREAK": "#89b4e5",
    "COMPLETED": "#e07a5f",
}


class FocusFloatingHUD:
    """Tiny draggable always-on-top study pill with automatic desktop Breach Lock popup."""

    def __init__(
        self,
        engine: AccountabilityEngine,
        on_open_dashboard: Callable[[], None] | None = None,
        on_exit: Callable[[], None] | None = None,
    ) -> None:
        self.engine = engine
        self.on_open_dashboard = on_open_dashboard or (lambda: webbrowser.open(DASHBOARD_URL))
        self.on_exit = on_exit

        ctk.set_appearance_mode("dark")
        ctk.set_default_color_theme("dark-blue")

        self.root = ctk.CTk()
        self.root.title("FocusLock HUD")
        self.root.attributes("-topmost", True)
        self.root.resizable(False, False)
        self.root.configure(fg_color="#171925")

        # Position top-right of primary screen
        w, h = 312, 164
        sw = self.root.winfo_screenwidth()
        self.root.geometry(f"{w}x{h}+{sw - w - 18}+18")
        self.root.protocol("WM_DELETE_WINDOW", self._handle_close)

        self._drag_x = 0
        self._drag_y = 0
        self._breach_win: ctk.CTkToplevel | None = None
        self._breach_widgets: dict = {}
        self._active_breach_id: int | None = None
        self._poll_after_id: str | None = None
        self._running = True

        self._build_hud()

    def _build_hud(self) -> None:
        # Colored state accent bar at top
        self.accent_bar = ctk.CTkFrame(self.root, height=3, corner_radius=0, fg_color="#887f74")
        self.accent_bar.pack(fill="x")

        # Header row (draggable)
        head = ctk.CTkFrame(self.root, fg_color="transparent")
        head.pack(fill="x", padx=12, pady=(8, 2))
        head.bind("<ButtonPress-1>", self._start_drag)
        head.bind("<B1-Motion>", self._do_drag)

        self.lbl_state = ctk.CTkLabel(
            head,
            text="● IDLE",
            font=ctk.CTkFont("Segoe UI", 11, "bold"),
            text_color="#94a3b8",
        )
        self.lbl_state.pack(side="left")
        self.lbl_state.bind("<ButtonPress-1>", self._start_drag)
        self.lbl_state.bind("<B1-Motion>", self._do_drag)

        self.lbl_combo = ctk.CTkLabel(
            head,
            text="1.00x",
            font=ctk.CTkFont("Segoe UI", 11, "bold"),
            text_color="#e07a5f",
        )
        self.lbl_combo.pack(side="right")

        # Timer & Wallet row
        mid = ctk.CTkFrame(self.root, fg_color="transparent")
        mid.pack(fill="x", padx=12, pady=(0, 2))

        self.lbl_timer = ctk.CTkLabel(
            mid,
            text="00:00:00",
            font=ctk.CTkFont("Consolas", 26, "bold"),
            text_color="#f1f5f9",
        )
        self.lbl_timer.pack(side="left")

        right_col = ctk.CTkFrame(mid, fg_color="transparent")
        right_col.pack(side="right")

        self.lbl_tokens = ctk.CTkLabel(
            right_col,
            text="0.0t",
            font=ctk.CTkFont("Segoe UI", 12, "bold"),
            text_color="#79c496",
        )
        self.lbl_tokens.pack(anchor="e")

        self.lbl_debt = ctk.CTkLabel(
            right_col,
            text="Debt 0:00",
            font=ctk.CTkFont("Segoe UI", 10, "bold"),
            text_color="#a6aec7",
        )
        self.lbl_debt.pack(anchor="e")

        # 2-hour milestone bar
        self.progress = ctk.CTkProgressBar(self.root, height=8, corner_radius=6, progress_color="#e07a5f", fg_color="#151722")
        self.progress.pack(fill="x", padx=12, pady=(4, 10))
        self.progress.set(0)

        # Quick Study Launch buttons row (unified Dark Clay pills)
        btn_row = ctk.CTkFrame(self.root, fg_color="transparent")
        btn_row.pack(fill="x", padx=12, pady=(0, 10))

        links = [
            ("G", "https://www.google.com"),
            ("YT", "https://www.youtube.com"),
            ("YM", "https://music.youtube.com"),
            ("AI", "https://gemini.google.com"),
        ]
        for label, url in links:
            b = ctk.CTkButton(
                btn_row,
                text=label,
                width=42,
                height=30,
                corner_radius=14,
                fg_color="#262a3d",
                hover_color="#343a54",
                text_color="#eef1f8",
                font=ctk.CTkFont("Segoe UI", 11, "bold"),
                command=lambda u=url: webbrowser.open(u),
            )
            b.pack(side="left", padx=2)

        hub_btn = ctk.CTkButton(
            btn_row,
            text="Open Hub",
            height=30,
            corner_radius=14,
            fg_color="#e07a5f",
            hover_color="#eb8c72",
            text_color="#1b110f",
            font=ctk.CTkFont("Segoe UI", 11, "bold"),
            command=self.on_open_dashboard,
        )
        hub_btn.pack(side="right", fill="x", expand=True, padx=(4, 2))

    def _start_drag(self, event) -> None:
        self._drag_x = event.x
        self._drag_y = event.y

    def _do_drag(self, event) -> None:
        x = self.root.winfo_x() + (event.x - self._drag_x)
        y = self.root.winfo_y() + (event.y - self._drag_y)
        self.root.geometry(f"+{x}+{y}")

    def _handle_close(self) -> None:
        self._running = False
        if self._poll_after_id is not None:
            try:
                self.root.after_cancel(self._poll_after_id)
            except Exception:
                pass
            self._poll_after_id = None
        if self._breach_win and self._breach_win.winfo_exists():
            try:
                self._breach_win.destroy()
            except Exception:
                pass
        try:
            self.root.quit()
            self.root.destroy()
        except Exception:
            pass

    # ---------- Breach Check-In Always-On-Top Popup ----------
    def _ensure_breach_window(self, breach: dict) -> None:
        if self._breach_win and self._breach_win.winfo_exists():
            self._breach_win.attributes("-topmost", True)
            self._breach_win.lift()
            return

        win = ctk.CTkToplevel(self.root)
        win.title("FOCUS BREACH — Explain Yourself")
        win.attributes("-topmost", True)
        win.configure(fg_color="#12070c")
        w, h = 500, 500
        sw = win.winfo_screenwidth()
        sh = win.winfo_screenheight()
        win.geometry(f"{w}x{h}+{(sw - w) // 2}+{(sh - h) // 2}")
        win.resizable(False, False)
        # Prevent casually X-ing out the breach without writing a reason
        win.protocol("WM_DELETE_WINDOW", lambda: None)
        win.after(60, lambda: (win.lift(), win.attributes("-topmost", True)) if win.winfo_exists() else None)

        top_bar = ctk.CTkFrame(win, height=6, fg_color="#ef4444", corner_radius=0)
        top_bar.pack(fill="x")

        ctk.CTkLabel(
            win,
            text="🚨 FOCUS BREACH DETECTED",
            font=ctk.CTkFont("Segoe UI", 12, "bold"),
            text_color="#fca5a5",
        ).pack(pady=(16, 2))

        lbl_title = ctk.CTkLabel(
            win,
            text=breach.get("label", "Focus Breach"),
            font=ctk.CTkFont("Segoe UI", 24, "bold"),
            text_color="#ffffff",
        )
        lbl_title.pack()

        lbl_stats = ctk.CTkLabel(
            win,
            text="",
            font=ctk.CTkFont("Segoe UI", 12, "bold"),
            text_color="#fde68a",
        )
        lbl_stats.pack(pady=(4, 6))

        lbl_cam = ctk.CTkLabel(
            win,
            text="",
            font=ctk.CTkFont("Segoe UI", 11),
            text_color="#fca5a5",
        )
        lbl_cam.pack(pady=(0, 8))

        ctk.CTkLabel(
            win,
            text="Write why you left / got distracted (saved to Wall of Shame):",
            font=ctk.CTkFont("Segoe UI", 12),
            text_color="#e2e8f0",
        ).pack(anchor="w", padx=24)

        txt_reason = ctk.CTkTextbox(win, height=80, fg_color="#0b101d", border_width=1, border_color="#ef4444")
        txt_reason.pack(fill="x", padx=24, pady=(4, 8))

        pledge_frame = ctk.CTkFrame(win, fg_color="transparent")
        lbl_pledge = ctk.CTkLabel(
            pledge_frame,
            text="",
            font=ctk.CTkFont("Segoe UI", 11, "bold"),
            text_color="#fbbf24",
            wraplength=440,
            justify="left",
        )
        lbl_pledge.pack(anchor="w")
        ent_pledge = ctk.CTkEntry(pledge_frame, placeholder_text="Type the pledge phrase exactly...")
        ent_pledge.pack(fill="x", pady=(4, 0))

        lbl_err = ctk.CTkLabel(
            win,
            text="",
            font=ctk.CTkFont("Segoe UI", 11, "bold"),
            text_color="#f87171",
            wraplength=450,
        )
        lbl_err.pack(pady=(4, 2))

        def _submit() -> None:
            reason = txt_reason.get("1.0", "end").strip()
            pledge = ent_pledge.get().strip()
            ok, err, _ = self.engine.resolve_breach(reason, pledge)
            if not ok:
                lbl_err.configure(text=err)
            else:
                lbl_err.configure(text="")

        btn_submit = ctk.CTkButton(
            win,
            text="Submit Excuse & Lock Back In",
            height=40,
            fg_color="#dc2626",
            hover_color="#b91c1c",
            font=ctk.CTkFont("Segoe UI", 13, "bold"),
            command=_submit,
        )
        btn_submit.pack(fill="x", padx=24, pady=(8, 16))

        self._breach_win = win
        self._active_breach_id = breach.get("id")
        self._breach_widgets = {
            "title": lbl_title,
            "stats": lbl_stats,
            "cam": lbl_cam,
            "pledge_frame": pledge_frame,
            "pledge_label": lbl_pledge,
            "pledge_shown": False,
            "btn": btn_submit,
            "err": lbl_err,
        }

    def _update_breach_window(self, snap: dict) -> None:
        breach = snap.get("breach")
        if snap.get("state") == "BREACH" and breach:
            self._ensure_breach_window(breach)
            w = self._breach_widgets
            w["title"].configure(text=breach.get("label", "Focus Breach"))
            w["stats"].configure(
                text=(
                    f"Away: {_fmt_ms(breach.get('away_seconds', 0))}  |  "
                    f"Debt +{breach.get('debt_minutes', 0)}m  |  "
                    f"Tokens -{breach.get('token_penalty', 0)}  |  Combo RESET"
                )
            )
            cam = snap.get("camera", {})
            if cam.get("connected") and (not cam.get("person") or cam.get("camera_blocked")):
                w["cam"].configure(text="⚠ Sit back down in front of your camera to unlock!", text_color="#fca5a5")
            else:
                w["cam"].configure(text="✓ You are visible at your desk. Complete check-in below.", text_color="#34d399")

            want_pledge = bool(breach.get("require_pledge"))
            if want_pledge and not w.get("pledge_shown"):
                w["pledge_frame"].pack(fill="x", padx=24, pady=(0, 4), before=w["err"])
                w["pledge_shown"] = True
            elif not want_pledge and w.get("pledge_shown"):
                w["pledge_frame"].pack_forget()
                w["pledge_shown"] = False
            if want_pledge:
                w["pledge_label"].configure(text=f"Repeat breach! Type verbatim:\n{breach.get('pledge_phrase', '')}")

            cd = int(breach.get("cooldown_remaining", 0) + 0.99)
            if cd > 0:
                w["btn"].configure(state="disabled", text=f"Refocus cooldown... ({cd}s)")
            else:
                w["btn"].configure(state="normal", text="Submit Excuse & Lock Back In")
        else:
            if self._breach_win and self._breach_win.winfo_exists():
                try:
                    self._breach_win.grab_release()
                except Exception:
                    pass
                self._breach_win.destroy()
                self._breach_win = None
                self._breach_widgets = {}
                self._active_breach_id = None

    def _poll(self) -> None:
        if not self._running:
            return
        try:
            snap = self.engine.get_cached_snapshot()
            st = snap.get("state", "IDLE")
            color = STATE_COLORS.get(st, "#64748b")
            self.accent_bar.configure(fg_color=color)

            label_map = {
                "FOCUSED": "● LOCKED IN",
                "WARNING": f"▲ {snap.get('warning', {}).get('label', 'WARNING')}",
                "BREACH": "🚨 BREACH!",
                "BREAK": "☕ BREAK",
                "COMPLETED": "🏆 DONE",
                "IDLE": "● IDLE",
            }
            self.lbl_state.configure(text=label_map.get(st, st), text_color=color)
            self.lbl_combo.configure(text=f"{snap.get('combo_multiplier', 1.0):.2f}x")

            if st == "BREAK" and snap.get("unlock", {}).get("active"):
                self.lbl_timer.configure(text=_fmt_ms(snap["unlock"]["remaining_seconds"]))
            else:
                self.lbl_timer.configure(text=_fmt_clock(snap.get("focused_seconds", 0)))

            wallet = snap.get("wallet", {})
            self.lbl_tokens.configure(text=f"{wallet.get('tokens_display', 0.0):.1f}t")
            debt = float(wallet.get("debt_seconds", 0.0))
            if debt > 1:
                self.lbl_debt.configure(text=f"DEBT {_fmt_ms(debt)}", text_color="#f87171")
            else:
                self.lbl_debt.configure(text="Debt 0:00", text_color="#64748b")

            self.progress.set(float(snap.get("milestone_progress", 0.0)))
            self._update_breach_window(snap)
        except Exception:
            logging.getLogger(__name__).exception("HUD poll error")
        if self._running:
            self._poll_after_id = self.root.after(250, self._poll)

    def run(self) -> None:
        self._poll()
        self.root.mainloop()
