"use client";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

interface SwitchButtonProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  className?: string;
}

/**
 * Switch Button inspired by @user_hardp/switch-button (21st.dev):
 * compact spring-animated clay toggle for individual on/off settings.
 */
export function SwitchButton({ checked, onChange, label, className }: SwitchButtonProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative flex h-6 w-11 shrink-0 items-center rounded-full border p-0.5 transition-colors duration-200",
        checked
          ? "border-[#e07a5f]/60 bg-gradient-to-r from-[#e07a5f] to-[#eb937a]"
          : "border-white/[0.1] bg-[#151722]",
        className
      )}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 520, damping: 30 }}
        className={cn(
          "h-4.5 w-4.5 rounded-full shadow-md",
          checked
            ? "ml-auto bg-white"
            : "bg-gradient-to-b from-[#6e7694] to-[#4b5169]"
        )}
      />
    </button>
  );
}
