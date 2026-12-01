import { execFileSync, spawn } from "node:child_process";
import { join } from "node:path";

/**
 * Windows setup programs and Playwright launch additional processes. A Node
 * child-process timeout only kills the direct child and leaves their files open.
 * @param {string} file
 * @param {string[]} args
 * @param {{timeout: number, env?: NodeJS.ProcessEnv, rejectDiagnostics?: boolean}} options
 */
export async function runWindowsProcess(
  file,
  args,
  { timeout, env = process.env, rejectDiagnostics = false },
) {
  const child = spawn(file, args, {
    env,
    windowsHide: true,
    stdio: rejectDiagnostics ? ["ignore", "pipe", "pipe"] : "inherit",
  });
  let diagnostics = "";
  for (const stream of [child.stdout, child.stderr])
    stream?.setEncoding("utf8").on("data", (chunk) => {
      diagnostics += chunk;
    });

  await new Promise((resolve, reject) => {
    const deadline = setTimeout(() => {
      if (child.pid === undefined) return;
      try {
        execFileSync(
          join(
            process.env.SystemRoot ?? "C:\\Windows",
            "System32",
            "taskkill.exe",
          ),
          ["/PID", String(child.pid), "/T", "/F"],
          { windowsHide: true, timeout: 90_000, stdio: "pipe" },
        );
      } catch (cause) {
        reject(
          new Error(
            `Could not stop the timed-out process tree for ${file} (PID ${child.pid}).`,
            { cause },
          ),
        );
        return;
      }
      reject(
        new Error(
          `Timed out after ${timeout} ms and stopped the process tree for ${file}.`,
        ),
      );
    }, timeout);
    child.once("error", (error) => {
      clearTimeout(deadline);
      reject(error);
    });
    child.once("close", (code) => {
      clearTimeout(deadline);
      if (code !== 0 || diagnostics.trim())
        reject(
          new Error(diagnostics.trim() || `${file} exited with code ${code}.`),
        );
      else resolve(undefined);
    });
  });
}
