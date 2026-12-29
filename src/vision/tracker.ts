/**
 * Lightweight local AI vision engine powered by MediaPipe Tasks Vision (WASM / WebGL).
 * Replaces the ~2 GB PyTorch + KeypointRCNN_ResNet50_FPN stack with:
 *   - FaceLandmarker (~3.6 MB): presence, 3D head pose (yaw/pitch), eye landmarks
 *   - EfficientDet-Lite0 (~4.6 MB): cell phone & person detection
 * Total model footprint: ~8 MB, runs locally inside WebView2 with zero cloud uploads.
 */

import {
  FaceLandmarker,
  FilesetResolver,
  ObjectDetector,
} from "@mediapipe/tasks-vision";
import type { DetectionBox, Settings, VisionTelemetry } from "../types";

export interface VisionFrameResult {
  telemetry: VisionTelemetry;
  boxes: DetectionBox[];
  rawYaw: number;
  rawPitch: number;
}

const WASM_CDN =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304/wasm";
const FACE_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";
const OBJECT_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite";

export class LightweightVisionTracker {
  private faceLandmarker: FaceLandmarker | null = null;
  private objectDetector: ObjectDetector | null = null;
  private loading = false;
  private ready = false;
  private modelStatus = "idle";

  // Anti-cheat frame memory (downsampled 64x48 grayscale)
  private probeCanvas: HTMLCanvasElement;
  private probeCtx: CanvasRenderingContext2D | null;
  private prevGray: Uint8Array | null = null;
  private frozenFrames = 0;

  // Temporal smoothing & phone debounce
  private yawEma = 0;
  private pitchEma = 0;
  private phoneHits = 0;
  private lastRawYaw = 0;
  private lastRawPitch = 0;
  private hasFace = false;
  private fpsEma = 0;
  private lastFrameTs = 0;

  constructor() {
    this.probeCanvas = document.createElement("canvas");
    this.probeCanvas.width = 64;
    this.probeCanvas.height = 48;
    this.probeCtx = this.probeCanvas.getContext("2d", { willReadFrequently: true });
  }

  public getCalibrationSample(): { hasFace: boolean; yaw: number; pitch: number } {
    return {
      hasFace: this.hasFace,
      yaw: Number(this.lastRawYaw.toFixed(4)),
      pitch: Number(this.lastRawPitch.toFixed(4)),
    };
  }

  public async init(): Promise<void> {
    if (this.ready || this.loading) return;
    this.loading = true;
    this.modelStatus = "loading_mediapipe";

    try {
      const vision = await FilesetResolver.forVisionTasks(WASM_CDN);

      // Load FaceLandmarker (~3.6 MB) with GPU delegate, falling back to CPU
      try {
        this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: "GPU" },
          runningMode: "VIDEO",
          numFaces: 1,
          outputFacialTransformationMatrixes: false,
          outputFaceBlendshapes: false,
        });
      } catch {
        this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate: "CPU" },
          runningMode: "VIDEO",
          numFaces: 1,
        });
      }

      // Load EfficientDet-Lite0 (~4.6 MB) for cell phone & person detection
      try {
        this.objectDetector = await ObjectDetector.createFromOptions(vision, {
          baseOptions: { modelAssetPath: OBJECT_MODEL_URL, delegate: "GPU" },
          runningMode: "VIDEO",
          scoreThreshold: 0.35,
          maxResults: 6,
          categoryAllowlist: ["person", "cell phone", "book", "laptop"],
        });
      } catch {
        this.objectDetector = await ObjectDetector.createFromOptions(vision, {
          baseOptions: { modelAssetPath: OBJECT_MODEL_URL, delegate: "CPU" },
          runningMode: "VIDEO",
          scoreThreshold: 0.35,
          maxResults: 6,
          categoryAllowlist: ["person", "cell phone", "book", "laptop"],
        });
      }

      this.ready = true;
      this.modelStatus = "ready";
    } catch (err) {
      this.modelStatus = "error";
      console.warn("MediaPipe init failed:", err);
    } finally {
      this.loading = false;
    }
  }

  public analyzeVideoFrame(
    video: HTMLVideoElement,
    settings: Settings,
    overlay?: HTMLCanvasElement | null
  ): VisionFrameResult {
    const t0 = performance.now();
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;

    if (this.lastFrameTs > 0) {
      const dtSec = Math.max(0.001, (t0 - this.lastFrameTs) / 1000);
      const instFps = 1 / dtSec;
      this.fpsEma = this.fpsEma === 0 ? instFps : this.fpsEma * 0.8 + instFps * 0.2;
    }
    this.lastFrameTs = t0;

    // Anti-cheat: covered lens or frozen frame
    const { isDarkOrCovered, isFrozen } = this.checkTamper(video);
    const cameraBlocked = isDarkOrCovered || isFrozen;

    let personDetected = false;
    let phoneDetected = false;
    let lookingAway = false;
    let hasFace = false;
    let rawYaw = 0;
    let rawPitch = 0;
    let yaw = 0;
    let pitch = 0;
    const boxes: DetectionBox[] = [];
    let statusText = "LOCKED IN";

    if (cameraBlocked) {
      statusText = isFrozen ? "CAMERA FROZEN" : "CAMERA COVERED";
    } else if (this.ready) {
      // 1. FaceLandmarker — ultra-lightweight presence + head pose
      if (this.faceLandmarker) {
        const faceRes = this.faceLandmarker.detectForVideo(video, t0);
        if (faceRes.faceLandmarks && faceRes.faceLandmarks.length > 0) {
          hasFace = true;
          personDetected = true;
          const lm = faceRes.faceLandmarks[0];
          // Nose tip (1), left eye outer (33), right eye outer (263), chin (152), forehead (10)
          const nose = lm[1];
          const le = lm[33];
          const re = lm[263];
          const eyeMidX = (le.x + re.x) / 2;
          const eyeMidY = (le.y + re.y) / 2;
          const eyeDist = Math.max(0.02, Math.hypot(re.x - le.x, re.y - le.y));

          rawYaw = Math.max(-1.5, Math.min(1.5, (nose.x - eyeMidX) / eyeDist));
          rawPitch = Math.max(-1.0, Math.min(1.8, (nose.y - eyeMidY) / eyeDist));

          this.lastRawYaw = rawYaw;
          this.lastRawPitch = rawPitch;
          this.hasFace = true;
          this.yawEma = 0.55 * rawYaw + 0.45 * this.yawEma;
          this.pitchEma = 0.55 * rawPitch + 0.45 * this.pitchEma;

          yaw = this.yawEma - settings.gaze_baseline_yaw;
          pitch = this.pitchEma - settings.gaze_baseline_pitch;

          const downThr = settings.notebook_mode
            ? Math.max(settings.gaze_pitch_down_threshold, 0.72)
            : settings.gaze_pitch_down_threshold;

          if (
            settings.enable_gaze_detection &&
            (Math.abs(yaw) > settings.gaze_yaw_threshold ||
              pitch < settings.gaze_pitch_up_threshold ||
              pitch > downThr)
          ) {
            lookingAway = true;
          }

          if (overlay) {
            this.drawFaceReticle(overlay, lm[1], le, re, lookingAway);
          }
        } else {
          this.hasFace = false;
        }
      }

      // 2. EfficientDet-Lite0 — phone & person fallback
      if (this.objectDetector && (settings.enable_phone_detection || !hasFace)) {
        const objRes = this.objectDetector.detectForVideo(video, t0);
        let phoneHit = false;
        for (const det of objRes.detections ?? []) {
          const cat = det.categories?.[0];
          if (!cat || !det.boundingBox) continue;
          const score = cat.score ?? 0;
          const label = cat.categoryName;
          const bb = det.boundingBox;
          const normBox: DetectionBox = {
            label: label === "cell phone" ? "phone" : label,
            score: Number(score.toFixed(2)),
            x: bb.originX / vw,
            y: bb.originY / vh,
            w: bb.width / vw,
            h: bb.height / vh,
          };

          if (label === "person" && score >= settings.person_confidence) {
            personDetected = true;
            boxes.push(normBox);
          } else if (label === "cell phone" && settings.enable_phone_detection && score >= settings.phone_confidence) {
            phoneHit = true;
            boxes.push(normBox);
          } else if ((label === "book" || label === "laptop") && score >= 0.52) {
            boxes.push(normBox);
          }
        }

        // 2-frame debounce eliminates single-frame false positives
        this.phoneHits = phoneHit
          ? Math.min(4, this.phoneHits + 1)
          : Math.max(0, this.phoneHits - 1);
        phoneDetected = this.phoneHits >= 2;
      }

      if (phoneDetected) statusText = "PHONE DETECTED";
      else if (!personDetected) statusText = "NO ONE AT DESK";
      else if (lookingAway) statusText = "LOOKING AWAY";
      else statusText = "LOCKED IN";
    } else if (this.modelStatus === "error") {
      personDetected = true;
      statusText = "VISION MODEL ERROR";
    } else {
      personDetected = true;
      statusText = "LOADING ~8MB MODEL...";
    }

    if (overlay) {
      this.drawBoxes(overlay, boxes, !hasFace);
    }

    const latencyMs = performance.now() - t0;
    return {
      telemetry: {
        camera_active: true,
        person: personDetected,
        phone: phoneDetected,
        looking_away: lookingAway,
        camera_blocked: cameraBlocked,
        has_face: hasFace,
        yaw: Number(yaw.toFixed(3)),
        pitch: Number(pitch.toFixed(3)),
        fps: Number(this.fpsEma.toFixed(1)),
        latency_ms: Number(latencyMs.toFixed(1)),
        model_status: this.modelStatus,
        status_text: statusText,
      },
      boxes,
      rawYaw,
      rawPitch,
    };
  }

  private checkTamper(video: HTMLVideoElement): { isDarkOrCovered: boolean; isFrozen: boolean } {
    if (!this.probeCtx) return { isDarkOrCovered: false, isFrozen: false };
    const { width, height } = this.probeCanvas;
    this.probeCtx.drawImage(video, 0, 0, width, height);
    const data = this.probeCtx.getImageData(0, 0, width, height).data;
    const count = width * height;
    const gray = new Uint8Array(count);

    let sum = 0;
    let sumSq = 0;
    for (let i = 0; i < count; i++) {
      const g = (data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114) | 0;
      gray[i] = g;
      sum += g;
      sumSq += g * g;
    }
    const mean = sum / count;
    const std = Math.sqrt(Math.max(0, sumSq / count - mean * mean));
    const isDarkOrCovered = (mean < 8 && std < 6) || std < 3;

    let isFrozen = false;
    if (this.prevGray && this.prevGray.length === count) {
      let diff = 0;
      for (let i = 0; i < count; i++) diff += Math.abs(gray[i] - this.prevGray[i]);
      if (diff / count < 0.25) {
        this.frozenFrames += 1;
      } else {
        this.frozenFrames = 0;
      }
      isFrozen = this.frozenFrames >= 12;
    }
    this.prevGray = gray;
    return { isDarkOrCovered, isFrozen };
  }

  private drawFaceReticle(
    canvas: HTMLCanvasElement,
    nose: { x: number; y: number },
    le: { x: number; y: number },
    re: { x: number; y: number },
    lookingAway: boolean
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const color = lookingAway ? "#f59e0b" : "#34d399";
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1.5;

    // Eye line
    ctx.beginPath();
    ctx.moveTo(le.x * w, le.y * h);
    ctx.lineTo(re.x * w, re.y * h);
    ctx.stroke();

    // Nose anchor dot + subtle ring
    ctx.beginPath();
    ctx.arc(nose.x * w, nose.y * h, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.arc(nose.x * w, nose.y * h, 14, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawBoxes(canvas: HTMLCanvasElement, boxes: DetectionBox[], clearFirst: boolean) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    if (clearFirst) ctx.clearRect(0, 0, w, h);

    ctx.font = "600 11px 'JetBrains Mono', monospace";
    for (const b of boxes) {
      const x = b.x * w;
      const y = b.y * h;
      const bw = b.w * w;
      const bh = b.h * h;
      const color = b.label === "phone" ? "#ef4444" : b.label === "person" ? "#34d399" : "#a1a1aa";
      ctx.strokeStyle = color;
      ctx.lineWidth = b.label === "phone" ? 2 : 1.2;
      ctx.strokeRect(x, y, bw, bh);

      const tag = `${b.label.toUpperCase()} ${Math.round(b.score * 100)}%`;
      const tw = ctx.measureText(tag).width + 10;
      ctx.fillStyle = "rgba(9, 9, 11, 0.82)";
      ctx.fillRect(x, Math.max(0, y - 18), tw, 17);
      ctx.fillStyle = color;
      ctx.fillText(tag, x + 5, Math.max(12, y - 6));
    }
  }

  public dispose(): void {
    this.faceLandmarker?.close();
    this.objectDetector?.close();
    this.faceLandmarker = null;
    this.objectDetector = null;
    this.ready = false;
  }
}
