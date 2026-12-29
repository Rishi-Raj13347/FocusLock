import { motion } from "motion/react";
import { BlurText } from "./ui/BlurText";
import { CountUp } from "./ui/CountUp";
import { Icon3D } from "./ui/icon-3d";
import { formatDuration, formatShortTime, triggerBadgeLabel } from "../lib/format";
import type { AppSnapshot } from "../types";

/**
 * Integrations-8-inspired Wall of Fame / Wall of Shame bento grid:
 * top achievement strip + multi-tile clay accountability cards.
 */
export function WallOfShame({ snapshot }: { snapshot: AppSnapshot }) {
  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="clay-pill inline-flex px-3 py-1 font-mono text-[11px] font-semibold text-[#e27070]">
            Your Study Record
          </span>
          <BlurText
            text="Wall of Fame & Shame"
            className="mt-2 font-display text-4xl font-extrabold tracking-tight text-white"
          />
        </div>
        <span className="clay-pill px-3.5 py-1.5 font-mono text-[12px] font-semibold text-[#a6aec7] tabular-nums">
          {snapshot.breaches.length} logged breaches
        </span>
      </div>

      {/* Wall of Fame (Top Row — Integrations-8 showcase) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          className="clay-card-sm flex items-center gap-4 p-5"
        >
          <div className="clay-well flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl">
            <Icon3D name="medal" size={40} />
          </div>
          <div>
            <div className="text-[12px] font-semibold text-[#a6aec7]">Best Streak</div>
            <div className="font-display text-2xl font-extrabold text-white tabular-nums">
              <CountUp value={snapshot.wallet.best_streak_days} suffix=" days" />
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.05 }}
          className="clay-card-sm flex items-center gap-4 p-5"
        >
          <div className="clay-well flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl">
            <Icon3D name="trophy" size={40} />
          </div>
          <div>
            <div className="text-[12px] font-semibold text-[#a6aec7]">Lifetime Earned</div>
            <div className="font-display text-2xl font-extrabold text-[#79c496] tabular-nums">
              <CountUp value={snapshot.wallet.lifetime_earned} decimals={1} suffix=" T" />
            </div>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.1 }}
          className="clay-card-sm flex items-center gap-4 p-5"
        >
          <div className="clay-well flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl">
            <Icon3D name="fire" size={40} />
          </div>
          <div>
            <div className="text-[12px] font-semibold text-[#a6aec7]">Current Streak</div>
            <div className="font-display text-2xl font-extrabold text-white tabular-nums">
              <CountUp value={snapshot.wallet.streak_days} suffix=" days" />
            </div>
          </div>
        </motion.div>
      </div>

      {/* Wall of Shame (Integrations-8 multi-card grid) */}
      {snapshot.breaches.length === 0 ? (
        <div className="clay-card p-12 text-center">
          <div className="font-display text-2xl font-bold text-white">Spotless Record</div>
          <p className="mt-2 text-[13.5px] text-[#a6aec7]">
            Keep your phone away and your head on the desk to keep the Wall of Shame empty.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {snapshot.breaches.map((b, i) => (
            <motion.div
              key={b.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: Math.min(i * 0.05, 0.25) }}
              whileHover={{ y: -3 }}
              className="clay-card p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <div className="clay-well flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl">
                    <Icon3D
                      name={b.trigger_type === "PHONE_DETECTED" ? "mobile" : "bell"}
                      size={34}
                    />
                  </div>
                  <div>
                    <div className="font-display text-[15px] font-bold text-white">
                      {triggerBadgeLabel(b.trigger_type)}
                    </div>
                    <div className="font-mono text-[10.5px] text-[#8b94b0]">
                      {formatShortTime(b.started_at)} · {formatDuration(b.away_seconds)}
                    </div>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1 font-mono text-[10.5px] font-semibold">
                  <span className="rounded-full bg-[#e27070]/15 px-2.5 py-0.5 text-[#e27070]">
                    +{b.debt_minutes}m debt
                  </span>
                  <span className="text-[#a6aec7]">-{b.token_penalty} T</span>
                </div>
              </div>
              <p className="mt-3 text-[12.5px] text-[#a6aec7]">{b.detail}</p>
              {b.reason && (
                <div className="clay-well mt-3 p-3 text-[12.5px] italic text-[#eef1f8]">
                  “{b.reason}”
                </div>
              )}
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
