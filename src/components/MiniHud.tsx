import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { X } from "lucide-react";
import { Icon3D } from "./ui/icon-3d";
import { BrandAppIcon } from "./ui/brand-app-icon";
import { showMainWindow, subscribeSnapshots } from "../lib/ipc";
import { formatDuration } from "../lib/format";
import type { AppSnapshot } from "../types";

interface MiniHudProps {
  /** When true, renders as an in-page draggable overlay for web preview */
  floating?: boolean;
  snapshot?: AppSnapshot;
  onClose?: () => void;
}

const QUICK_LINKS = [
  { id: "google", name: "Google", url: "https://www.google.com" },
  { id: "youtube", name: "YouTube", url: "https://www.youtube.com" },
  { id: "ytmusic", name: "YouTube Music", url: "https://music.youtube.com" },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com" },
];

export function MiniHud({ floating = false, snapshot: externalSnap, onClose }: MiniHudProps) {
  const [internalSnap, setInternalSnap] = useState<AppSnapshot | null>(null);

  useEffect(() => {
    if (externalSnap) return;
    let unsub: (() => void) | undefined;
    subscribeSnapshots((s) => setInternalSnap(s)).then((fn) => {
      unsub = fn;
    });
    return () => unsub?.();
  }, [externalSnap]);

  const snap = externalSnap ?? internalSnap;
  if (!snap) return null;

  const isBreach = snap.phase === "breach";
  const isWarning = snap.phase === "warning";
  const focused = snap.session ? snap.session.focused_seconds : 0;
  const goal = snap.session ? snap.session.goal_seconds : snap.settings.milestone_minutes * 60;
  const pct = Math.max(0, Math.min(100, goal > 0 ? (focused / goal) * 100 : 0));
  const timeText = snap.session ? formatDuration(focused) : "00:00";

  const dotColor = isBreach
    ? "#e27070"
    : isWarning
    ? "#e5b562"
    : snap.phase === "focusing"
    ? "#79c496"
    : "#8b94b0";

  const content = (
    <div
      data-tauri-drag-region={!floating ? true : undefined}
      className={`${
        floating ? "w-[330px] cursor-grab active:cursor-grabbing" : "drag-region h-full w-full"
      } flex flex-col justify-between rounded-2xl border p-3.5 backdrop-blur-md will-change-transform shadow-[0_16px_36px_-8px_rgba(4,6,14,0.85),inset_2px_2px_5px_rgba(255,255,255,0.1)] ${
        isBreach
          ? "border-[#e27070]/60 bg-[#231418]/94"
          : isWarning
          ? "border-[#e5b562]/55 bg-[#241f14]/94"
          : "border-white/[0.14] bg-[#1e2130]/92"
      }`}
    >
      {/* Top Status + Combo Row */}
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold capitalize text-[#eef1f8]">
          <Icon3D name="lock" size={18} />
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: dotColor }} />
          <span>{snap.phase === "focusing" ? "Studying" : snap.phase}</span>
        </div>

        <div className="no-drag flex items-center gap-1.5">
          <span className="rounded-full bg-[#e07a5f]/18 px-2 py-0.5 font-mono text-[10.5px] font-bold text-[#eb937a] tabular-nums">
            {snap.combo_multiplier.toFixed(2)}x
          </span>
          {floating && onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Hide floating HUD"
              className="flex h-5 w-5 items-center justify-center rounded-md border border-white/[0.1] bg-white/[0.06] text-[#a6aec7] transition-colors hover:bg-white/[0.16] hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Timer & Wallet Row */}
      <div className="flex items-end justify-between gap-2">
        <div className="font-mono text-[27px] font-bold leading-none text-white tabular-nums">
          {timeText}
        </div>
        <div className="flex flex-col items-end font-mono tabular-nums">
          <span className="text-[12px] font-bold text-[#79c496]">
            {snap.wallet.tokens.toFixed(1)}t
          </span>
          <span
            className={`text-[10px] font-semibold ${
              snap.wallet.debt_seconds > 0 ? "text-[#e27070]" : "text-[#a6aec7]"
            }`}
          >
            Debt {formatDuration(snap.wallet.debt_seconds)}
          </span>
        </div>
      </div>

      {/* 2-hour milestone progress bar */}
      <div className="clay-well my-2.5 h-2 w-full overflow-hidden rounded-full">
        <motion.div
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="h-full rounded-full bg-gradient-to-r from-[#e07a5f] to-[#eb937a]"
        />
      </div>

      {/* Quick Study Launch Row + Open Hub Button */}
      <div className="no-drag flex items-center gap-1.5">
        {QUICK_LINKS.map((link) => (
          <a
            key={link.id}
            href={link.url}
            target="_blank"
            rel="noreferrer"
            title={link.name}
            aria-label={link.name}
            className="flex h-8 w-10 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#262a3d] transition-colors hover:border-white/[0.18] hover:bg-[#323852]"
          >
            <BrandAppIcon id={link.id} className="h-4 w-4" />
          </a>
        ))}
        <button
          type="button"
          onClick={() => (floating && onClose ? onClose() : void showMainWindow())}
          className="ml-1 flex h-8 flex-1 items-center justify-center rounded-xl bg-gradient-to-br from-[#e7876c] to-[#cc654a] text-[11.5px] font-bold text-[#1b110f] shadow transition-opacity hover:opacity-95"
        >
          Open Hub
        </button>
      </div>
    </div>
  );

  if (floating) {
    return (
      <motion.div
        drag
        dragMomentum={false}
        initial={{ opacity: 0, scale: 0.92, y: -12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.92, y: -12 }}
        transition={{ type: "spring", stiffness: 380, damping: 26 }}
        className="fixed right-6 top-20 z-50"
      >
        {content}
      </motion.div>
    );
  }

  return content;
}
