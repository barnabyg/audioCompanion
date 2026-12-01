import { resolve } from "node:path";
import { defineConfig } from "@playwright/test";

// Playwright forces worker colors. Translate NO_COLOR before workers inherit
// both flags and Node reports a conflicting-color warning on startup.
if (process.env.NO_COLOR) {
  process.env.FORCE_COLOR = "0";
  Reflect.deleteProperty(process.env, "NO_COLOR");
}

if (process.env.npm_lifecycle_event === "test:package") {
  process.env.AUDIOCOMPANION_EXECUTABLE = resolve(
    "out/audioCompanion-win32-x64/audioCompanion.exe",
  );
}

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  maxFailures: process.env.CI ? 1 : 0,
  // The relaunch scenario starts three Windows processes and waits for each window.
  timeout: 15 * 60_000,
  globalTimeout: 20 * 60_000,
  use: { actionTimeout: 30_000 },
  expect: { timeout: 30_000 },
  reporter: "list",
});
