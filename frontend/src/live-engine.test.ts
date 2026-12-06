import { describe, expect, it } from "vitest";
import { frameQuality, LiveMeasurements } from "./live-engine";

describe("quality measurement", () => {
  it("measures uniform gray with zero Laplacian variance", () => {
    const image = new Uint8ClampedArray(4 * 8 * 8).fill(82);
    expect(frameQuality(image, 8, 8)).toEqual({ brightness: 82, sharpness: 0 });
  });

  it("responds to a luminance edge", () => {
    const image = new Uint8ClampedArray(4 * 8 * 8);
    for (let y = 0; y < 8; y++) {
      image.fill(255, (y * 8 + 4) * 4, (y * 8 + 8) * 4);
    }
    const quality = frameQuality(image, 8, 8);
    expect(quality.brightness).toBe(127.5);
    expect(quality.sharpness).toBeGreaterThan(0);
  });
});

describe("live session aggregate", () => {
  it("summarizes counts and timing from sampled frames", () => {
    const metrics = new LiveMeasurements();
    expect(metrics.summary().sampling_fps).toBeNull();
    const frame = { faces: 1, brightness: 100, sharpness: 12, inference_ms: 3 };
    metrics.capture({ ...frame, at: 1000 });
    metrics.capture({ ...frame, at: 1100, faces: 0, brightness: 120 });
    metrics.capture({ ...frame, at: 1220, faces: 2, brightness: 140 });
    expect(metrics.summary()).toEqual({
      samples: 3, detection_frames: 2, max_faces: 2, brightness: 120, sharpness: 12,
      inference_ms: 3, sampling_fps: 9.09, jitter_ms: 10,
    });
  });
});
