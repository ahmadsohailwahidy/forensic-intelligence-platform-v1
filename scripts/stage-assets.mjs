import { cp, mkdir, readdir } from "node:fs/promises";

const at = (path) => new URL(path, import.meta.url);
await mkdir(at("../frontend/public/vision/wasm/"), { recursive: true });
await mkdir(at("../frontend/public/samples/"), { recursive: true });
await cp(at("../assets/blaze_face_short_range.tflite"), at("../frontend/public/vision/blaze_face_short_range.tflite"));
await cp(at("../assets/samples/"), at("../frontend/public/samples/"), { recursive: true });
for (const filename of await readdir(at("../node_modules/@mediapipe/tasks-vision/wasm/"))) {
  if (/\.(js|wasm)$/.test(filename)) {
    await cp(at("../node_modules/@mediapipe/tasks-vision/wasm/" + filename), at("../frontend/public/vision/wasm/" + filename));
  }
}
