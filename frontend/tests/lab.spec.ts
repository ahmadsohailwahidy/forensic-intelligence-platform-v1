import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

async function login(page: Page, role: "Operator" | "Analyst" | "Administrator") {
  await page.goto("/");
  await page.getByRole("button", { name: role, exact: true }).click();
  await expect(page.getByRole("heading", { name: "Research workspace", exact: true })).toBeVisible();
}

test("offline reference image, sampled video, and invalid upload", async ({ page }) => {
  await login(page, "Operator");
  await page.getByRole("link", { name: "Open Offline Lab" }).click();
  await page.getByRole("button", { name: /Studio portrait/ }).click();
  await page.getByRole("button", { name: "Analyze media" }).click();
  await expect(page.getByRole("heading", { name: "Offline measurements" })).toBeVisible();
  await expect(page.getByText("1 / 1", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Scan sequence/ }).click();
  await page.getByRole("button", { name: "Analyze media" }).click();
  await page.getByText("Sampled frame measurements (24)").click();
  await expect(page.getByRole("columnheader", { name: "Inference (ms)" })).toBeVisible();
  await page.getByLabel("Upload synthetic media").setInputFiles({
    name: "invalid.png", mimeType: "image/png", buffer: Buffer.from("invalid"),
  });
  await expect(page.getByRole("button", { name: "Analyze media" })).toBeDisabled();
  await page.getByRole("checkbox", { name: /I confirm/ }).check();
  await page.getByRole("button", { name: "Analyze media" }).click();
  await expect(page.getByRole("alert")).toContainText("does not match its extension");
});

test("sample feed, webcam stop, and device disconnect", async ({ page }) => {
  await login(page, "Operator");
  await page.getByRole("link", { name: "Open Real-Time Lab" }).click();
  await page.getByRole("button", { name: "Use sample feed" }).click();
  await expect(page.getByText("Processing", { exact: true })).toBeVisible();
  await expect(page.getByText("Faces in view").locator("..")).toHaveText("Faces in view1");
  await page.getByRole("button", { name: "Stop and save" }).click();
  await page.getByRole("link", { name: "Open saved session" }).click();
  await expect(page.getByText("Reference video feed", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Real-Time Lab", exact: true }).click();
  await page.getByRole("button", { name: "Start webcam" }).click();
  await expect(page.getByRole("button", { name: "Stop and save" })).toBeVisible();
  await expect.poll(() => page.getByText("Samples measured").locator("..").locator("strong").innerText()).not.toMatch(/^[–0]$/);
  await page.evaluate(() => {
    const stream = document.querySelector("video")?.srcObject as MediaStream | null;
    stream?.getVideoTracks()[0].dispatchEvent(new Event("ended"));
  });
  await expect(page.getByRole("alert")).toContainText("camera disconnected");
  await page.getByRole("link", { name: "Open saved session" }).click();
  await expect(page.getByText("Interrupted", { exact: true })).toBeVisible();
  await expect(page.getByText("Camera disconnected", { exact: true })).toBeVisible();
});

test("camera permission denial is recorded", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException("Denied", "NotAllowedError"); };
  });
  await login(page, "Operator");
  await page.getByRole("link", { name: "Open Real-Time Lab" }).click();
  await page.getByRole("button", { name: "Start webcam" }).click();
  await expect(page.getByRole("alert")).toContainText("Camera access was denied");
  await page.getByRole("link", { name: "Open saved session" }).click();
  await expect(page.getByText("Failed", { exact: true })).toBeVisible();
});

test("register and verify evidence, then review and export an independent report", async ({ page }) => {
  await login(page, "Operator");
  await page.getByRole("link", { name: "Evidence Vault", exact: true }).click();
  await page.getByRole("link", { name: "Register evidence" }).click();
  await page.getByLabel("Title", { exact: true }).fill("Browser calibration evidence");
  await page.getByLabel("Provenance", { exact: true }).fill("Generated geometric calibration image.");
  await page.getByLabel("Evidence file").setInputFiles("assets/samples/calibration-grid.png");
  await page.getByRole("checkbox", { name: /I confirm/ }).check();
  await page.getByRole("button", { name: "Register evidence" }).click();
  await page.getByRole("button", { name: "Verify SHA-256" }).click();
  await expect(page.getByText("The stored file matches the registered digest.")).toBeVisible();
  await page.getByRole("link", { name: "Analyze in Offline Lab" }).click();
  await page.getByRole("button", { name: "Analyze media" }).click();
  await page.getByRole("link", { name: "Open saved experiment" }).click();
  const runUrl = page.url();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Analyst", exact: true }).click();
  await page.goto(runUrl);
  await page.getByLabel("Review note").fill("The calibration file has no constructed face. This run recorded no detections.");
  await page.getByRole("button", { name: "Save review" }).click();
  await expect(page.getByText(/This run recorded no detections/)).toBeVisible();
  await page.getByRole("link", { name: "Research Reports", exact: true }).click();
  await page.getByRole("link", { name: "Offline", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Offline report" })).toBeVisible();
  const exportPromise = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV" }).click();
  const exported = await exportPromise;
  expect(exported.suggestedFilename()).toBe("forensight-offline-report.csv");
  const csv = readFileSync(await exported.path(), "utf8");
  expect(csv).toContain("offline,measurement");
  expect(csv).not.toContain("live,measurement");
});

test("predefined scenario outcomes and administrator account creation", async ({ page }) => {
  await login(page, "Operator");
  await page.getByRole("link", { name: "Matching Lab", exact: true }).click();
  await page.getByRole("button", { name: /Incomplete specimen/ }).click();
  await page.getByRole("button", { name: "Run simulation" }).click();
  await expect(page.getByRole("heading", { name: "Simulation results" })).toBeVisible();
  await expect(page.getByText("The computed outcome agrees with the predefined scenario.")).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Administrator", exact: true }).click();
  await page.getByRole("link", { name: "Administration", exact: true }).click();
  await page.getByRole("button", { name: "New account" }).click();
  await page.getByLabel("Display name").fill("Browser QA Reviewer");
  await page.getByLabel("Username").fill("qa_" + Date.now().toString(36));
  await page.getByRole("combobox", { name: "Role", exact: true }).selectOption("analyst");
  await page.getByLabel("Password", { exact: true }).fill("ForenSight-Test-Account!");
  await page.getByRole("button", { name: "Save account" }).click();
  await expect(page.getByText("Account saved.")).toBeVisible();
  await page.getByRole("link", { name: "Audit log", exact: true }).click();
  await expect(page.getByText("account.created", { exact: true }).first()).toBeVisible();
});

test("dashboard and mobile navigation fit their viewports", async ({ page }) => {
  await login(page, "Operator");
  const output = process.env.FORENSIGHT_TEST_SCREENSHOT;
  if (output) await page.screenshot({ path: output });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toBeVisible();
  await page.getByRole("link", { name: "Synthetic Dataset", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Synthetic dataset" })).toBeVisible();
  const sizes = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(sizes[0]).toBe(sizes[1]);
});
