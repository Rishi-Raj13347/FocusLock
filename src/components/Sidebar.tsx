import { motion } from "motion/react";
import {
  Camera,
  Gift,
  LayoutGrid,
  Lock,
  PictureInPicture2,
  ShieldAlert,
  SlidersHorizontal,
} from "lucide-react";
import { clsx } from "clsx";
import type { AppSnapshot, TabId } from "../types";

interface SidebarProps {
  activeTab: TabId;
  onSelect: (tab: TabId) => void;
  snapshot: AppSnapshot;
  cameraEnabled: boolean;
  isNative: boolean;
  onToggleHud: () => void;
}

const NAV_ITEMS: { id: TabId; label: string; icon: typeof LayoutGrid }[] = [
  { id: "hub", label: "Focus hub", icon: LayoutGrid },
  { id: "camera", label: "Vision lab", icon: Camera },
  { id: "rewards", label: "Reward store", icon: Gift },
  { id: "shame", label: "Breach log", icon: ShieldAlert },
  { id: "settings", label: "Guardrails", icon: SlidersHorizontal },
];

export function Sidebar({
  activeTab,
  onSelect,
  snapshot,
  cameraEnabled,
  isNative,
  onToggleHud,
}: SidebarProps) {
  return (
    <aside className="flex h-full w-[240px] shrink-0 flex-col border-r border-white/[0.08] bg-[#0f0f12] p-4">
      <div className="mb-6 flex items-center gap-2.5 px-2">
        <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-[#18181c] text-[#ededee]">
          <Lock className="h-3.5 w-3.5" strokeWidth={1.75} />
        </div>
        <span className="font-serif text-[21px] leading-none text-[#ededee]">FocusLock</span>
      </div>

      <div className="mb-2 px-2 text-[11px] font-medium text-zinc-500">Workspace</div>
      <nav className="flex flex-1 flex-col gap-0.5" aria-label="Primary">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelect(item.id)}
              className={clsx(
                "relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors",
                active
                  ? "font-medium text-[#ededee]"
                  : "font-normal text-zinc-400 hover:text-zinc-200"
              )}
            >
              {active && (
                <motion.span
                  layoutId="nav-active-row"
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 rounded-lg border border-white/[0.08] bg-[#1a1a1f]"
                />
              )}
              <Icon
                className={clsx("relative z-10 h-4 w-4 shrink-0", active ? "text-[#d97757]" : "text-zinc-500")}
                strokeWidth={1.5}
              />
              <span className="relative z-10 truncate">{item.label}</span>
              {item.id === "shame" && snapshot.breaches.length > 0 && (
                <span className="relative z-10 ml-auto font-mono text-[11px] text-zinc-500 tabular-nums">
                  {snapshot.breaches.length}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <button
        onClick={onToggleHud}
        className="mb-4 flex h-9 items-center justify-center gap-2 rounded-lg border border-white/[0.08] bg-[#16161a] px-3 text-[12px] font-medium text-zinc-300 transition-colors hover:border-white/[0.14] hover:text-white"
      >
        <PictureInPicture2 className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.5} />
        Floating HUD
      </button>

      <div className="space-y-2 rounded-xl border border-white/[0.07] bg-[#121215] p-3">
        <StatusRow active={isNative} label={isNative ? "Rust core active" : "Browser preview"} />
        <StatusRow
          active={cameraEnabled}
          label={cameraEnabled ? `Vision ${snapshot.vision.fps.toFixed(0)} fps` : "Camera off"}
        />
        <StatusRow
          active={snapshot.extension_connected}
          label={snapshot.extension_connected ? "Extension linked" : "Extension offline"}
        />
        <div className="border-t border-white/[0.06] pt-2 text-[11px] text-zinc-500">
          On-device models, 8 MB total
        </div>
      </div>
    </aside>
  );
}

function StatusRow({ active, label }: { active: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2 text-[12px] text-zinc-400">
      <span
        className={clsx(
          "h-1.5 w-1.5 shrink-0 rounded-full",
          active ? "bg-emerald-400/90" : "bg-zinc-600"
        )}
      />
      <span className="truncate">{label}</span>
    </div>
  );
}
