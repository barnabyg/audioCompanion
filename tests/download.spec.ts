import { readFile, mkdir, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import { launchPlayer } from "./launch-player";
import {
  expect,
  test,
  type ElectronApplication,
  type Page,
} from "@playwright/test";

test("the listener can play saved books when the downloads folder is inaccessible", async ({
  playwright,
}, info) => {
  const profile = info.outputPath("unavailable-downloads");
  await mkdir(profile, { recursive: true });
  await writeFile(join(profile, "downloads"), "");
  const app = await launchPlayer(playwright._electron, profile);
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect
      .poll(() =>
        page
          .locator("audio")
          .evaluate((media: HTMLAudioElement) => media.currentTime),
      )
      .toBeGreaterThan(0.5);
  } finally {
    await app.close();
  }
});

test("only complete readings join the shelf, keep their own bookmarks and play offline", async ({
  playwright,
}, testInfo) => {
  const profile = testInfo.outputPath("download-listener");
  await mkdir(profile, { recursive: true });
  const files = await Promise.all(
    ["crossing-1.mp3", "crossing-2.mp3"].map((file) =>
      readFile(join("fixtures", file)),
    ),
  );
  let failSecond = true;
  let truncation:
    | "half"
    | "complete frames"
    | "tagged frames"
    | "short tail"
    | undefined;
  let partialTransfers = 0;
  let serveEmbeddedChapters = false;
  const embeddedAudio = await Promise.all([
    readFile(join("tests", "fixtures", "labelled-section.m4b")),
    readFile(join("fixtures", "harbour-signals.m4b")),
  ]);
  let releaseTrack: (() => void) | undefined;
  const trackGate = new Promise<void>((resolve) => {
    releaseTrack = resolve;
  });
  const server = createServer(async (request, response) => {
    const index = ["/crossing-1.mp3", "/crossing-2.mp3"].indexOf(
      request.url ?? "",
    );
    const bytes = serveEmbeddedChapters ? embeddedAudio[index] : files[index];
    if (!bytes) {
      response.writeHead(404).end();
      return;
    }
    if (index === (serveEmbeddedChapters ? 0 : 1) && truncation) {
      partialTransfers++;
      // ffprobe packet positions in crossing-2.mp3. Stripping its Info frame
      // leaves 9.665 s or 16.013 s of valid MPEG audio at these frame boundaries.
      const prefix =
        truncation === "half"
          ? bytes.subarray(0, Math.floor(bytes.length / 2))
          : bytes.subarray(252, truncation === "short tail" ? 128356 : 77574);
      response.writeHead(200, {
        "Content-Type": serveEmbeddedChapters ? "audio/mp4" : "audio/mpeg",
        ...(serveEmbeddedChapters ? { "Content-Length": prefix.length } : {}),
      });
      response.write(prefix);
      if (truncation === "tagged frames") {
        const id3v1 = Buffer.alloc(128);
        id3v1.write("TAG");
        response.write(id3v1);
      }
      response.end();
      return;
    }
    if (index === 1 && failSecond) {
      response.writeHead(200, {
        "Content-Type": "audio/mpeg",
        "Content-Length": bytes.length,
      });
      response.write(bytes.subarray(0, 4096));
      partialTransfers++;
      await trackGate;
      response.destroy();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": serveEmbeddedChapters ? "audio/mp4" : "audio/mpeg",
        "Content-Length": bytes.length,
      })
      .end(bytes);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture port");
  const origin = `http://127.0.0.1:${address.port}`;
  const apps = new Set<ElectronApplication>();
  async function launch() {
    const app = await launchPlayer(playwright._electron, profile, origin);
    apps.add(app);
    app.once("close", () => apps.delete(app));
    return { app, page: await app.firstWindow() };
  }
  async function openDetail(page: Page, id: number) {
    await page.getByRole("button", { name: "Discover", exact: true }).click();
    await page
      .getByRole("button", {
        name: new RegExp(`The Ferry Crossing.*Recording ${id}$`),
      })
      .click();
  }
  const readTime = (page: Page) =>
    page
      .locator("audio")
      .evaluate((media: HTMLAudioElement) => media.currentTime);
  try {
    let { app, page } = await launch();
    const navLibrary = () =>
      page.getByRole("button", {
        name: "Library",
        exact: true,
      });
    await page.getByRole("button", { name: "The Winter Orchard" }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(() => readTime(page)).toBeGreaterThan(0.5);
    await page.getByRole("button", { name: "Pause", exact: true }).click();

    await openDetail(page, 1);
    await page.getByRole("button", { name: "Download", exact: true }).click();
    await expect(
      page.getByText("Downloading track 2 of 2", { exact: true }),
    ).toBeVisible();
    await expect.poll(() => partialTransfers).toBe(1);
    await page.getByRole("button", { name: "Cancel download" }).click();
    await expect(
      page.getByText("Download cancelled.", { exact: true }),
    ).toBeVisible();
    await navLibrary().click();
    await expect(page.locator("#shelf [data-id='fixture:1']")).toHaveCount(0);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect.poll(() => readTime(page)).toBeGreaterThan(1.5);
    await openDetail(page, 1);
    await page.getByRole("button", { name: "Retry download" }).click();
    await expect(
      page.getByText("Downloading track 2 of 2", { exact: true }),
    ).toBeVisible();
    await expect.poll(() => partialTransfers).toBe(2);
    await app.close();
    releaseTrack?.();
    ({ app, page } = await launch());
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "The Winter Orchard",
    );
    await expect(page.locator("#shelf [data-id='fixture:1']")).toHaveCount(0);
    await openDetail(page, 1);
    await page.getByRole("button", { name: "Retry download" }).click();
    await expect(
      page.getByText("Download failed. Try again.", { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Retry download", exact: true }),
    ).toBeEnabled();
    failSecond = false;
    for (const prefix of [
      "half",
      "complete frames",
      "tagged frames",
      "short tail",
    ] as const) {
      truncation = prefix;
      const previousTransfers = partialTransfers;
      await page.getByRole("button", { name: "Retry download" }).click();
      await expect
        .poll(() => partialTransfers)
        .toBeGreaterThan(previousTransfers);
      await expect(
        page.getByText("Download failed. Try again.", { exact: true }),
      ).toBeVisible();
      await expect(page.locator('#shelf [data-id="fixture:1"]')).toHaveCount(0);
    }
    truncation = undefined;
    await page
      .getByRole("button", { name: "Retry download", exact: true })
      .dblclick();
    await expect(
      page.getByText("Available offline", { exact: true }),
    ).toBeVisible();
    await navLibrary().click();
    await expect(page.locator('#shelf [data-id="fixture:1"]')).toHaveCount(1);
    await openDetail(page, 2);
    serveEmbeddedChapters = true;
    truncation = "half";
    await page.getByRole("button", { name: "Download", exact: true }).click();
    await expect(
      page.getByText("Download failed. Try again.", { exact: true }),
    ).toBeVisible();
    truncation = undefined;
    await page.getByRole("button", { name: "Retry download" }).click();
    await expect(
      page.getByText("Available offline", { exact: true }),
    ).toBeVisible();
    await app.close();
    server.close();
    server.closeAllConnections();

    const offline = await launch();
    await expect(
      offline.page.getByRole("heading", {
        level: 1,
        name: "The Winter Orchard",
      }),
    ).toBeVisible();
    const reading = (p: Page, id: number) =>
      p.locator(`#shelf [data-id="fixture:${id}"]`);
    await expect(reading(offline.page, 1)).toContainText("Avery Bell");
    await expect(reading(offline.page, 2)).toContainText("Rowan Hart");
    await reading(offline.page, 1).click();
    const chapters = offline.page
      .getByRole("list", { name: "Chapters" })
      .getByRole("button");
    await expect(chapters).toHaveText(["1. The Bell", "2. The Parcel"]);
    const slider = offline.page.getByRole("slider");
    const bounds = await slider.boundingBox();
    if (!bounds) throw new Error("Missing playback timeline");
    await slider.click({
      position: { x: bounds.width * 0.41, y: bounds.height / 2 },
    });
    await offline.page
      .getByRole("button", { name: "Play", exact: true })
      .click();
    await expect(chapters.nth(1)).toHaveAttribute("aria-current", "true", {
      timeout: 90_000,
    });
    await expect.poll(() => readTime(offline.page)).toBeGreaterThan(0.6);
    await expect(offline.page.locator("audio")).toHaveAttribute(
      "src",
      /^file:.*\/1\.mp3$/,
    );
    await offline.page
      .getByRole("button", { name: "Pause", exact: true })
      .click();
    const saved = await readTime(offline.page);
    await reading(offline.page, 2).click();
    await expect(chapters.first()).toHaveAttribute("aria-current", "true");
    await expect(chapters).toHaveText([
      "1. The Pier",
      "2. The Low Bell",
      "3. The High Bell",
    ]);
    await chapters.nth(2).click();
    await offline.page
      .getByRole("button", { name: "Play", exact: true })
      .click();
    await expect.poll(() => readTime(offline.page)).toBeGreaterThan(12.6);
    await offline.app.close();
    const resumed = await launch();
    await expect(reading(resumed.page, 2)).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(
      resumed.page.getByRole("button", { name: "3. The High Bell" }),
    ).toHaveAttribute("aria-current", "true");
    await resumed.page
      .getByRole("button", { name: "Play", exact: true })
      .click();
    await expect.poll(() => readTime(resumed.page)).toBeGreaterThan(13);
    await reading(resumed.page, 1).click();
    await expect(
      resumed.page
        .getByRole("list", { name: "Chapters" })
        .getByRole("button")
        .nth(1),
    ).toHaveAttribute("aria-current", "true");
    await expect
      .poll(async () => Math.abs((await readTime(resumed.page)) - saved))
      .toBeLessThan(1);
  } finally {
    releaseTrack?.();
    server.close();
    server.closeAllConnections();
    await Promise.all([...apps].map((app) => app.close()));
  }
});
