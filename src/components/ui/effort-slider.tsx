"use client";
import { useState } from "react";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

interface EffortSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  formatValue?: (val: number) => string;
  hints?: [string, string];
  onChange: (value: number) => void;
  className?: string;
}

const NOTCHES = [0, 25, 50, 75, 100];

/**
 * Effort Slider inspired by @lumesec/effort-slider (21st.dev):
 * segmented effort track with tick notches, dynamic color glow, and spring thumb.
 */
export function EffortSlider({
  label,
  value,
  min,
  max,
  step = 0.02,
  formatValue,
  hints,
  onChange,
  className,
}: EffortSliderProps) {
  const [active, setActive] = useState(false);
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));

  const tone =
    pct < 34
      ? {
          bar: "from-[#e27070] to-[#e07a5f]",
          glow: "rgba(226, 112, 112, 0.55)",
          badge: "border-[#e27070]/35 bg-[#e27070]/15 text-[#f7baba]",
          level: "Strict",
        }
      : pct < 68
      ? {
          bar: "from-[#e07a5f] to-[#e5b562]",
          glow: "rgba(229, 181, 98, 0.5)",
          badge: "border-[#e5b562]/35 bg-[#e5b562]/15 text-[#fce0a6]",
          level: "Balanced",
        }
      : {
          bar: "from-[#e5b562] to-[#79c496]",
          glow: "rgba(121, 196, 150, 0.5)",
          badge: "border-[#79c496]/35 bg-[#79c496]/15 text-[#c7edd5]",
          level: "Relaxed",
        };

  return (
    <div className={cn("clay-well rounded-2xl p-4", className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-[13.5px] font-semibold text-[#eef1f8]">{label}</span>
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider",
              tone.badge
            )}
          >
            {tone.level}
          </span>
          <span className="rounded-lg bg-black/35 px-2 py-0.5 font-mono text-[12.5px] font-bold text-white tabular-nums">
            {formatValue ? formatValue(value) : value.toFixed(2)}
          </span>
        </div>
      </div>

      <div className="relative flex h-8 items-center">
        {/* Track with segmented notches */}
        <div className="relative h-3 w-full overflow-hidden rounded-full bg-black/50 shadow-inner">
          <motion.div
            className={cn("h-full rounded-full bg-gradient-to-r", tone.bar)}
            animate={{ width: `${pct}%` }}
            transition={{ type: "spring", stiffness: 300, damping: 28 }}
            style={{ boxShadow: `0 0 14px ${tone.glow}` }}
          />
          {NOTCHES.slice(1, -1).map((n) => (
            <span
              key={n}
              aria-hidden="true"
              style={{ left: `${n}%` }}
              className="pointer-events-none absolute top-0 h-full w-[2px] -translate-x-1/2 bg-[#151722]/75"
            />
          ))}
        </div>

        {/* Glowing tactile spring thumb */}
        <motion.div
          animate={{ left: `${pct}%`, scale: active ? 1.18 : 1 }}
          transition={{ type: "spring", stiffness: 420, damping: 26 }}
          style={{ boxShadow: `0 0 0 4px ${tone.glow}33, 0 4px 12px rgba(0,0,0,0.7)` }}
          className="pointer-events-none absolute top-1/2 flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white bg-gradient-to-b from-[#3d445f] to-[#23283b]"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-white/90" />
        </motion.div>

        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onPointerDown={() => setActive(true)}
          onPointerUp={() => setActive(false)}
          onBlur={() => setActive(false)}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={label}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>

      <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[#8b94b0]">
        <span>{hints ? hints[0] : formatValue ? formatValue(min) : min}</span>
        <span>{hints ? hints[1] : formatValue ? formatValue(max) : max}</span>
      </div>
    </div>
  );
}
