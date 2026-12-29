"use client";
import { motion } from "motion/react";
import { cn } from "@/lib/utils";

export interface TabBaseItem<T extends string = string> {
  id: T;
  label: string;
  count?: number | string;
}

interface TabsBaseProps<T extends string> {
  items: TabBaseItem<T>[];
  active: T;
  onChange: (id: T) => void;
  layoutId?: string;
  className?: string;
}

/**
 * Tabs Base inspired by @micka_design (21st.dev):
 * crisp segmented clay bar with spring-sliding active pill and subtle count badges.
 */
export function TabsBase<T extends string>({
  items,
  active,
  onChange,
  layoutId = "tabs-base-pill",
  className,
}: TabsBaseProps<T>) {
  return (
    <div
      role="tablist"
      className={cn(
        "clay-well inline-flex flex-wrap items-center gap-1 rounded-2xl p-1.5",
        className
      )}
    >
      {items.map((item) => {
        const isActive = item.id === active;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => onChange(item.id)}
            className={cn(
              "relative flex h-9 items-center gap-2 rounded-xl px-4 text-[13px] font-semibold transition-colors",
              isActive ? "text-white" : "text-[#8b94b0] hover:text-[#eef1f8]"
            )}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 420, damping: 32 }}
                className="absolute inset-0 rounded-xl border border-white/[0.12] bg-gradient-to-b from-[#30364e] to-[#23283b] shadow-[0_6px_14px_-4px_rgba(4,6,14,0.75),inset_0_1px_1px_rgba(255,255,255,0.16)]"
              />
            )}
            <span className="relative z-10">{item.label}</span>
            {item.count !== undefined && (
              <span
                className={cn(
                  "relative z-10 rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums transition-colors",
                  isActive
                    ? "bg-[#e07a5f]/25 text-[#f5b4a2]"
                    : "bg-white/[0.05] text-[#8b94b0]"
                )}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
