import { defineConfig } from "@playwright/test";

const video = process.env.FORENSIGHT_TEST_CAMERA;

export default defineConfig({
  testDir: "./frontend/tests",
  timeout: 60_000,
  expect: { timeout: 12_000 },
  workers: 1,
  use: {
    baseURL: process.env.FORENSIGHT_TEST_URL || "http://localhost:3000",
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
    launchOptions: {
      executablePath: process.env.FORENSIGHT_CHROMIUM,
      args: [
        "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
        ...(video ? ["--use-file-for-fake-video-capture=" + video] : []),
      ],
    },
  },
});
