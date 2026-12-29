import type { RefObject } from "react";
import { motion } from "motion/react";
import { BlurText } from "./ui/BlurText";
import { ShinyButton } from "./ui/shiny-button";
import { ChromeKeycapButton } from "./ui/chrome-keycap-button";
import { Icon3D } from "./ui/icon-3d";
import { CountUp } from "./ui/CountUp";
import type { AppSnapshot } from "../types";

interface CameraLabProps {
  snapshot: AppSnapshot;
  videoRef: RefObject<HTMLVideoElement | null>;
  overlayRef: RefObject<HTMLCanvasElement | null>;
  cameraEnabled: boolean;
  cameraError: string;
  onStartCamera: () => void;
  onStopCamera: () => void;
  onCalibrateGaze: () => void;
}

export function CameraLab({
  snapshot,
  videoRef,
  overlayRef,
  cameraEnabled,
  cameraError,
  onStartCamera,
  onStopCamera,
  onCalibrateGaze,
}: CameraLabProps) {
  const v = snapshot.vision;

  // Map normalized head pose (-0.8..0.8) onto the radar circle (cx=60, cy=60, maxR=42)
  const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));
  const dotX = 60 + clamp(v.yaw, -0.8, 0.8) * 52;
  const dotY = 60 + clamp(v.pitch, -0.8, 0.8) * 52;
  const gazeTone = !cameraEnabled
    ? "#6e7694"
    : v.phone || v.camera_blocked || !v.person
    ? "#e27070"
    : v.looking_away
    ? "#e5b562"
    : "#79c496";

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="clay-pill inline-flex px-3 py-1 font-mono text-[11px] font-semibold text-[#89b4e5]">
            Private Camera
          </span>
          <BlurText
            text="Vision Lab"
            className="mt-2 font-display text-4xl font-extrabold tracking-tight text-white"
          />
        </div>
        <div className="flex items-center gap-2.5">
          {cameraEnabled ? (
            <>
              <ChromeKeycapButton onClick={onCalibrateGaze}>
                <Icon3D name="target" size={20} />
                Calibrate Gaze
              </ChromeKeycapButton>
              <ChromeKeycapButton onClick={onStopCamera}>
                <Icon3D name="lock" size={18} />
                Stop Camera
              </ChromeKeycapButton>
            </>
          ) : (
            <ShinyButton onClick={onStartCamera}>
              <Icon3D name="camera" size={20} />
              Enable Camera
            </ShinyButton>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Live Camera Feed */}
        <div className="clay-card overflow-hidden p-3 lg:col-span-7">
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-white/[0.08] bg-black">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full -scale-x-100 object-cover"
            />
            <canvas
              ref={overlayRef}
              width={640}
              height={480}
              className="pointer-events-none absolute inset-0 h-full w-full -scale-x-100"
            />
            {!cameraEnabled && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#151722] text-center">
                <Icon3D name="camera" size={78} float />
                <p className="mt-3 font-display text-[15px] font-bold text-white">
                  Camera feed is off
                </p>
                <p className="mt-1 max-w-xs text-[12.5px] text-[#a6aec7]">
                  Your video never leaves this computer. Everything runs quietly in the background.
                </p>
                {cameraError && (
                  <p className="mt-3 rounded-xl border border-[#e27070]/35 bg-[#e27070]/15 px-3 py-1.5 text-[12px] text-[#f5b4b4]">
                    {cameraError}
                  </p>
                )}
              </div>
            )}
            <div className="clay-pill absolute left-3 top-3 flex items-center gap-2 px-3 py-1 font-mono text-[11px] font-semibold text-white">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: gazeTone }}
              />
              {cameraEnabled ? v.status_text : "Standby"}
            </div>
          </div>
        </div>

        {/* Upgraded Right Stack: Live Readings Radar + Visual Size Comparison */}
        <div className="flex flex-col gap-5 lg:col-span-5">
          {/* Live Readings Bento Card */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
            className="clay-card p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-display text-[16px] font-bold text-white">Live Readings</h2>
              <span
                className="rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-semibold"
                style={{ backgroundColor: `${gazeTone}22`, color: gazeTone }}
              >
                {cameraEnabled ? (v.looking_away ? "Turned" : "Centered") : "Idle"}
              </span>
            </div>

            <div className="flex items-center gap-4">
              {/* Tactile Head-Gaze Radar */}
              <div className="clay-well relative flex h-[128px] w-[128px] shrink-0 items-center justify-center rounded-full">
                <svg viewBox="0 0 120 120" className="h-[118px] w-[118px]">
                  <circle cx="60" cy="60" r="46" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                  <circle cx="60" cy="60" r="24" fill="rgba(121,196,150,0.06)" stroke="rgba(121,196,150,0.28)" strokeDasharray="3 3" strokeWidth="1" />
                  <line x1="60" y1="10" x2="60" y2="110" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  <line x1="10" y1="60" x2="110" y2="60" stroke="rgba(255,255,255,0.06)" strokeWidth="1" />
                  <motion.circle
                    cx={60}
                    cy={60}
                    initial={{ cx: 60, cy: 60 }}
                    animate={{ cx: dotX, cy: dotY }}
                    transition={{ type: "spring", stiffness: 260, damping: 24 }}
                    r="6.5"
                    fill={gazeTone}
                    style={{ filter: `drop-shadow(0 0 8px ${gazeTone})` }}
                  />
                </svg>
              </div>

              {/* Crisp Metric Grid */}
              <div className="grid flex-1 grid-cols-2 gap-2.5">
                <ReadingTile
                  label="Speed"
                  value={cameraEnabled ? `${v.fps.toFixed(0)} fps` : "—"}
                  accent="sky"
                />
                <ReadingTile
                  label="Delay"
                  value={cameraEnabled ? `${v.latency_ms.toFixed(0)} ms` : "—"}
                  accent="neutral"
                />
                <ReadingTile
                  label="At desk"
                  value={cameraEnabled ? (v.person ? "Yes" : "No") : "—"}
                  accent={!cameraEnabled ? "neutral" : v.person ? "sage" : "coral"}
                />
                <ReadingTile
                  label="Phone"
                  value={cameraEnabled ? (v.phone ? "Spotted" : "Clear") : "—"}
                  accent={!cameraEnabled ? "neutral" : v.phone ? "coral" : "sage"}
                />
              </div>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-2.5 font-mono text-[11px] text-[#a6aec7]">
              <div className="clay-well flex items-center justify-between rounded-xl px-3 py-1.5">
                <span>Left / Right</span>
                <span className="font-semibold text-white tabular-nums">{v.yaw.toFixed(2)}</span>
              </div>
              <div className="clay-well flex items-center justify-between rounded-xl px-3 py-1.5">
                <span>Up / Down</span>
                <span className="font-semibold text-white tabular-nums">{v.pitch.toFixed(2)}</span>
              </div>
            </div>
          </motion.div>

          {/* Visual Lightweight Engine Comparison Card */}
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="clay-card flex-1 p-5"
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="clay-well flex h-9 w-9 items-center justify-center rounded-xl">
                  <Icon3D name="flash" size={24} />
                </div>
                <div>
                  <h2 className="font-display text-[16px] font-bold leading-none text-white">
                    Engine Size
                  </h2>
                  <span className="text-[11.5px] text-[#a6aec7]">Lighter & faster on your PC</span>
                </div>
              </div>
              <span className="rounded-full bg-[#79c496]/15 px-2.5 py-1 font-mono text-[11px] font-bold text-[#79c496] tabular-nums">
                <CountUp value={260} suffix="× smaller" />
              </span>
            </div>

            <div className="space-y-3.5">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px]">
                  <span className="text-[#a6aec7]">Old camera engine</span>
                  <span className="font-mono text-[#8b94b0] tabular-nums">~2,100 MB</span>
                </div>
                <div className="clay-well h-3 w-full overflow-hidden rounded-full p-0.5">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: "100%" }}
                    transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                    className="h-full rounded-full bg-gradient-to-r from-[#4b526d] to-[#6e7694]"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[12px]">
                  <span className="font-semibold text-white">New lightweight engine</span>
                  <span className="font-mono font-bold text-[#79c496] tabular-nums">~8 MB</span>
                </div>
                <div className="clay-well h-3 w-full overflow-hidden rounded-full p-0.5">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: "4%" }}
                    transition={{ duration: 0.7, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
                    className="h-full min-w-[12px] rounded-full bg-gradient-to-r from-[#5fae7f] to-[#8ad0a5]"
                  />
                </div>
              </div>
            </div>

            <div className="clay-well mt-4 flex items-center gap-2.5 rounded-xl px-3 py-2 text-[12px] text-[#a6aec7]">
              <Icon3D name="shield" size={20} />
              <span>100% private — nothing is ever uploaded.</span>
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}

function ReadingTile({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: "sage" | "coral" | "sky" | "neutral";
}) {
  const color =
    accent === "sage"
      ? "text-[#79c496]"
      : accent === "coral"
      ? "text-[#e27070]"
      : accent === "sky"
      ? "text-[#89b4e5]"
      : "text-white";

  return (
    <div className="clay-well rounded-xl px-3 py-2.5">
      <div className="text-[10.5px] font-semibold text-[#8b94b0]">{label}</div>
      <div className={`mt-0.5 font-mono text-[13px] font-bold tabular-nums ${color}`}>
        {value}
      </div>
    </div>
  );
}
