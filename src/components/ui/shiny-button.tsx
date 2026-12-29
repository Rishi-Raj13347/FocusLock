"use client";
import React from "react";
import { cn } from "@/lib/utils";

interface ShinyButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label?: string;
  children?: React.ReactNode;
}

/**
 * Shiny Button inspired by @hyperiux (21st.dev):
 * rotating conic-gradient border, masked dot pattern, and inner shimmer.
 */
export function ShinyButton({
  label,
  children,
  className,
  disabled,
  ...props
}: ShinyButtonProps) {
  return (
    <button
      disabled={disabled}
      className={cn(
        "group relative inline-flex h-11 items-center justify-center overflow-hidden rounded-2xl p-[1.5px] font-display text-[13.5px] font-bold tracking-tight transition-transform duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45",
        "shadow-[0_14px_30px_-8px_rgba(224,122,95,0.45)]",
        className
      )}
      {...props}
    >
      {/* Rotating conic gradient ring */}
      <span
        aria-hidden="true"
        className="shiny-btn-border pointer-events-none absolute inset-[-100%] opacity-90 transition-opacity duration-300 group-hover:opacity-100"
      />

      {/* Inner clay surface + masked dot shimmer */}
      <span className="relative z-10 flex h-full w-full items-center justify-center gap-2 overflow-hidden rounded-[14.5px] bg-gradient-to-br from-[#e7876c] via-[#e07a5f] to-[#c96247] px-5 text-[#1a0d09] shadow-[inset_0_1px_1px_rgba(255,255,255,0.55),inset_0_-3px_6px_rgba(120,40,20,0.38)]">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage: "radial-gradient(rgba(255,255,255,0.8) 0.9px, transparent 0.9px)",
            backgroundSize: "6px 6px",
          }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -left-full top-0 h-full w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/45 to-transparent transition-all duration-700 group-hover:left-[150%]"
        />
        <span className="relative z-10 flex items-center gap-2">{children ?? label}</span>
      </span>
    </button>
  );
}
