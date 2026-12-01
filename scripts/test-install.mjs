import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const sandbox = await mkdtemp(join(tmpdir(), "audioCompanion-install-"));
const destination = join(sandbox, "audioCompanion");
const uninstaller = join(destination, "unins000.exe");
const unattended = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"];
const options = /** @type {const} */ ({
  stdio: "inherit",
  windowsHide: true,
  timeout: 15 * 60_000,
});
try {
  execFileSync(
    resolve("out/audioCompanion-Setup-x64.exe"),
    [
      ...unattended,
      "/NOICONS",
      `/DIR=${destination}`,
      // Inno keys upgrade and uninstall information by AppId. Isolate this install
      // from the listener's copy and other concurrent verification runs.
      `/InstanceSuffix=-${randomUUID()}`,
    ],
    options,
  );
  execFileSync(
    process.execPath,
    ["node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)],
    {
      ...options,
      timeout: 30 * 60_000,
      env: {
        ...process.env,
        AUDIOCOMPANION_EXECUTABLE: join(destination, "audioCompanion.exe"),
      },
    },
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
if (existsSync(uninstaller)) execFileSync(uninstaller, unattended, options);
if (existsSync(join(destination, "audioCompanion.exe")))
  throw new Error(`Uninstall left the player at ${destination}.`);
await rm(sandbox, { recursive: true, force: true, maxRetries: 3 });
