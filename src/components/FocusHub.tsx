import { useState } from "react";
import { motion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { BlurText } from "./ui/BlurText";
import { CountUp } from "./ui/CountUp";
import { ShinyButton } from "./ui/shiny-button";
import { ChromeKeycapButton } from "./ui/chrome-keycap-button";
import { Icon3D } from "./ui/icon-3d";
import { BrandAppIcon } from "./ui/brand-app-icon";
import { formatDuration } from "../lib/format";
import type { AppSnapshot, TabId } from "../types";

interface FocusHubProps {
  snapshot: AppSnapshot;
  cameraEnabled: boolean;
  onStartCamera: () => void;
  onStartSession: (subject: string, goalMinutes: number) => void;
  onNavigate: (tab: TabId) => void;
  onDemoBreach?: () => void;
  isNative: boolean;
}

const GOAL_PRESETS = [
  { label: "25m", minutes: 25 },
  { label: "50m", minutes: 50 },
  { label: "90m", minutes: 90 },
  { label: "120m", minutes: 120 },
];

const WEEK_BARS = [
  { day: "M", pct: 48 },
  { day: "T", pct: 72 },
  { day: "W", pct: 60 },
  { day: "T", pct: 90 },
  { day: "F", pct: 66 },
  { day: "S", pct: 84 },
  { day: "S", pct: 42 },
];

/**
 * Fitness Bento Grid-inspired claymorphic focus dashboard:
 * radial session timer, animated 7-day bars, token/streak rings, ShinyButton & ChromeKeycapButton.
 */
export function FocusHub({
  snapshot,
  cameraEnabled,
  onStartCamera,
  onStartSession,
  onNavigate,
  onDemoBreach,
  isNative,
}: FocusHubProps) {
  const [subject, setSubject] = useState("Calculus Problem Sets");
  const [goalMinutes, setGoalMinutes] = useState(snapshot.settings.session_goal_minutes || 120);

  const session = snapshot.session;
  const focused = session ? session.focused_seconds : 0;
  const goalSec = session ? session.goal_seconds : goalMinutes * 60;
  const progress = Math.min(1, goalSec > 0 ? focused / goalSec : 0);

  const radius = 86;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  return (
    <div className="space-y-6 pb-24">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <BlurText
            text={session ? session.subject : "FocusLock Hub"}
            className="font-display text-4xl font-extrabold tracking-tight text-white md:text-5xl"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {!cameraEnabled && (
            <ChromeKeycapButton onClick={onStartCamera}>
              <Icon3D name="camera" size={20} />
              Turn on camera
            </ChromeKeycapButton>
          )}
          {!isNative && onDemoBreach && (
            <ChromeKeycapButton onClick={onDemoBreach}>
              Test Breach
            </ChromeKeycapButton>
          )}
        </div>
      </div>

      {/* Fitness Bento Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Hero Timer Ring Card */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="clay-card p-6 lg:col-span-7"
        >
          <div className="flex flex-col items-center gap-7 sm:flex-row">
            {/* Tactile Radial Progress Ring */}
            <div className="clay-well relative flex h-[220px] w-[220px] shrink-0 items-center justify-center rounded-full">
              <svg className="h-[202px] w-[202px] -rotate-90" viewBox="0 0 202 202">
                <circle
                  cx="101"
                  cy="101"
                  r={radius}
                  fill="none"
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth="12"
                />
                <motion.circle
                  cx="101"
                  cy="101"
                  r={radius}
                  fill="none"
                  stroke={
                    snapshot.phase === "breach"
                      ? "#e27070"
                      : snapshot.phase === "warning"
                      ? "#e5b562"
                      : "url(#clayRingGrad)"
                  }
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  initial={{ strokeDashoffset: circumference }}
                  animate={{ strokeDashoffset: dashOffset }}
                  transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                />
                <defs>
                  <linearGradient id="clayRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#eb937a" />
                    <stop offset="100%" stopColor="#79c496" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#a6aec7]">
                  {session ? "Focused" : "Goal"}
                </span>
                <span className="mt-1 font-mono text-[32px] font-bold leading-none text-white tabular-nums">
                  {formatDuration(session ? focused : goalMinutes * 60)}
                </span>
                <span className="mt-2 rounded-full bg-white/[0.06] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[#79c496] tabular-nums">
                  {session
                    ? `${Math.round(progress * 100)}% · ${snapshot.combo_multiplier.toFixed(2)}x`
                    : `+${snapshot.settings.milestone_bonus_tokens}T jackpot`}
                </span>
              </div>
            </div>

            {/* Session Form / Live Status */}
            <div className="flex w-full flex-1 flex-col gap-4">
              {!session ? (
                <>
                  <div>
                    <label className="mb-1.5 block text-[12px] font-semibold text-[#a6aec7]">
                      Study Subject
                    </label>
                    <input
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="What are you locking in on?"
                      className="clay-well h-11 w-full px-4 text-[13.5px] text-white outline-none placeholder:text-[#6f7791] focus:ring-2 focus:ring-[#e07a5f]/50"
                    />
                  </div>
                  <div>
                    <div className="mb-2 text-[12px] font-semibold text-[#a6aec7]">Duration</div>
                    <div className="grid grid-cols-4 gap-2">
                      {GOAL_PRESETS.map((p) => (
                        <ChromeKeycapButton
                          key={p.minutes}
                          active={goalMinutes === p.minutes}
                          onClick={() => setGoalMinutes(p.minutes)}
                        >
                          {p.label}
                        </ChromeKeycapButton>
                      ))}
                    </div>
                  </div>
                  <ShinyButton
                    onClick={() => onStartSession(subject, goalMinutes)}
                    className="mt-1 w-full"
                  >
                    <Icon3D name="play" size={20} />
                    Lock In & Start Session
                  </ShinyButton>
                </>
              ) : (
                <div className="space-y-3">
                  <div className="clay-well flex items-center gap-3 p-3.5">
                    <Icon3D name="shield" size={28} />
                    <div>
                      <div className="text-[13px] font-bold text-white">Watching your desk</div>
                      <div className="text-[12px] text-[#a6aec7]">
                        Private & local · {session.breach_count} slips so far
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="clay-well p-3">
                      <div className="text-[11px] text-[#a6aec7]">Earned</div>
                      <div className="mt-0.5 font-mono text-xl font-bold text-[#79c496] tabular-nums">
                        +{session.tokens_earned.toFixed(1)}
                      </div>
                    </div>
                    <div className="clay-well p-3">
                      <div className="text-[11px] text-[#a6aec7]">Remaining</div>
                      <div className="mt-0.5 font-mono text-xl font-bold text-white tabular-nums">
                        {formatDuration(Math.max(0, session.goal_seconds - session.focused_seconds))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </motion.div>

        {/* Weekly Activity Chart Card (Fitness Bento Style) */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          className="clay-card flex flex-col justify-between p-6 lg:col-span-5"
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[12px] font-semibold text-[#a6aec7]">Today Focused</div>
              <div className="mt-0.5 font-mono text-2xl font-bold text-white tabular-nums">
                {formatDuration(snapshot.today_focused_seconds)}
              </div>
            </div>
            <span className="clay-pill flex items-center gap-1.5 px-3 py-1 font-mono text-[11px] font-semibold text-[#e5b562]">
              <Icon3D name="fire" size={18} />
              <CountUp value={snapshot.wallet.streak_days} suffix="d" />
            </span>
          </div>

          {/* Animated Clay Bar Chart */}
          <div className="clay-well mt-5 flex h-[132px] items-end justify-between gap-2.5 p-4">
            {WEEK_BARS.map((bar, idx) => (
              <div key={idx} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                <motion.div
                  initial={{ scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{
                    duration: 0.55,
                    delay: 0.1 + idx * 0.05,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  style={{ height: `${bar.pct}%`, transformOrigin: "bottom" }}
                  className={`w-full rounded-full ${
                    idx === 3
                      ? "bg-gradient-to-t from-[#cc654a] to-[#eb937a] shadow-[0_0_16px_rgba(224,122,95,0.45)]"
                      : "bg-gradient-to-t from-[#2c334a] to-[#4a5478]"
                  }`}
                />
                <span className="font-mono text-[10px] font-semibold text-[#8b94b0]">
                  {bar.day}
                </span>
              </div>
            ))}
          </div>
        </motion.div>

        {/* Bottom Metric Trio */}
        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.12 }}
          className="clay-card-sm flex items-center justify-between p-5 lg:col-span-4"
        >
          <div>
            <div className="text-[12px] font-semibold text-[#a6aec7]">Token Balance</div>
            <div className="mt-1 font-display text-3xl font-extrabold text-[#79c496] tabular-nums">
              <CountUp value={snapshot.wallet.tokens} decimals={1} />
            </div>
            <div className="mt-1 text-[11.5px] text-[#8b94b0]">
              {snapshot.wallet.debt_seconds > 0 ? "Locked by Study Debt" : "Redeemable in Store"}
            </div>
          </div>
          <div className="clay-well flex h-14 w-14 items-center justify-center rounded-2xl">
            <Icon3D name="star" size={40} />
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.16 }}
          className="clay-card-sm flex items-center justify-between p-5 lg:col-span-4"
        >
          <div>
            <div className="text-[12px] font-semibold text-[#a6aec7]">Camera check</div>
            <div className="mt-1 font-display text-2xl font-extrabold text-white">
              Fast &amp; private
            </div>
            <button
              onClick={() => onNavigate("camera")}
              className="mt-1 font-mono text-[11px] font-semibold text-[#89b4e5] hover:underline"
            >
              {cameraEnabled ? `${snapshot.vision.fps.toFixed(0)} FPS live →` : "Open Vision Lab →"}
            </button>
          </div>
          <div className="clay-well flex h-14 w-14 items-center justify-center rounded-2xl">
            <Icon3D name="flash" size={40} />
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, delay: 0.2 }}
          className="clay-card-sm flex items-center justify-between p-5 lg:col-span-4"
        >
          <div>
            <div className="text-[12px] font-semibold text-[#a6aec7]">2-Hour Jackpot</div>
            <div className="mt-1 font-display text-3xl font-extrabold text-[#e5b562] tabular-nums">
              +{snapshot.settings.milestone_bonus_tokens}T
            </div>
            <div className="mt-1 text-[11.5px] text-[#8b94b0]">
              Combo multiplier {snapshot.combo_multiplier.toFixed(2)}x
            </div>
          </div>
          <div className="clay-well flex h-14 w-14 items-center justify-center rounded-2xl">
            <Icon3D name="trophy" size={40} />
          </div>
        </motion.div>
      </div>

      {/* Study Workspace Links */}
      <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
        {snapshot.study_links.map((link) => (
          <motion.a
            key={link.id}
            href={link.url}
            target="_blank"
            rel="noreferrer"
            whileHover={{ y: -3 }}
            transition={{ type: "spring", stiffness: 380, damping: 24 }}
            className="clay-card-sm group flex items-center justify-between px-4 py-3.5"
          >
            <div className="flex items-center gap-3">
              <span className="clay-well flex h-10 w-10 items-center justify-center rounded-xl">
                <BrandAppIcon id={link.id} className="h-5 w-5" />
              </span>
              <span className="text-[13.5px] font-semibold text-[#eef1f8]">{link.name}</span>
            </div>
            <ArrowUpRight className="h-4 w-4 text-[#8b94b0] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-white" />
          </motion.a>
        ))}
      </div>
    </div>
  );
}
