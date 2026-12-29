import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import Lenis from "lenis";
import { X } from "lucide-react";

import { GradientWave } from "@/components/ui/gradient-wave";
import { FloatingDock, type DockItem } from "@/components/ui/floating-dock";
import { ChromeKeycapButton } from "@/components/ui/chrome-keycap-button";
import { Icon3D } from "@/components/ui/icon-3d";
import { AIInput } from "@/components/ui/ai-input";
import { FocusHub } from "./components/FocusHub";
import { CameraLab } from "./components/CameraLab";
import { RewardStore } from "./components/RewardStore";
import { WallOfShame } from "./components/WallOfShame";
import { Guardrails } from "./components/Guardrails";
import { BreachModal } from "./components/BreachModal";
import { MiniHud } from "./components/MiniHud";
import { LightweightVisionTracker } from "./vision/tracker";
import {
  endBreak,
  endSession,
  isTauri,
  redeemReward,
  resolveBreach,
  saveSettings,
  startBioBreak,
  startSession,
  subscribeSnapshots,
  toggleHud,
  triggerDemoBreach,
  updateVision,
} from "./lib/ipc";
import { formatDuration } from "./lib/format";
import type { AppSnapshot, TabId } from "./types";

const WAVE_COLORS = ["#171925", "#24283d", "#e07a5f", "#1d2236", "#313754", "#171925"];
const WAVE_FREQ: [number, number] = [0.00012, 0.0005];

export default function App() {
  const [snapshot, setSnapshot] = useState<AppSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("hub");
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [hudVisible, setHudVisible] = useState(false);
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const [breachError, setBreachError] = useState("");

  const [showBioModal, setShowBioModal] = useState(false);
  const [bioReason, setBioReason] = useState("");
  const [showQuitModal, setShowQuitModal] = useState(false);
  const [quitPhrase, setQuitPhrase] = useState("");
  const [quitReason, setQuitReason] = useState("");

  const scrollRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<LightweightVisionTracker | null>(null);
  const snapshotRef = useRef<AppSnapshot | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  snapshotRef.current = snapshot;

  const notify = (text: string, ok = true) => {
    setToast({ text, ok });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3200);
  };

  useEffect(() => {
    let unsub: (() => void) | undefined;
    subscribeSnapshots((s) => setSnapshot(s)).then((fn) => {
      unsub = fn;
    });
    return () => unsub?.();
  }, []);

  useEffect(() => {
    const wrapper = scrollRef.current;
    if (!wrapper) return;
    const lenis = new Lenis({
      wrapper,
      content: wrapper.firstElementChild as HTMLElement,
      lerp: 0.12,
      smoothWheel: true,
    });
    let raf = 0;
    const loop = (time: number) => {
      if (!document.hidden) lenis.raf(time);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      lenis.destroy();
    };
  }, []);

  // Re-attach the active webcam MediaStream whenever <video> mounts (e.g. starting from Focus Hub or switching tabs)
  useEffect(() => {
    if (!cameraEnabled || !streamRef.current) return;
    const video = videoRef.current;
    if (!video) return;
    if (video.srcObject !== streamRef.current) {
      video.srcObject = streamRef.current;
    }
    void video.play().catch(() => {});
  }, [cameraEnabled, activeTab]);

  useEffect(() => {
    if (!cameraEnabled) return;
    let active = true;
    const timer = window.setInterval(() => {
      if (!active) return;
      const video = videoRef.current;
      const tracker = trackerRef.current;
      const snap = snapshotRef.current;
      if (!video || !tracker || !snap || video.readyState < 2) return;
      const res = tracker.analyzeVideoFrame(video, snap.settings, overlayRef.current);
      void updateVision(res.telemetry);
      if (!isTauri) {
        setSnapshot((prev) => (prev ? { ...prev, vision: res.telemetry } : prev));
      }
    }, 160);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [cameraEnabled]);

  const handleStartCamera = async () => {
    setCameraError("");
    try {
      if (!trackerRef.current) trackerRef.current = new LightweightVisionTracker();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraEnabled(true);
      notify("Camera is starting up...");
      void trackerRef.current.init();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Camera permission denied";
      setCameraError(msg);
      notify(msg, false);
    }
  };

  const handleStopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraEnabled(false);
    void updateVision({
      camera_active: false,
      person: true,
      phone: false,
      looking_away: false,
      camera_blocked: false,
      has_face: false,
      yaw: 0,
      pitch: 0,
      fps: 0,
      latency_ms: 0,
      model_status: "idle",
      status_text: "Camera idle",
    });
  };

  const handleCalibrateGaze = async () => {
    const tracker = trackerRef.current;
    if (!tracker || !snapshot) return;
    const sample = tracker.getCalibrationSample();
    if (!sample.hasFace) {
      notify("Look straight at the camera so your face is visible first.", false);
      return;
    }
    const res = await saveSettings({
      ...snapshot.settings,
      gaze_baseline_yaw: sample.yaw,
      gaze_baseline_pitch: sample.pitch,
    });
    notify(res.ok ? "Neutral gaze calibrated!" : res.message, res.ok);
  };

  const handleToggleHud = async () => {
    const next = !hudVisible;
    setHudVisible(next);
    if (isTauri) {
      await toggleHud(next);
    }
  };

  if (!snapshot) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#171925] font-mono text-xs text-[#a6aec7]">
        Initializing FocusLock...
      </div>
    );
  }

  const breakRemaining =
    snapshot.active_unlock.mode !== "none" && snapshot.active_unlock.ends_at
      ? Math.max(0, snapshot.active_unlock.ends_at - Date.now() / 1000)
      : 0;

  const dockItems: DockItem[] = [
    {
      title: "Focus Hub",
      icon: <Icon3D name="target" size={32} />,
      active: activeTab === "hub",
      onClick: () => setActiveTab("hub"),
    },
    {
      title: "Vision Lab",
      icon: <Icon3D name="camera" size={32} />,
      active: activeTab === "camera",
      onClick: () => setActiveTab("camera"),
    },
    {
      title: "Reward Store",
      icon: <Icon3D name="gift" size={32} />,
      active: activeTab === "rewards",
      onClick: () => setActiveTab("rewards"),
    },
    {
      title: "Wall of Shame",
      icon: <Icon3D name="cross" size={30} />,
      active: activeTab === "shame",
      badge: snapshot.breaches.length,
      onClick: () => setActiveTab("shame"),
    },
    {
      title: "Settings",
      icon: <Icon3D name="setting" size={32} />,
      active: activeTab === "settings",
      onClick: () => setActiveTab("settings"),
    },
    {
      title: "Floating HUD",
      icon: <Icon3D name="computer" size={32} />,
      active: hudVisible,
      onClick: () => void handleToggleHud(),
    },
  ];

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#171925] text-[#eef1f8]">
      {/* Live WebGL GradientWave Background */}
      <GradientWave
        colors={WAVE_COLORS}
        noiseSpeed={0.000007}
        noiseFrequency={WAVE_FREQ}
        className="opacity-55"
      />

      {/* Claymorphic Floating Top Header */}
      <header className="relative z-20 mx-auto mt-3 flex w-[calc(100%-2rem)] max-w-6xl shrink-0 items-center justify-between rounded-2xl border border-white/[0.1] bg-[#202333]/92 px-4 py-2.5 backdrop-blur-md shadow-[0_12px_28px_-10px_rgba(6,8,16,0.7),inset_2px_2px_5px_rgba(255,255,255,0.08)]">
        <div className="flex items-center gap-3">
          <div className="clay-well flex h-9 w-9 items-center justify-center rounded-xl">
            <Icon3D name="lock" size={28} />
          </div>
          <div className="font-display text-[17px] font-bold leading-none text-white">
            FocusLock
          </div>
        </div>

        <div className="flex items-center gap-2">
          <ChromeKeycapButton onClick={() => setShowBioModal(true)}>
            <Icon3D name="teaCup" size={20} />
            Bio Break
          </ChromeKeycapButton>
          {snapshot.session && (
            <ChromeKeycapButton onClick={() => setShowQuitModal(true)}>
              <Icon3D name="bell" size={18} />
              End
            </ChromeKeycapButton>
          )}
        </div>
      </header>

      {/* Warning / Break Banners */}
      {snapshot.warning && (
        <div className="relative z-20 mx-auto mt-2 flex w-[calc(100%-2rem)] max-w-6xl items-center justify-between rounded-xl border border-[#e5b562]/40 bg-[#e5b562]/15 px-4 py-2 text-[12.5px] text-[#fce0a6] backdrop-blur-md">
          <span>
            <strong>{snapshot.warning.label}:</strong> {snapshot.warning.detail}
          </span>
          <span className="font-mono text-[11px] tabular-nums">
            {Math.max(0, snapshot.warning.threshold - snapshot.warning.elapsed).toFixed(0)}s
          </span>
        </div>
      )}

      {snapshot.phase === "break" && (
        <div className="relative z-20 mx-auto mt-2 flex w-[calc(100%-2rem)] max-w-6xl items-center justify-between rounded-xl border border-[#79c496]/35 bg-[#79c496]/15 px-4 py-2 text-[12.5px] text-[#d5f5e0] backdrop-blur-md">
          <span className="flex items-center gap-2">
            <Icon3D name="star" size={20} />
            <strong>{snapshot.active_unlock.reward_title || "Break Active"}</strong>
          </span>
          <div className="flex items-center gap-3">
            <span className="font-mono tabular-nums">{formatDuration(breakRemaining)}</span>
            <ChromeKeycapButton onClick={() => void endBreak()}>Back</ChromeKeycapButton>
          </div>
        </div>
      )}

      {activeTab !== "camera" && cameraEnabled && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="pointer-events-none fixed bottom-0 right-0 h-1 w-1 opacity-0"
        />
      )}

      {/* Smooth Scrolling Workspace */}
      <div ref={scrollRef} className="relative z-10 flex-1 overflow-y-auto px-5 py-6">
        <div className="mx-auto max-w-6xl">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            >
              {activeTab === "hub" && (
                <FocusHub
                  snapshot={snapshot}
                  cameraEnabled={cameraEnabled}
                  isNative={isTauri}
                  onStartCamera={() => void handleStartCamera()}
                  onStartSession={async (subject, goalMinutes) => {
                    const res = await startSession(subject, goalMinutes);
                    notify(res.message, res.ok);
                  }}
                  onNavigate={setActiveTab}
                  onDemoBreach={triggerDemoBreach}
                />
              )}
              {activeTab === "camera" && (
                <CameraLab
                  snapshot={snapshot}
                  videoRef={videoRef}
                  overlayRef={overlayRef}
                  cameraEnabled={cameraEnabled}
                  cameraError={cameraError}
                  onStartCamera={() => void handleStartCamera()}
                  onStopCamera={handleStopCamera}
                  onCalibrateGaze={() => void handleCalibrateGaze()}
                />
              )}
              {activeTab === "rewards" && (
                <RewardStore
                  snapshot={snapshot}
                  onRedeem={async (id) => {
                    const res = await redeemReward(id);
                    notify(res.message, res.ok);
                  }}
                />
              )}
              {activeTab === "shame" && <WallOfShame snapshot={snapshot} />}
              {activeTab === "settings" && (
                <Guardrails
                  settings={snapshot.settings}
                  onSave={async (next) => {
                    const res = await saveSettings(next);
                    notify(res.message, res.ok);
                    return res.ok;
                  }}
                />
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* macOS-style Magnifying FloatingDock Navigation */}
      <FloatingDock items={dockItems} />

      {/* In-page draggable Floating Mini HUD for web preview */}
      <AnimatePresence>
        {!isTauri && hudVisible && (
          <MiniHud
            floating
            snapshot={snapshot}
            onClose={() => setHudVisible(false)}
          />
        )}
      </AnimatePresence>

      {/* Breach Lock Modal */}
      {snapshot.active_breach && (
        <BreachModal
          breach={snapshot.active_breach}
          minChars={snapshot.settings.min_reason_chars}
          error={breachError}
          onSubmit={async (reason, pledge) => {
            const res = await resolveBreach(reason, pledge);
            if (!res.ok) setBreachError(res.message);
            else {
              setBreachError("");
              notify(res.message, true);
            }
          }}
        />
      )}

      {showBioModal && (
        <ClayModal title="Take a Bio Break" onClose={() => setShowBioModal(false)}>
          <p className="mb-3 text-[12.5px] text-[#a6aec7]">
            Free 3-minute break ({snapshot.bio_breaks_used}/{snapshot.settings.free_bio_breaks_per_hour} used this hour).
          </p>
          <AIInput
            value={bioReason}
            onChange={setBioReason}
            rows={2}
            minChars={8}
            placeholder="Say or type a quick reason (e.g., water refill)..."
            submitLabel="Start"
            onSubmit={async () => {
              const res = await startBioBreak(bioReason);
              notify(res.message, res.ok);
              if (res.ok) {
                setShowBioModal(false);
                setBioReason("");
              }
            }}
          />
        </ClayModal>
      )}

      {showQuitModal && (
        <ClayModal title="End Active Session" onClose={() => setShowQuitModal(false)}>
          <p className="text-[12.5px] text-[#a6aec7]">
            Type this exact line: <code className="text-white">{snapshot.quit_phrase}</code>
          </p>
          <input
            value={quitPhrase}
            onChange={(e) => setQuitPhrase(e.target.value)}
            placeholder="Confirmation phrase..."
            className="clay-well mt-3 h-11 w-full px-4 text-[13px] text-white outline-none"
          />
          <AIInput
            value={quitReason}
            onChange={setQuitReason}
            rows={2}
            minChars={12}
            placeholder="Dictate or type why you are ending this block..."
            submitLabel="Confirm End"
            className="mt-3"
            onSubmit={async () => {
              const res = await endSession(quitPhrase, quitReason);
              notify(res.message, res.ok);
              if (res.ok) {
                setShowQuitModal(false);
                setQuitPhrase("");
                setQuitReason("");
              }
            }}
          />
        </ClayModal>
      )}

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className={`clay-card-sm fixed right-5 top-20 z-50 px-4 py-2.5 text-[12.5px] font-semibold ${
              toast.ok ? "text-white" : "text-[#f5b4b4]"
            }`}
          >
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ClayModal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-md">
      <div className="clay-card w-full max-w-md p-6">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-xl font-extrabold text-white">{title}</h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-[#8b94b0] hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
