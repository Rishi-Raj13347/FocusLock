"use client";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export interface SwitcherOption<T extends string = string> {
  id: T;
  label: string;
  desc?: string;
  accent?: string;
}

interface CinematicSwitcherProps<T extends string> {
  options: SwitcherOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId?: string;
  className?: string;
}

/**
 * Cinematic Switcher inspired by @rhllom/cinematic-theme-switcher (21st.dev):
 * glowing spring-animated thumb for primary mode switches (like Strictness).
 */
export function CinematicSwitcher<T extends string>({
  options,
  value,
  onChange,
  layoutId = "cinematic-switcher-thumb",
  className,
}: CinematicSwitcherProps<T>) {
  return (
    <div
      role="radiogroup"
      className={cn(
        "clay-well relative grid gap-1.5 rounded-2xl p-1.5",
        className
      )}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <button
            key={opt.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.id)}
            className={cn(
              "relative flex flex-col items-center justify-center rounded-xl px-3 py-2.5 text-center transition-colors",
              active ? "text-white" : "text-[#8b94b0] hover:text-[#eef1f8]"
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 360, damping: 30 }}
                className="absolute inset-0 rounded-xl border border-[#e07a5f]/40 bg-gradient-to-br from-[#e7876c]/25 via-[#2e334a] to-[#212538] shadow-[0_8px_20px_-6px_rgba(224,122,95,0.45),inset_0_1px_1px_rgba(255,255,255,0.2)]"
              />
            )}
            <span className="relative z-10 text-[13px] font-bold">{opt.label}</span>
            {opt.desc && (
              <span className="relative z-10 mt-0.5 text-[10.5px] opacity-75">
                {opt.desc}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
