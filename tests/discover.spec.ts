import { mkdir } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { createCatalogueSource } from "../src/catalogue";

test("LibriVox preserves section order and missing durations and rejects non-audio URL schemes", async () => {
  const second = {
    section_number: "2",
    title: "The return",
    listen_url: "https://archive.org/second.mp3",
    playtime: "0",
  };
  const sections = [
    second,
    {
      section_number: "1",
      title: "The journey",
      listen_url: "http://archive.org/first.mp3",
    },
  ];
  const source = createCatalogueSource(async () =>
    Response.json({
      books: [
        {
          id: "9",
          title: "A journey",
          num_sections: "2",
          sections,
        },
      ],
    }),
  );
  const recording = await source.detail("9");
  expect(recording.tracks).toEqual([
    { title: "The journey", url: "https://archive.org/first.mp3", seconds: 0 },
    { title: "The return", url: "https://archive.org/second.mp3", seconds: 0 },
  ]);
  second.listen_url = "file:///C:/example.mp3";
  expect((await source.detail("9")).tracks).toEqual([]);
});

test("browse, page and search the catalogue while preserving the listening choice", async ({
  playwright,
}, info) => {
  const profile = info.outputPath("listener");
  await mkdir(profile, { recursive: true });
  const executablePath = process.env.AUDIOCOMPANION_EXECUTABLE;
  const launch = () =>
    playwright._electron.launch({
      ...(executablePath ? { executablePath, args: [] } : { args: ["."] }),
      env: {
        ...process.env,
        AUDIOCOMPANION_USER_DATA: profile,
        AUDIOCOMPANION_TEST_SOURCE: "http://127.0.0.1:1",
      },
      timeout: 90_000,
    });
  let app = await launch();
  try {
    const page = await app.firstWindow();
    await page.getByRole("button", { name: "The Winter Orchard" }).click();
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect
      .poll(() =>
        page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentTime),
      )
      .toBeGreaterThan(1);
    await page.getByRole("button", { name: "Pause", exact: true }).click();
    const saved = await page
      .locator("audio")
      .evaluate((a: HTMLAudioElement) => a.currentTime);
    await page.getByRole("button", { name: "Discover", exact: true }).click();
    await expect(
      page.getByRole("button", { name: /The Ferry Crossing.*Recording 1$/ }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: /The Ferry Crossing.*Recording 2$/ })
      .click();
    await expect(page.locator("#recording-detail")).toContainText(
      "Avery Bell, Rowan Hart",
    );
    await page.getByRole("button", { name: "Next page" }).click();
    await page.getByRole("button", { name: /This Side of Paradise/ }).click();
    await expect(page.locator("#recording-detail")).toContainText(
      "Andrew Lebrun",
    );
    await expect(page.locator("#recording-detail")).toContainText("8h 56m");
    await page.getByRole("button", { name: "Previous page" }).click();
    await expect(
      page.getByRole("button", { name: /Recording 2$/ }),
    ).toBeVisible();
    await page.getByRole("searchbox").fill("Secret Ga");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await page.getByRole("button", { name: /Secret Garden/ }).click();
    await expect(page.locator("#recording-detail")).toContainText(
      "Kara Shallenberg",
    );
    await page.getByLabel("Search by").selectOption("author");
    await page.getByRole("searchbox").fill("gerald");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(
      page.getByRole("button", { name: /This Side of Paradise/ }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Secret Garden/ }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Library", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      "The Winter Orchard",
    );
    await app.close();
    app = await launch();
    const reopened = await app.firstWindow();
    await expect(reopened.getByRole("heading", { level: 1 })).toHaveText(
      "The Winter Orchard",
    );
    await expect
      .poll(async () =>
        Math.abs(
          (await reopened
            .locator("audio")
            .evaluate((a: HTMLAudioElement) => a.currentTime)) - saved,
        ),
      )
      .toBeLessThan(1);
  } finally {
    await app.close();
  }
});
