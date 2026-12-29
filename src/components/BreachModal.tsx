import { useState } from "react";
import { motion } from "motion/react";
import { Icon3D } from "./ui/icon-3d";
import { AIInput } from "./ui/ai-input";
import { ShinyButton } from "./ui/shiny-button";
import type { ActiveBreach } from "../types";
import { formatDuration } from "../lib/format";

interface BreachModalProps {
  breach: ActiveBreach;
  minChars: number;
  error: string;
  onSubmit: (reason: string, pledge: string) => void;
}

export function BreachModal({ breach, minChars, error, onSubmit }: BreachModalProps) {
  const [reason, setReason] = useState("");
  const [pledge, setPledge] = useState("");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-lg">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        className="clay-card w-full max-w-lg overflow-hidden border-[#e27070]/40"
      >
        <div className="h-1.5 w-full bg-gradient-to-r from-[#e27070] via-[#e07a5f] to-[#e27070]" />
        <div className="p-6">
          <div className="flex items-center gap-3">
            <div className="clay-well flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl">
              <Icon3D
                name={breach.trigger_type === "PHONE_DETECTED" ? "mobile" : "bell"}
                size={34}
              />
            </div>
            <div>
              <div className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#e27070]">
                You Drifted Off
              </div>
              <h2 className="font-display text-3xl font-bold leading-none text-white">
                {breach.label}
              </h2>
            </div>
          </div>

          <p className="mt-3 text-[13px] text-[#a6aec7]">{breach.detail}</p>

          <div className="mt-4 flex flex-wrap gap-2.5 border-y border-white/[0.08] py-3 font-mono text-[11.5px] tabular-nums">
            <span className="rounded-full bg-[#e27070]/15 px-3 py-0.5 text-[#f5b4b4]">
              +{breach.debt_minutes}m debt
            </span>
            <span className="rounded-full bg-white/[0.06] px-3 py-0.5 text-[#eef1f8]">
              -{breach.token_penalty} T
            </span>
            <span className="rounded-full bg-black/30 px-3 py-0.5 text-[#a6aec7]">
              Away {formatDuration(breach.away_seconds)}
            </span>
          </div>

          <div className="mt-5 space-y-4">
            <div>
              <div className="mb-1.5 text-[12px] font-semibold text-[#a6aec7]">
                Honest reason (type or use Voice dictation)
              </div>
              <AIInput
                value={reason}
                onChange={setReason}
                minChars={minChars}
                rows={3}
                placeholder="Explain why you got distracted or tap Voice to speak..."
                onSubmit={() => onSubmit(reason, pledge)}
                submitLabel="Submit"
              />
            </div>

            {breach.require_pledge && (
              <div>
                <div className="mb-1.5 text-[12px] font-semibold text-[#e5b562]">
                  Type this line to get back on track:
                </div>
                <div className="clay-well mb-2 px-3 py-2 font-mono text-[12px] text-[#eef1f8]">
                  {breach.pledge_phrase}
                </div>
                <input
                  value={pledge}
                  onChange={(e) => setPledge(e.target.value)}
                  placeholder="Type the pledge exactly..."
                  className="clay-well h-10 w-full px-3 text-[13px] text-white outline-none focus:ring-2 focus:ring-[#e5b562]/40"
                />
              </div>
            )}

            {error && (
              <p className="rounded-xl border border-[#e27070]/35 bg-[#e27070]/15 px-3 py-2 text-[12px] text-[#f5b4b4]">
                {error}
              </p>
            )}

            <ShinyButton onClick={() => onSubmit(reason, pledge)} className="w-full">
              Get back to studying
            </ShinyButton>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
