"""100% local GPU-accelerated webcam focus analyzer using PyTorch + Torchvision."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import io
import math
import threading
import time
from typing import Any

import numpy as np
from PIL import Image

# COCO class IDs for ssdlite320_mobilenet_v3_large
COCO_PERSON = 1
COCO_CELL_PHONE = 77
COCO_LAPTOP = 73
COCO_BOOK = 84

# COCO 17 keypoint indices for keypointrcnn_resnet50_fpn
KP_NOSE = 0
KP_LEFT_EYE = 1
KP_RIGHT_EYE = 2
KP_LEFT_EAR = 3
KP_RIGHT_EAR = 4
KP_LEFT_SHOULDER = 5
KP_RIGHT_SHOULDER = 6


class LocalVisionEngine:
    """Runs local person, cell phone, head-gaze, and anti-cheat camera detection on CUDA/CPU."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._infer_lock = threading.Lock()
        self.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="vision_cuda")
        self._torch = None
        self._device = "cpu"
        self._detector = None
        self._pose_model = None
        self.model_status = "initializing"
        self.model_error = ""
        self._loading_started = False

        # Anti-cheat frame memory
        self._prev_gray: np.ndarray | None = None
        self._frozen_count = 0

        # Last raw gaze values for 1-click neutral calibration
        self._last_raw_yaw = 0.0
        self._last_raw_pitch = 0.0
        self._has_face = False

        # Smoothers to cut single-frame jitter
        self._yaw_ema = 0.0
        self._pitch_ema = 0.0
        self._phone_hits = 0

    def start_loading_async(self) -> None:
        with self._lock:
            if self._loading_started:
                return
            self._loading_started = True
        self.executor.submit(self._load_models)

    def _load_models(self) -> None:
        try:
            self.model_status = "loading_torch"
            import torch
            import torchvision
            from torchvision.models.detection import (
                KeypointRCNN_ResNet50_FPN_Weights,
                SSDLite320_MobileNet_V3_Large_Weights,
                keypointrcnn_resnet50_fpn,
                ssdlite320_mobilenet_v3_large,
            )

            self._torch = torch
            self._device = "cuda" if torch.cuda.is_available() else "cpu"

            self.model_status = "loading_detector"
            det_weights = SSDLite320_MobileNet_V3_Large_Weights.DEFAULT
            detector = ssdlite320_mobilenet_v3_large(weights=det_weights)
            detector.to(self._device).eval()

            # Warmup detector on dummy tensors (320x320 and live 480x360) before exposing to inference threads
            with self._infer_lock, torch.inference_mode():
                detector([torch.zeros((3, 320, 320), device=self._device)])
                detector([torch.zeros((3, 360, 480), device=self._device)])
            self._detector = detector

            self.model_status = "loading_pose"
            pose_weights = KeypointRCNN_ResNet50_FPN_Weights.DEFAULT
            pose_model = keypointrcnn_resnet50_fpn(weights=pose_weights)
            pose_model.to(self._device).eval()

            with self._infer_lock, torch.inference_mode():
                pose_model([torch.zeros((3, 360, 480), device=self._device)])
            self._pose_model = pose_model

            _ = torchvision.__version__
            self.model_status = "ready"
            self.model_error = ""
        except Exception as exc:
            # If pose model failed after detector succeeded, keep detector working!
            if self._detector is not None:
                self.model_status = "ready_basic"
                self.model_error = f"Pose model unavailable ({exc}); using person+phone detection."
            else:
                self.model_status = "error"
                self.model_error = str(exc)

    def get_calibration_sample(self) -> tuple[bool, float, float]:
        with self._lock:
            return self._has_face, round(self._last_raw_yaw, 4), round(self._last_raw_pitch, 4)

    def analyze_jpeg(self, jpeg_bytes: bytes, settings: dict[str, Any]) -> dict[str, Any]:
        """Decode JPEG frame and return normalized detections, head-pose metrics, and status."""
        t0 = time.perf_counter()
        try:
            img = Image.open(io.BytesIO(jpeg_bytes)).convert("RGB")
        except Exception as exc:
            return {
                "ok": False,
                "error": f"Invalid frame: {exc}",
                "model_status": self.model_status,
                "device": self._device,
            }

        w, h = img.size
        arr = np.array(img, dtype=np.uint8, copy=True)
        gray = arr.mean(axis=2)

        # --- Anti-cheat 1: covered/pitch-black/solid-color lens ---
        # Tuned so dim 11 PM bedrooms after JPEG compression don't falsely trigger CAMERA_BLOCKED
        mean_luma = float(gray.mean())
        std_luma = float(gray.std())
        is_dark_or_covered = (mean_luma < 8.0 and std_luma < 6.0) or (std_luma < 3.0)

        # --- Anti-cheat 2: frozen/spoofed static image ---
        is_frozen = False
        with self._lock:
            if self._prev_gray is not None and self._prev_gray.shape == gray.shape:
                diff = float(np.abs(gray - self._prev_gray).mean())
                if diff < 0.08:
                    self._frozen_count += 1
                else:
                    self._frozen_count = 0
                is_frozen = self._frozen_count >= 10
            self._prev_gray = gray.copy()

        camera_blocked = bool(is_dark_or_covered or is_frozen)

        boxes: list[dict[str, Any]] = []
        keypoints_out: list[dict[str, Any]] = []
        person_detected = False
        phone_detected = False
        looking_away = False
        yaw = 0.0
        pitch = 0.0
        raw_yaw = 0.0
        raw_pitch = 0.0
        has_face = False
        status_text = "Analyzing..."

        if camera_blocked:
            status_text = "CAMERA BLOCKED / FROZEN" if is_frozen else "CAMERA COVERED / TOO DARK"
        elif self.model_status in ("ready", "ready_basic") and self._detector is not None and self._torch is not None:
            torch = self._torch
            person_thr = float(settings.get("person_confidence", 0.45))
            phone_thr = float(settings.get("phone_confidence", 0.42))
            check_phone = bool(settings.get("enable_phone_detection", True))
            check_gaze = bool(settings.get("enable_gaze_detection", True))

            best_person_box = None
            best_person_score = 0.0
            phone_box_found = False

            with self._infer_lock, torch.inference_mode():
                tensor = torch.from_numpy(arr).permute(2, 0, 1).to(self._device, dtype=torch.float32) / 255.0
                det_out = self._detector([tensor])[0]

            d_boxes = det_out["boxes"].detach().cpu().numpy()
            d_labels = det_out["labels"].detach().cpu().numpy()
            d_scores = det_out["scores"].detach().cpu().numpy()

            for box, label, score in zip(d_boxes, d_labels, d_scores):
                x1, y1, x2, y2 = box
                lbl = int(label)
                sc = float(score)
                if lbl == COCO_PERSON and sc >= person_thr:
                    person_detected = True
                    area = max(0.0, (x2 - x1) * (y2 - y1))
                    if area > 0.02 * w * h and sc >= best_person_score:
                        best_person_score = sc
                        best_person_box = box
                    boxes.append({
                        "label": "person",
                        "score": round(sc, 2),
                        "x": round(float(x1 / w), 4),
                        "y": round(float(y1 / h), 4),
                        "w": round(float((x2 - x1) / w), 4),
                        "h": round(float((y2 - y1) / h), 4),
                    })
                elif lbl == COCO_CELL_PHONE and check_phone and sc >= phone_thr:
                    phone_box_found = True
                    boxes.append({
                        "label": "phone",
                        "score": round(sc, 2),
                        "x": round(float(x1 / w), 4),
                        "y": round(float(y1 / h), 4),
                        "w": round(float((x2 - x1) / w), 4),
                        "h": round(float((y2 - y1) / h), 4),
                    })
                elif lbl in (COCO_BOOK, COCO_LAPTOP) and sc >= 0.55:
                    boxes.append({
                        "label": "book" if lbl == COCO_BOOK else "laptop",
                        "score": round(sc, 2),
                        "x": round(float(x1 / w), 4),
                        "y": round(float(y1 / h), 4),
                        "w": round(float((x2 - x1) / w), 4),
                        "h": round(float((y2 - y1) / h), 4),
                    })

            # Require 2 consecutive frames of phone detection to filter single-frame false positives
            with self._lock:
                if phone_box_found:
                    self._phone_hits = min(4, self._phone_hits + 1)
                else:
                    self._phone_hits = max(0, self._phone_hits - 1)
                phone_detected = self._phone_hits >= 2

            # --- Keypoint head-pose gaze estimation ---
            if person_detected and check_gaze and self._pose_model is not None:
                with self._infer_lock, torch.inference_mode():
                    pose_out = self._pose_model([tensor])[0]

                p_scores = pose_out["scores"].detach().cpu().numpy()
                p_kps = pose_out["keypoints"].detach().cpu().numpy()
                p_kps_sc = pose_out["keypoints_scores"].detach().cpu().numpy()

                if len(p_scores) > 0 and float(p_scores[0]) >= 0.35:
                    kps = p_kps[0]
                    ksc = p_kps_sc[0]
                    names = ("nose", "l_eye", "r_eye", "l_ear", "r_ear", "l_shoulder", "r_shoulder")
                    for idx, name in enumerate(names):
                        kx, ky, kv = kps[idx]
                        score_k = float(ksc[idx])
                        if score_k > 0.0 and kv > 0.5:
                            keypoints_out.append({
                                "name": name,
                                "x": round(float(kx / w), 4),
                                "y": round(float(ky / h), 4),
                                "score": round(score_k, 2),
                            })

                    raw_yaw, raw_pitch, has_face, side_turn = self._estimate_head_pose(kps, ksc, best_person_box)
                    with self._lock:
                        if has_face:
                            self._last_raw_yaw = raw_yaw
                            self._last_raw_pitch = raw_pitch
                            self._has_face = True
                            self._yaw_ema = 0.55 * raw_yaw + 0.45 * self._yaw_ema
                            self._pitch_ema = 0.55 * raw_pitch + 0.45 * self._pitch_ema
                        else:
                            self._has_face = False

                    base_yaw = float(settings.get("gaze_baseline_yaw", 0.0))
                    base_pitch = float(settings.get("gaze_baseline_pitch", 0.0))
                    yaw = self._yaw_ema - base_yaw
                    pitch = self._pitch_ema - base_pitch

                    yaw_thr = float(settings.get("gaze_yaw_threshold", 0.34))
                    pitch_up_thr = float(settings.get("gaze_pitch_up_threshold", -0.35))
                    pitch_down_thr = float(settings.get("gaze_pitch_down_threshold", 0.55))
                    if settings.get("notebook_mode", True):
                        pitch_down_thr = max(pitch_down_thr, 0.72)

                    if side_turn:
                        looking_away = True
                    elif has_face:
                        if abs(yaw) > yaw_thr or pitch < pitch_up_thr or pitch > pitch_down_thr:
                            looking_away = True
                    else:
                        # Person detected (maybe back turned or head hidden/turned completely away!)
                        looking_away = True

            # Human-readable live status
            if phone_detected:
                status_text = "PHONE DETECTED"
            elif not person_detected:
                status_text = "NO ONE AT DESK"
            elif looking_away:
                status_text = "LOOKING AWAY"
            else:
                status_text = "LOCKED IN"
        elif self.model_status == "error":
            person_detected = False
            status_text = f"AI error: {self.model_error[:60]}"
        else:
            # While models are still downloading/loading, don't falsely accuse user of leaving!
            person_detected = True
            status_text = f"AI loading ({self.model_status})..."

        latency_ms = (time.perf_counter() - t0) * 1000.0
        return {
            "ok": True,
            "person": bool(person_detected),
            "phone": bool(phone_detected),
            "looking_away": bool(looking_away),
            "camera_blocked": bool(camera_blocked),
            "yaw": round(float(yaw), 3),
            "pitch": round(float(pitch), 3),
            "has_face": bool(has_face),
            "mean_luma": round(mean_luma, 1),
            "boxes": boxes,
            "keypoints": keypoints_out,
            "status_text": status_text,
            "model_status": self.model_status,
            "model_error": self.model_error,
            "device": self._device,
            "latency_ms": round(latency_ms, 1),
        }

    def _estimate_head_pose(
        self, kps: np.ndarray, ksc: np.ndarray, person_box: np.ndarray | None
    ) -> tuple[float, float, bool, bool]:
        """Estimate normalized head yaw & pitch from COCO nose/eyes/ears keypoints."""
        nose = kps[KP_NOSE]
        le = kps[KP_LEFT_EYE]
        re = kps[KP_RIGHT_EYE]
        lear = kps[KP_LEFT_EAR]
        rear = kps[KP_RIGHT_EAR]

        nose_ok = float(ksc[KP_NOSE]) > 0.0
        le_ok = float(ksc[KP_LEFT_EYE]) > 0.0
        re_ok = float(ksc[KP_RIGHT_EYE]) > 0.0
        lear_ok = float(ksc[KP_LEFT_EAR]) > 0.5
        rear_ok = float(ksc[KP_RIGHT_EAR]) > 0.5

        if not (le_ok and re_ok):
            # If only one eye & one ear seen clearly without the other eye -> likely turned sideways
            if nose_ok and ((le_ok and not re_ok and lear_ok and not rear_ok) or (re_ok and not le_ok and rear_ok and not lear_ok)):
                return (0.75 if le_ok else -0.75), 0.0, True, True
            return 0.0, 0.0, False, False

        eye_mid_x = float((le[0] + re[0]) / 2.0)
        eye_mid_y = float((le[1] + re[1]) / 2.0)
        eye_dist = max(8.0, math.hypot(float(re[0] - le[0]), float(re[1] - le[1])))

        if nose_ok:
            # Horizontal offset normalized by inter-ocular distance:
            # straight ahead ~ 0.0; turned left/right ~ +-0.35 to +-1.2
            yaw = float((nose[0] - eye_mid_x) / eye_dist)
            pitch = float((nose[1] - eye_mid_y) / eye_dist)
        else:
            yaw = 0.0
            pitch = 0.0

        # Boost signal if one ear is strongly visible and the other vanished completely
        side_turn = False
        if lear_ok and not rear_ok and abs(yaw) > 0.25:
            side_turn = True
        elif rear_ok and not lear_ok and abs(yaw) > 0.25:
            side_turn = True

        # Sanity clamp
        yaw = max(-1.5, min(1.5, yaw))
        pitch = max(-1.0, min(1.8, pitch))

        # Ignore tiny far-away background faces if box exists and is tiny
        if person_box is not None and (person_box[2] - person_box[0]) < 25:
            return 0.0, 0.0, False, False

        return yaw, pitch, True, side_turn
