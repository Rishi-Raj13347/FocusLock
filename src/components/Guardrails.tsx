import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown } from "lucide-react";
import { BlurText } from "./ui/BlurText";
import { Icon3D } from "./ui/icon-3d";
import { TabsBase } from "./ui/tabs-base";
import { EffortSlider } from "./ui/effort-slider";
import { CinematicSwitcher } from "./ui/cinematic-switcher";
import { SwitchButton } from "./ui/switch-button";
import type { Settings } from "../types";

interface GuardrailsProps {
  settings: Settings;
  onSave: (next: Settings) => Promise<boolean> | boolean;
}

type SettingsTab = "checks" | "timers" | "blocked";

export function Guardrails({ settings, onSave }: GuardrailsProps) {
  const [draft, setDraft] = useState<Settings>(settings);
  const [domainsText, setDomainsText] = useState(settings.blocked_domains.join("\n"));
  const [appsText, setAppsText] = useState(settings.blocked_apps.join("\n"));
  const [savedFlash, setSavedFlash] = useState(false);
  const [tab, setTab] = useState<SettingsTab>("checks");
  const dirtyRef = useRef(false);

  // Smooth expandable sub-sections inside tabs
  const [showExtraChecks, setShowExtraChecks] = useState(true);
  const [showEconomy, setShowEconomy] = useState(true);

  // Only sync from backend 1s snapshot ticks when the user has no unsaved edits
  useEffect(() => {
    if (dirtyRef.current) return;
    setDraft(settings);
    setDomainsText(settings.blocked_domains.join("\n"));
    setAppsText(settings.blocked_apps.join("\n"));
  }, [settings]);

  const updateDraft = (next: Settings) => {
    dirtyRef.current = true;
    setDraft(next);
  };

  const handleSave = async () => {
    const next: Settings = {
      ...draft,
      blocked_domains: domainsText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
      blocked_apps: appsText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    };
    const ok = await onSave(next);
    if (ok) {
      dirtyRef.current = false;
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 1600);
    }
  };

  const domainCount = domainsText.split(/\r?\n/).filter((s) => s.trim()).length;
  const appCount = appsText.split(/\r?\n/).filter((s) => s.trim()).length;

  return (
    <div className="space-y-6 pb-24">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="clay-pill inline-flex px-3 py-1 font-mono text-[11px] font-semibold text-[#e07a5f]">
            Your Preferences
          </span>
          <BlurText
            text="Settings"
            className="mt-2 font-display text-4xl font-extrabold tracking-tight text-white"
          />
        </div>
        <button
          onClick={handleSave}
          className="clay-card-sm flex h-10 items-center gap-2 px-4 text-[13px] font-bold text-white transition-transform active:scale-95"
        >
          <Icon3D name={savedFlash ? "star" : "setting"} size={20} />
          {savedFlash ? "Saved" : "Save changes"}
        </button>
      </div>

      {/* tabs-base segmented control */}
      <TabsBase<SettingsTab>
        active={tab}
        onChange={setTab}
        layoutId="settings-tabs-base"
        items={[
          { id: "checks", label: "Focus checks" },
          { id: "timers", label: "Timers & rewards" },
          { id: "blocked", label: "Blocked lists", count: domainCount + appCount },
        ]}
      />

      {/* Animated tab panel content */}
      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 10, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.99 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          className="space-y-4"
        >
          {tab === "checks" && (
            <>
              <div className="clay-card space-y-4 p-6">
                <div>
                  <h2 className="font-display text-[17px] font-bold text-white">
                    Strictness mode
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-[#a6aec7]">
                    Pick how firmly FocusLock responds when you get distracted.
                  </p>
                </div>

                {/* Cinematic Theme Switcher for primary mode */}
                <CinematicSwitcher
                  value={draft.strictness as "chill" | "balanced" | "punishing"}
                  onChange={(mode) => updateDraft({ ...draft, strictness: mode })}
                  options={[
                    { id: "chill", label: "Chill", desc: "Gentle nudges" },
                    { id: "balanced", label: "Balanced", desc: "Standard rules" },
                    { id: "punishing", label: "Strict", desc: "Debt + pledge" },
                  ]}
                />

                {/* Effort Slider for head-turn sensitivity */}
                <EffortSlider
                  label="Head-turn sensitivity"
                  value={draft.gaze_yaw_threshold}
                  min={0.18}
                  max={0.6}
                  step={0.02}
                  formatValue={(v) => `${Math.round(v * 100)}%`}
                  hints={["Catches small glances", "More forgiving"]}
                  onChange={(v) => updateDraft({ ...draft, gaze_yaw_threshold: v })}
                />
              </div>

              {/* Smoothly expandable toggles panel */}
              <div className="clay-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowExtraChecks((o) => !o)}
                  className="flex w-full items-center justify-between px-6 py-4 text-left transition-colors hover:bg-white/[0.02]"
                >
                  <div>
                    <div className="font-display text-[16px] font-bold text-white">
                      Checks and alerts
                    </div>
                    <div className="text-[12px] text-[#a6aec7]">
                      Turn individual reminders and trackers on or off
                    </div>
                  </div>
                  <motion.span
                    animate={{ rotate: showExtraChecks ? 180 : 0 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                    className="text-[#8b94b0]"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </motion.span>
                </button>
                <div
                  className="grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{
                    gridTemplateRows: showExtraChecks ? "1fr" : "0fr",
                    opacity: showExtraChecks ? 1 : 0,
                  }}
                >
                  <div className="overflow-hidden">
                    <div className="grid grid-cols-1 gap-2.5 border-t border-white/[0.07] p-5 sm:grid-cols-2">
                      <ToggleRow
                        label="Camera focus check"
                        checked={draft.enable_camera_ai}
                        onChange={(v) => updateDraft({ ...draft, enable_camera_ai: v })}
                      />
                      <ToggleRow
                        label="Phone detection"
                        checked={draft.enable_phone_detection}
                        onChange={(v) => updateDraft({ ...draft, enable_phone_detection: v })}
                      />
                      <ToggleRow
                        label="Head-turn reminder"
                        checked={draft.enable_gaze_detection}
                        onChange={(v) => updateDraft({ ...draft, enable_gaze_detection: v })}
                      />
                      <ToggleRow
                        label="Notebook mode (allow looking down)"
                        checked={draft.notebook_mode}
                        onChange={(v) => updateDraft({ ...draft, notebook_mode: v })}
                      />
                      <ToggleRow
                        label="Watch open apps"
                        checked={draft.enable_window_tracker}
                        onChange={(v) => updateDraft({ ...draft, enable_window_tracker: v })}
                      />
                      <ToggleRow
                        label="Sound alarm when distracted"
                        checked={draft.alarm_enabled}
                        onChange={(v) => updateDraft({ ...draft, alarm_enabled: v })}
                      />
                      <ToggleRow
                        label="Spoken voice reminder"
                        checked={draft.tts_enabled}
                        onChange={(v) => updateDraft({ ...draft, tts_enabled: v })}
                      />
                      <ToggleRow
                        label="Block YouTube Shorts"
                        checked={draft.block_youtube_shorts}
                        onChange={(v) => updateDraft({ ...draft, block_youtube_shorts: v })}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === "timers" && (
            <>
              <div className="clay-card space-y-4 p-6">
                <div>
                  <h2 className="font-display text-[17px] font-bold text-white">
                    Grace periods before an alert
                  </h2>
                  <p className="mt-0.5 text-[12.5px] text-[#a6aec7]">
                    Adjust how many seconds you have before a slip counts.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <EffortSlider
                    label="Left desk"
                    value={draft.breach_delay_seconds}
                    min={3}
                    max={30}
                    step={1}
                    formatValue={(v) => `${v}s`}
                    onChange={(v) => updateDraft({ ...draft, breach_delay_seconds: v })}
                  />
                  <EffortSlider
                    label="Looking away"
                    value={draft.look_away_breach_seconds}
                    min={4}
                    max={30}
                    step={1}
                    formatValue={(v) => `${v}s`}
                    onChange={(v) => updateDraft({ ...draft, look_away_breach_seconds: v })}
                  />
                  <EffortSlider
                    label="Phone spotted"
                    value={draft.phone_breach_seconds}
                    min={1}
                    max={15}
                    step={1}
                    formatValue={(v) => `${v}s`}
                    onChange={(v) => updateDraft({ ...draft, phone_breach_seconds: v })}
                  />
                </div>
              </div>

              <div className="clay-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowEconomy((o) => !o)}
                  className="flex w-full items-center justify-between px-6 py-4 text-left transition-colors hover:bg-white/[0.02]"
                >
                  <div>
                    <div className="font-display text-[16px] font-bold text-white">
                      Rewards and excuse length
                    </div>
                    <div className="text-[12px] text-[#a6aec7]">
                      Fine-tune how fast you earn break tokens
                    </div>
                  </div>
                  <motion.span
                    animate={{ rotate: showEconomy ? 180 : 0 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                    className="text-[#8b94b0]"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </motion.span>
                </button>
                <div
                  className="grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{
                    gridTemplateRows: showEconomy ? "1fr" : "0fr",
                    opacity: showEconomy ? 1 : 0,
                  }}
                >
                  <div className="overflow-hidden">
                    <div className="grid grid-cols-1 gap-3 border-t border-white/[0.07] p-5 sm:grid-cols-3">
                      <NumberField
                        label="Minutes per token"
                        value={draft.minutes_per_token}
                        onChange={(v) => updateDraft({ ...draft, minutes_per_token: v })}
                      />
                      <NumberField
                        label="2-hour bonus tokens"
                        value={draft.milestone_bonus_tokens}
                        onChange={(v) => updateDraft({ ...draft, milestone_bonus_tokens: v })}
                      />
                      <NumberField
                        label="Min reason characters"
                        value={draft.min_reason_chars}
                        onChange={(v) => updateDraft({ ...draft, min_reason_chars: v })}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === "blocked" && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="clay-card p-5">
                <label className="mb-1 block font-display text-[15px] font-bold text-white">
                  Blocked websites
                </label>
                <p className="mb-3 text-[12px] text-[#a6aec7]">
                  One site per line ({domainCount} listed)
                </p>
                <textarea
                  value={domainsText}
                  onChange={(e) => {
                    dirtyRef.current = true;
                    setDomainsText(e.target.value);
                  }}
                  rows={9}
                  className="clay-well w-full rounded-xl p-3.5 font-sans text-[13.5px] font-medium leading-7 tracking-[0.01em] text-[#eef1f8] outline-none"
                />
              </div>
              <div className="clay-card p-5">
                <label className="mb-1 block font-display text-[15px] font-bold text-white">
                  Apps to block
                </label>
                <p className="mb-3 text-[12px] text-[#a6aec7]">
                  One app name per line ({appCount} listed)
                </p>
                <textarea
                  value={appsText}
                  onChange={(e) => {
                    dirtyRef.current = true;
                    setAppsText(e.target.value);
                  }}
                  rows={9}
                  className="clay-well w-full rounded-xl p-3.5 font-sans text-[13.5px] font-medium leading-7 tracking-[0.01em] text-[#eef1f8] outline-none"
                />
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="clay-well flex h-12 items-center justify-between gap-3 rounded-xl px-3.5 text-[13px] text-[#eef1f8]">
      <span>{label}</span>
      <SwitchButton checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-[12px] font-semibold text-[#a6aec7]">{label}</label>
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="clay-well h-10 w-full rounded-xl px-3 font-mono text-[13px] font-semibold text-white outline-none tabular-nums"
      />
    </div>
  );
}
