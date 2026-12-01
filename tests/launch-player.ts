import type { _electron } from "@playwright/test";

export function launchPlayer(
  electron: typeof _electron,
  profile: string,
  source = "http://127.0.0.1:1",
) {
  const executablePath = process.env.AUDIOCOMPANION_EXECUTABLE;
  return electron.launch({
    ...(executablePath ? { executablePath, args: [] } : { args: ["."] }),
    env: {
      ...process.env,
      AUDIOCOMPANION_USER_DATA: profile,
      AUDIOCOMPANION_TEST_SOURCE: source,
    },
    timeout: 90_000,
  });
}
