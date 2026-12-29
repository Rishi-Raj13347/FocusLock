import { motion } from "motion/react";
import { BlurText } from "./ui/BlurText";
import { CountUp } from "./ui/CountUp";
import { ShinyButton } from "./ui/shiny-button";
import { ChromeKeycapButton } from "./ui/chrome-keycap-button";
import { Icon3D } from "./ui/icon-3d";
import { formatDuration } from "../lib/format";
import type { AppSnapshot, RewardItem } from "../types";

interface RewardStoreProps {
  snapshot: AppSnapshot;
  onRedeem: (rewardId: number) => void;
}

function RewardIcon({ category }: { category: RewardItem["category"] }) {
  switch (category) {
    case "break":
      return <Icon3D name="teaCup" size={38} />;
    case "entertainment":
      return <Icon3D name="play" size={38} />;
    case "gaming":
      return <Icon3D name="rocket" size={38} />;
    default:
      return <Icon3D name="trophy" size={38} />;
  }
}

export function RewardStore({ snapshot, onRedeem }: RewardStoreProps) {
  const hasDebt = snapshot.wallet.debt_seconds > 1;

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="clay-pill inline-flex px-3 py-1 font-mono text-[11px] font-semibold text-[#79c496]">
            Earned Freedom
          </span>
          <BlurText
            text="Reward Store"
            className="mt-2 font-display text-4xl font-extrabold tracking-tight text-white"
          />
        </div>
        <div className="clay-pill flex items-center gap-2 px-4 py-1.5 font-mono text-[13px] font-bold text-[#79c496] tabular-nums">
          <Icon3D name="star" size={22} />
          <CountUp value={snapshot.wallet.tokens} decimals={1} suffix=" Tokens" />
        </div>
      </div>

      {hasDebt && (
        <div className="clay-card-sm flex items-center gap-3 border-[#e27070]/35 p-4 text-[13px] text-[#f5b4b4]">
          <Icon3D name="lock" size={24} />
          <span>
            Redemptions are locked while you owe{" "}
            <strong className="font-mono tabular-nums">
              {formatDuration(snapshot.wallet.debt_seconds)}
            </strong>{" "}
            in Study Debt.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        {snapshot.rewards.map((reward, i) => {
          const affordable = snapshot.wallet.tokens >= reward.cost_tokens && !hasDebt;
          return (
            <motion.div
              key={reward.id}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: i * 0.06 }}
              whileHover={{ y: -3 }}
              className="clay-card flex flex-col justify-between p-6"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <div className="clay-well flex h-12 w-12 items-center justify-center rounded-2xl">
                      <RewardIcon category={reward.category} />
                    </div>
                    <div>
                      <h3 className="font-display text-[16px] font-bold text-white">
                        {reward.title}
                      </h3>
                      <span className="font-mono text-[11px] text-[#8b94b0]">
                        {reward.unlock_minutes} min · {reward.times_redeemed}× redeemed
                      </span>
                    </div>
                  </div>
                  <span className="clay-pill px-3 py-1 font-mono text-[12px] font-bold text-[#79c496] tabular-nums">
                    {reward.cost_tokens} T
                  </span>
                </div>
                <p className="mt-3.5 text-[13px] leading-relaxed text-[#a6aec7]">
                  {reward.description}
                </p>
              </div>
              <div className="mt-5">
                {affordable ? (
                  <ShinyButton onClick={() => onRedeem(reward.id)} className="w-full">
                    Redeem {reward.unlock_minutes}m Break
                  </ShinyButton>
                ) : (
                  <ChromeKeycapButton disabled className="w-full opacity-55">
                    {hasDebt
                      ? "Debt Locked"
                      : `Need ${(reward.cost_tokens - snapshot.wallet.tokens).toFixed(1)} more`}
                  </ChromeKeycapButton>
                )}
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
