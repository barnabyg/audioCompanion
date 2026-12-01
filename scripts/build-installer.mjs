import { runWindowsProcess } from "./windows-process.mjs";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const compilerRelease =
  "https://github.com/jrsoftware/issrc/releases/download/is-7_1_1/innosetup-7.1.1-x64.exe";
const compilerSha256 =
  "8a5a6711c3766a6e5fb74f280ba0e3551e719ce94538d901fdbd1f8f9920b3f0";
const out = resolve("out");
await mkdir(out, { recursive: true });
const buildTools = await mkdtemp(join(out, "installer-tools-"));
try {
  const response = await fetch(compilerRelease, {
    signal: AbortSignal.timeout(5 * 60_000),
  });
  if (!response.ok)
    throw new Error(`Compiler download failed (${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(bytes).digest("hex") !== compilerSha256)
    throw new Error("Inno Setup compiler checksum mismatch.");
  const bootstrap = join(buildTools, "compiler-setup.exe");
  await writeFile(bootstrap, bytes);
  await runWindowsProcess(
    bootstrap,
    [
      "/PORTABLE=1",
      "/CURRENTUSER",
      "/VERYSILENT",
      "/SUPPRESSMSGBOXES",
      "/NORESTART",
      "/NOICONS",
      `/DIR=${buildTools}`,
    ],
    { timeout: 15 * 60_000 },
  );
  const { version } = JSON.parse(await readFile("package.json", "utf8"));
  await runWindowsProcess(
    join(buildTools, "ISCC.exe"),
    [
      "--quiet",
      "--messages-jsonl",
      `/DAppVersion=${version}`,
      "scripts/windows.iss",
    ],
    { timeout: 15 * 60_000, rejectDiagnostics: true },
  );
} finally {
  await rm(buildTools, { recursive: true, force: true, maxRetries: 3 });
}
