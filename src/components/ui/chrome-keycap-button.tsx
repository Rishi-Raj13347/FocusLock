"use client";
import React from "react";
import { cn } from "@/lib/utils";

interface ChromeKeycapButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  children: React.ReactNode;
}

/**
 * Chrome Keycap Button inspired by @abushaidislam7 (21st.dev):
 * layered chrome bezel, bead-blasted anodized cap, and mechanical press travel.
 */
export function ChromeKeycapButton({
  active = false,
  className,
  children,
  ...props
}: ChromeKeycapButtonProps) {
  return (
    <button
      className={cn(
        "group relative inline-flex select-none items-center justify-center rounded-[14px] p-[2px] transition-transform duration-100 active:translate-y-[2px]",
        active
          ? "bg-gradient-to-b from-[#f09e86] via-[#e07a5f] to-[#9b442d] shadow-[0_6px_14px_-4px_rgba(224,122,95,0.5)]"
          : "bg-gradient-to-b from-white/30 via-[#3b415a] to-[#171925] shadow-[0_6px_14px_-4px_rgba(5,7,14,0.85)]",
        className
      )}
      {...props}
    >
      <span
        className={cn(
          "flex h-full w-full items-center justify-center gap-1.5 rounded-[12px] px-3.5 py-2 font-mono text-[12px] font-semibold tracking-tight transition-all duration-100",
          active
            ? "bg-gradient-to-b from-[#e6846a] to-[#c96248] text-[#1a0d09] shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),inset_0_-3px_4px_rgba(110,36,18,0.45)]"
            : "bg-gradient-to-b from-[#2f354b] to-[#202436] text-[#e8ecf6] shadow-[inset_0_1px_1px_rgba(255,255,255,0.22),inset_0_-3px_5px_rgba(10,12,20,0.65)] group-hover:from-[#373e57]"
        )}
      >
        {children}
      </span>
    </button>
  );
}
