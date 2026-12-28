import { execFile } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { promisify } from "node:util";
import { launchPlayer } from "./launch-player";
import {
  expect,
  test as base,
  type ElectronApplication,
  type Page,
} from "@playwright/test";

const lantern = "The Lantern Keeper";
const orchard = "The Winter Orchard";
const crossing = "The Ferry Crossing";

interface Session {
  app: ElectronApplication;
  page: Page;
}

const test = base.extend<{ launch: () => Promise<Session> }>({
  launch: async ({ playwright }, use, testInfo) => {
    const profile = testInfo.outputPath("listener");
    await mkdir(profile, { recursive: true });
    const applications = new Set<ElectronApplication>();

    try {
      await use(async () => {
        const app = await launchPlayer(playwright._electron, profile);
        applications.add(app);
        app.once("close", () => applications.delete(app));
        const page = await app.firstWindow();
        return { app, page };
      });
    } finally {
      await Promise.all(Array.from(applications, (app) => app.close()));
    }
  },
});

async function currentTime(page: Page): Promise<number> {
  return page
    .locator("audio")
    .evaluate((audio: HTMLAudioElement) => audio.currentTime);
}

async function expectRecording(
  page: Page,
  title: string,
  duration: number,
): Promise<void> {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(title);
  await expect(
    page.getByRole("button", { name: "Play", exact: true }),
  ).toBeEnabled();
  await expect
    .poll(() =>
      page
        .locator("audio")
        .evaluate((audio: HTMLAudioElement) =>
          audio.readyState >= HTMLMediaElement.HAVE_METADATA && audio.paused
            ? audio.duration
            : 0,
        ),
    )
    .toBeCloseTo(duration, 0);
}

async function startAndHear(page: Page, bookmark?: number): Promise<void> {
  const initial = await currentTime(page);
  const audio = page.locator("audio");
  await audio.evaluate((media: HTMLAudioElement) => {
    delete media.dataset.startedAt;
    media.addEventListener(
      "playing",
      () => {
        media.dataset.startedAt = String(media.currentTime);
      },
      { once: true },
    );
  });
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible();
  const startedAt = Number.parseFloat(
    (await audio.getAttribute("data-started-at")) ?? "",
  );
  expect(Math.abs(startedAt - (bookmark ?? initial))).toBeLessThanOrEqual(1);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(initial + 0.5);
}

async function seekThroughPlayer(page: Page, fraction: number): Promise<void> {
  const slider = page.getByRole("slider", { name: "Playback position" });
  const box = await slider.boundingBox();
  if (!box) throw new Error("Playback position slider is not visible");
  await slider.click({
    position: { x: box.width * fraction, y: box.height / 2 },
  });
  await expect.poll(() => currentTime(page)).toBeGreaterThan(5);
}

async function expectBookmark(page: Page, saved: number): Promise<void> {
  await expect
    .poll(async () => Math.abs((await currentTime(page)) - saved))
    .toBeLessThanOrEqual(1);
}

test("archiving and restoring keeps the shelf, finished state and bookmarks across launches", async ({
  launch,
}) => {
  const { page, app } = await launch();
  await startAndHear(page);
  await page.getByRole("button", { name: orchard }).click();
  await seekThroughPlayer(page, 0.45);
  await startAndHear(page);
  await expect(page.locator("#shelf button").first()).toHaveAttribute(
    "data-id",
    "orchard",
  );
  const bookmark = await currentTime(page);
  await page.getByRole("button", { name: "Archive book" }).click();
  await expectRecording(page, lantern, 52.01);
  await expect(page.locator("#shelf")).not.toContainText(orchard);
  await page.getByRole("button", { name: crossing }).click();
  await page.getByRole("button", { name: "2. The Parcel" }).click();
  await seekThroughPlayer(page, 0.96);
  await startAndHear(page);
  await expect(
    page.getByRole("button", { name: /The Ferry Crossing.*Finished/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Archive book" }).click();
  await app.close();
  const reopened = await launch();
  const shelf = reopened.page.locator("#shelf");
  await expect(shelf.getByRole("button")).toHaveCount(2);
  await expectRecording(reopened.page, lantern, 52.01);
  const archive = reopened.page.getByRole("button", { name: "Archive book" });
  await archive.click();
  await archive.click();
  await expect(
    reopened.page.getByRole("heading", { name: "Discover", exact: true }),
  ).toBeVisible();
  await reopened.app.close();
  const restored = (await launch()).page;
  await expect(
    restored.getByRole("heading", { name: "Discover", exact: true }),
  ).toBeVisible();
  await restored.getByRole("button", { name: "Library", exact: true }).click();
  await restored.getByText("Archived books", { exact: true }).click();
  await restored.getByRole("button", { name: `Restore ${orchard}` }).click();
  await expectRecording(restored, orchard, 45.56);
  await expectBookmark(restored, bookmark);
  await restored.getByRole("button", { name: `Restore ${crossing}` }).click();
  await expect(
    restored.getByRole("button", { name: /The Ferry Crossing.*Finished/ }),
  ).toBeVisible();
});

test("deleting an archived sample requires confirmation and persists across launches", async ({
  launch,
}) => {
  const { page, app } = await launch();
  await page.getByText("Archived books", { exact: true }).click();
  await expect(page.getByText("No archived books.")).toBeVisible();
  await page.getByRole("button", { name: orchard, exact: true }).click();
  await page.getByRole("button", { name: "Archive book" }).click();
  const remove = page.getByRole("button", { name: `Delete ${orchard}` });
  await remove.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(remove).toBeVisible();
  await remove.click();
  await page.getByRole("button", { name: "Delete book", exact: true }).click();
  await expect(page.getByText("No archived books.")).toBeVisible();
  await app.close();
  const reopened = (await launch()).page;
  await reopened.getByText("Archived books", { exact: true }).click();
  await expect(reopened.getByText("No archived books.")).toBeVisible();
  await expect(reopened.locator("#shelf")).not.toContainText(orchard);
});

test("a chaptered book crosses files, resumes the right chapter and stays finished on reopening", async ({
  launch,
}) => {
  const { app, page } = await launch();
  await page.getByRole("button", { name: crossing }).click();
  const chapters = page.getByRole("list", { name: "Chapters" });
  await expect(page.locator("#duration")).toHaveText("0:39");
  expect(
    Number(await page.getByRole("slider").getAttribute("max")),
  ).toBeCloseTo(39.26, 1);
  const buttons = chapters.getByRole("button");
  await expect(buttons).toHaveText(["1. The Bell", "2. The Parcel"]);
  await buttons.nth(1).click();
  await expect(buttons.nth(1)).toHaveAttribute("aria-current", "true");
  await expectRecording(page, crossing, 20.14);
  // Inspect the backward seek while paused, then let playback cross the boundary.
  await seekThroughPlayer(page, 0.44);
  await expectBookmark(page, 17);
  await expect(buttons.first()).toHaveAttribute("aria-current", "true");
  await expect(page.locator("audio")).toHaveAttribute(
    "src",
    /crossing-1\.mp3$/,
  );
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(buttons.nth(1)).toHaveAttribute("aria-current", "true");
  await expect(page.locator("audio")).toHaveAttribute(
    "src",
    /crossing-2\.mp3$/,
  );
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1);
  await seekThroughPlayer(page, 0.75);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const bookmark = await currentTime(page);
  await app.close();

  const resumed = await launch();
  await expectRecording(resumed.page, crossing, 20.14);
  await expect(
    resumed.page.getByRole("button", { name: "2. The Parcel" }),
  ).toHaveAttribute("aria-current", "true");
  await expect(resumed.page.locator("audio")).toHaveAttribute(
    "src",
    /crossing-2\.mp3$/,
  );
  await expectBookmark(resumed.page, bookmark);
  await expect(resumed.page.locator("#elapsed")).toHaveText(
    `0:${Math.floor(19.121633 + bookmark)}`,
  );
  await startAndHear(resumed.page, bookmark);
  await seekThroughPlayer(resumed.page, 0.94);
  await expect(
    resumed.page.getByRole("button", { name: /The Ferry Crossing.*Finished/i }),
  ).toBeVisible();
  await expect
    .poll(() =>
      resumed.page
        .locator("audio")
        .evaluate((media: HTMLAudioElement) => media.ended && media.paused),
    )
    .toBe(true);
  await resumed.app.close();

  const finished = await launch();
  await expect(
    finished.page.getByRole("button", {
      name: /The Ferry Crossing.*Finished/i,
    }),
  ).toBeVisible();
  await finished.page
    .getByRole("button", { name: "Play", exact: true })
    .click();
  await expect(finished.page.locator("audio")).toHaveAttribute(
    "src",
    /crossing-1\.mp3$/,
  );
  await expect.poll(() => currentTime(finished.page)).toBeGreaterThan(0.5);
  await expect(
    finished.page.getByRole("button", { name: crossing, exact: true }),
  ).toBeVisible();
});

test("seeking into another chapter keeps the book playing", async ({
  launch,
}) => {
  const { page } = await launch();
  await page.getByRole("button", { name: crossing }).click();
  await startAndHear(page);
  await seekThroughPlayer(page, 0.7);
  await expect(
    page.getByRole("button", { name: "2. The Parcel" }),
  ).toHaveAttribute("aria-current", "true");
  await expect(page.locator("audio")).toHaveAttribute(
    "src",
    /crossing-2\.mp3$/,
  );
  const offset = await currentTime(page);
  expect(offset).toBeGreaterThan(7);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(offset + 0.5);
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible();
});

test("a chapter can be selected again after its file becomes available", async ({
  launch,
}) => {
  const { app, page } = await launch();
  await page.getByRole("button", { name: crossing }).click();
  await app.evaluate(({ session }) => {
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ["file:///*/crossing-2.mp3"] },
      (_request, reply) => reply({ cancel: true }),
    );
  });
  const second = page.getByRole("button", { name: "2. The Parcel" });
  await second.click();
  await expect(page.getByRole("status")).toHaveText(
    "This recording could not be opened.",
  );
  await app.evaluate(({ session }) =>
    session.defaultSession.webRequest.onBeforeRequest(null),
  );
  await second.click();
  await expectRecording(page, crossing, 20.14);
  await expect(page.getByRole("status")).toBeEmpty();
  await startAndHear(page);
});

test("one press resumes the last-played recording and each book keeps its own place", async ({
  launch,
}) => {
  const first = await launch();
  // Hold periodic JavaScript timers while the native audio clock runs. This
  // isolates the clean-exit save from the crash recovery checkpoint.
  await first.page.clock.install({ time: new Date("2025-01-01T00:00:00Z") });
  await first.page.reload();
  await first.page.clock.pauseAt(new Date("2025-01-01T00:01:00Z"));
  await first.page.getByRole("button", { name: new RegExp(lantern) }).click();
  await expectRecording(first.page, lantern, 52.01);
  await seekThroughPlayer(first.page, 0.24);
  await startAndHear(first.page);
  await first.page.getByRole("button", { name: "Pause", exact: true }).click();
  const savedA = await currentTime(first.page);

  await first.page.getByRole("button", { name: new RegExp(orchard) }).click();
  await expectRecording(first.page, orchard, 45.56);
  await seekThroughPlayer(first.page, 0.6);
  const playStart = await currentTime(first.page);
  await startAndHear(first.page);
  await expect
    .poll(() => currentTime(first.page))
    .toBeGreaterThan(playStart + 2);
  const savedB = await currentTime(first.page);
  expect(savedB - savedA).toBeGreaterThan(5);
  await first.app.close();

  const second = await launch();
  await expectRecording(second.page, orchard, 45.56);
  await expectBookmark(second.page, savedB);
  await startAndHear(second.page, savedB);
  const beforeSwitch = await currentTime(second.page);
  await second.page.getByRole("button", { name: new RegExp(lantern) }).click();
  await expectRecording(second.page, lantern, 52.01);
  await expectBookmark(second.page, savedA);
  await second.app.close();

  const third = await launch();
  await expectRecording(third.page, orchard, 45.56);
  await expectBookmark(third.page, beforeSwitch);
  await third.page.getByRole("button", { name: new RegExp(lantern) }).click();
  await expectRecording(third.page, lantern, 52.01);
  await startAndHear(third.page, savedA);
});

test("forced termination loses at most five seconds of actual playback", async ({
  launch,
}) => {
  const first = await launch();
  await first.page.getByRole("button", { name: new RegExp(orchard) }).click();
  await expectRecording(first.page, orchard, 45.56);
  await startAndHear(first.page);
  await expect
    .poll(() => currentTime(first.page), { timeout: 45_000 })
    .toBeGreaterThan(8);
  const atTermination = await currentTime(first.page);
  const pid = first.app.process().pid;
  if (pid === undefined) throw new Error("Electron process has no PID");

  // Kill the test-owned Windows process tree, bypassing Electron's quit handlers.
  await Promise.all([
    first.app.waitForEvent("close"),
    promisify(execFile)("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
      timeout: 30_000,
    }),
  ]);

  const second = await launch();
  await expectRecording(second.page, orchard, 45.56);
  await expect
    .poll(async () =>
      Math.abs((await currentTime(second.page)) - atTermination),
    )
    .toBeLessThanOrEqual(5);
  await startAndHear(second.page);
});

test("a failed bookmark write leaves playback usable and a later save recovers", async ({
  launch,
}) => {
  const { app, page } = await launch();
  await expectRecording(page, lantern, 52.01);
  async function rejectWrites(enabled: boolean) {
    await app.evaluate(({ app }, reject) => {
      const sqlite = process.getBuiltinModule(
        "node:sqlite",
      ) as typeof import("node:sqlite");
      const db = new sqlite.DatabaseSync(
        `${app.getPath("userData")}/library.sqlite`,
      );
      try {
        db.exec(
          reject
            ? "CREATE TRIGGER reject_save BEFORE INSERT ON progress BEGIN SELECT RAISE(ABORT, 'write failed'); END"
            : "DROP TRIGGER reject_save",
        );
      } finally {
        db.close();
      }
    }, enabled);
  }
  await rejectWrites(true);
  await seekThroughPlayer(page, 0.3);
  await expect(page.getByRole("status")).toHaveText(
    "Your listening position could not be saved.",
  );
  await startAndHear(page);
  await rejectWrites(false);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  const saved = await currentTime(page);
  await expect(page.getByRole("status")).toBeEmpty();
  await app.close();
  const reopened = await launch();
  await expectRecording(reopened.page, lantern, 52.01);
  await expectBookmark(reopened.page, saved);
});

// Measure the signal sent by the actual media element. The second chapter
// opens with a 660 Hz note; the first opens an octave lower.
async function listenForHighBell(page: Page) {
  return page.locator("audio").evaluateHandle((media: HTMLAudioElement) => {
    const context = new AudioContext();
    const source = context.createMediaElementSource(media);
    const spectrum = context.createAnalyser();
    source.connect(spectrum).connect(context.destination);
    const bins = new Float32Array(spectrum.frequencyBinCount);
    return () => {
      spectrum.getFloatFrequencyData(bins);
      const loudest = Math.max(...bins);
      if (loudest < -65) return false;
      const frequency =
        (bins.indexOf(loudest) * context.sampleRate) / spectrum.fftSize;
      return Math.abs(frequency - 660) < 25;
    };
  });
}

test("embedded chapter labels, audible signals and resume follow the same M4B clock", async ({
  launch,
}) => {
  const { app, page } = await launch();
  const book = "Harbour Signals";
  await page.getByRole("button", { name: book, exact: true }).click();
  const chapters = page
    .getByRole("list", { name: "Chapters" })
    .getByRole("button");
  await expect(chapters).toHaveText(["1. The Low Bell", "2. The High Bell"]);
  await chapters.nth(1).click();
  await expectBookmark(page, 12);
  await expect(chapters.nth(1)).toHaveAttribute("aria-current", "true");
  await seekThroughPlayer(page, 0.45);
  await expect(chapters.first()).toHaveAttribute("aria-current", "true");
  const highBell = await listenForHighBell(page);
  await startAndHear(page);
  await expect(chapters.nth(1)).toHaveAttribute("aria-current", "true");
  await expect.poll(() => currentTime(page)).toBeGreaterThan(12.2);
  await expect.poll(() => highBell.evaluate((heard) => heard())).toBe(true);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await seekThroughPlayer(page, 0.55);
  const saved = await currentTime(page);
  await app.close();

  const reopened = await launch();
  await expectRecording(reopened.page, book, 24);
  await expect(
    reopened.page.getByRole("button", { name: "2. The High Bell" }),
  ).toHaveAttribute("aria-current", "true");
  await expectBookmark(reopened.page, saved);
  const resumedBell = await listenForHighBell(reopened.page);
  await reopened.page
    .getByRole("button", { name: "Play", exact: true })
    .click();
  await expect.poll(() => resumedBell.evaluate((heard) => heard())).toBe(true);
  await reopened.page
    .getByRole("button", { name: lantern, exact: true })
    .click();
  await expectRecording(reopened.page, lantern, 52.01);
  await expect(
    reopened.page.getByRole("list", { name: "Chapters" }),
  ).toBeHidden();
});
