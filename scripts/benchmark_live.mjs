import { chromium } from "@playwright/test";

const browser = await chromium.launch({ executablePath: process.env.FORENSIGHT_CHROMIUM });
try {
  const origin = process.env.FORENSIGHT_TEST_URL || "http://localhost:3000";
  const page = await browser.newPage();
  await page.goto(origin);
  await page.getByRole("button", { name: "Operator", exact: true }).click();
  await page.getByRole("link", { name: "Open Real-Time Lab" }).click();
  const runs = [];
  for (let trial = 0; trial < 3; trial++) {
    await page.getByRole("button", { name: "Use sample feed" }).click();
    const stop = page.getByRole("button", { name: "Stop and save" });
    await stop.waitFor();
    await page.waitForTimeout(6200);
    const saved = page.waitForResponse(response => response.url().endsWith("/api/live") && response.request().method() === "POST");
    await stop.click();
    const response = await saved;
    if (!response.ok()) throw new Error("Live benchmark failed to save a session.");
    const run = await response.json();
    if (!run.result.samples) throw new Error("Live benchmark did not measure any frames.");
    runs.push({ status: run.status, source: run.source, ...run.result });
    await page.getByRole("link", { name: "Open saved session" }).waitFor();
  }
  console.log(JSON.stringify({ browser: browser.version(), input: "Bundled scan-sequence.mp4, played in browser", runs }, null, 2));
} finally {
  await browser.close();
}
