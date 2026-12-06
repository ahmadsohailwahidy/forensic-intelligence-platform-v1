import { FaceDetector, FilesetResolver } from "@mediapipe/tasks-vision";
import type { Result } from "./api";

export type Source = "webcam" | "sample-feed";
export type Reason = "operator_stop" | "device_disconnected" | "navigation" | "session_limit" | "setup_error" | "processing_error";
export type LivePayload = Required<Pick<Result,
  "width" | "height" | "duration_s" | "samples" | "detection_frames" | "max_faces" |
  "brightness" | "sharpness" | "inference_ms" | "sampling_fps" | "jitter_ms">> & { id: string; source: Source; reason: Reason };
export type Box = { originX: number; originY: number; width: number; height: number };

export async function openDetector() {
  const files = await FilesetResolver.forVisionTasks("/vision/wasm");
  return await FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: "/vision/blaze_face_short_range.tflite", delegate: "CPU" },
    runningMode: "VIDEO",
    minDetectionConfidence: 0.5,
  });
}

export function frameQuality(rgba: Uint8ClampedArray, width: number, height: number) {
  const gray = new Uint8Array(width * height);
  let total = 0;
  for (let index = 0; index < gray.length; index++) {
    const channel = index * 4;
    const value = Math.round(rgba[channel] * 0.299 + rgba[channel + 1] * 0.587 + rgba[channel + 2] * 0.114);
    gray[index] = value;
    total += value;
  }
  let sum = 0;
  let squares = 0;
  const count = (width - 2) * (height - 2);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      const laplacian = gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width] - 4 * gray[i];
      sum += laplacian;
      squares += laplacian * laplacian;
    }
  }
  return { brightness: total / gray.length, sharpness: Math.max(0, squares / count - (sum / count) ** 2) };
}

type FrameMeasurement = { at: number; faces: number; brightness: number; sharpness: number; inference_ms: number };

export class LiveMeasurements {
  private frames = 0;
  private detectionFrames = 0;
  private maxFaces = 0;
  private brightness = 0;
  private sharpness = 0;
  private inference = 0;
  private last = 0;
  private first = 0;
  private intervalMean = 0;
  private intervalSquares = 0;

  capture(frame: FrameMeasurement) {
    if (this.frames === 0) {
      this.first = frame.at;
    } else {
      const interval = frame.at - this.last;
      const delta = interval - this.intervalMean;
      this.intervalMean += delta / this.frames;
      this.intervalSquares += delta * (interval - this.intervalMean);
    }
    this.last = frame.at;
    this.frames++;
    this.detectionFrames += Number(frame.faces > 0);
    this.maxFaces = Math.max(this.maxFaces, frame.faces);
    this.brightness += frame.brightness;
    this.sharpness += frame.sharpness;
    this.inference += frame.inference_ms;
  }

  summary() {
    const round = (value: number) => Number(value.toFixed(2));
    const average = (total: number) => this.frames ? round(total / this.frames) : null;
    const elapsed = this.last - this.first;
    return {
      samples: this.frames, detection_frames: this.detectionFrames, max_faces: this.maxFaces,
      brightness: average(this.brightness), sharpness: average(this.sharpness), inference_ms: average(this.inference),
      sampling_fps: this.frames ? elapsed > 0 ? round((this.frames - 1) * 1000 / elapsed) : 0 : null,
      jitter_ms: this.frames > 1 ? round(Math.sqrt(Math.max(0, this.intervalSquares) / (this.frames - 1))) : null,
    };
  }
}

export function renderBoxes(overlay: HTMLCanvasElement, width: number, height: number, boxes: Box[]) {
  if (overlay.width !== width || overlay.height !== height) {
    overlay.width = width;
    overlay.height = height;
  }
  const ctx = overlay.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);
  ctx.lineWidth = Math.max(2, width / 300);
  ctx.strokeStyle = "#92f4d0";
  ctx.fillStyle = "rgba(97, 237, 191, 0.075)";
  for (const box of boxes) {
    ctx.fillRect(box.originX, box.originY, box.width, box.height);
    ctx.strokeRect(box.originX, box.originY, box.width, box.height);
  }
}
