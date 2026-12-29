"use client";
import { useRef, useState } from "react";
import {
  AnimatePresence,
  MotionValue,
  motion,
  useMotionValue,
  useSpring,
  useTransform,
} from "motion/react";
import { cn } from "@/lib/utils";

export interface DockItem {
  title: string;
  icon: React.ReactNode;
  active?: boolean;
  badge?: number;
  onClick: () => void;
}

/**
 * Floating Dock inspired by @manuarora700 (21st.dev / Aceternity UI).
 * Replaces the sidebar with a tactile claymorphic magnifying dock.
 */
export function FloatingDock({
  items,
  className,
}: {
  items: DockItem[];
  className?: string;
}) {
  const mouseX = useMotionValue(Infinity);

  return (
    <motion.nav
      aria-label="Floating dock navigation"
      onMouseMove={(e) => mouseX.set(e.pageX)}
      onMouseLeave={() => mouseX.set(Infinity)}
      className={cn(
        "fixed bottom-5 left-1/2 z-40 flex h-[68px] -translate-x-1/2 items-end gap-3 rounded-3xl border border-white/[0.12] bg-[#1e2130]/92 px-4 pb-2.5 backdrop-blur-md will-change-transform",
        "shadow-[0_18px_40px_-10px_rgba(4,6,14,0.82),inset_2px_2px_6px_rgba(255,255,255,0.1),inset_-2px_-2px_8px_rgba(8,10,18,0.65)]",
        className
      )}
    >
      {items.map((item) => (
        <DockIcon key={item.title} mouseX={mouseX} {...item} />
      ))}
    </motion.nav>
  );
}

function DockIcon({
  mouseX,
  title,
  icon,
  active,
  badge,
  onClick,
}: DockItem & { mouseX: MotionValue<number> }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [hovered, setHovered] = useState(false);

  const distance = useTransform(mouseX, (val) => {
    const bounds = ref.current?.getBoundingClientRect() ?? { x: 0, width: 0 };
    return val - bounds.x - bounds.width / 2;
  });

  const widthTransform = useTransform(distance, [-140, 0, 140], [46, 68, 46]);
  const heightTransform = useTransform(distance, [-140, 0, 140], [46, 68, 46]);
  const iconScale = useTransform(distance, [-140, 0, 140], [1, 1.32, 1]);

  const width = useSpring(widthTransform, { mass: 0.12, stiffness: 180, damping: 14 });
  const height = useSpring(heightTransform, { mass: 0.12, stiffness: 180, damping: 14 });
  const scale = useSpring(iconScale, { mass: 0.12, stiffness: 180, damping: 14 });

  return (
    <motion.button
      ref={ref}
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{ width, height }}
      aria-label={title}
      className={cn(
        "relative flex items-center justify-center rounded-2xl border transition-colors",
        active
          ? "border-[#e07a5f]/50 bg-gradient-to-br from-[#e07a5f]/35 to-[#cc654a]/20 text-white shadow-[0_8px_22px_-6px_rgba(224,122,95,0.55),inset_2px_2px_5px_rgba(255,255,255,0.18)]"
          : "border-white/[0.1] bg-gradient-to-br from-[#2a2f45] to-[#1f2334] text-zinc-300 shadow-[4px_6px_14px_-4px_rgba(6,8,16,0.7),inset_2px_2px_5px_rgba(255,255,255,0.08)] hover:text-white"
      )}
    >
      <AnimatePresence>
        {hovered && (
          <motion.span
            initial={{ opacity: 0, y: 8, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.94 }}
            transition={{ duration: 0.15 }}
            className="pointer-events-none absolute -top-9 whitespace-nowrap rounded-xl border border-white/[0.12] bg-[#202333]/95 px-2.5 py-1 text-[11.5px] font-semibold text-white shadow-xl"
          >
            {title}
          </motion.span>
        )}
      </AnimatePresence>

      <motion.span style={{ scale }} className="flex items-center justify-center">
        {icon}
      </motion.span>

      {badge !== undefined && badge > 0 && (
        <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#e27070] px-1 font-mono text-[9.5px] font-bold text-white shadow">
          {badge}
        </span>
      )}

      {active && (
        <span className="absolute -bottom-1.5 h-1 w-1 rounded-full bg-[#e07a5f] shadow-[0_0_8px_#e07a5f]" />
      )}
    </motion.button>
  );
}
