import { once } from "node:events";
import { mkdir, readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { launchPlayer } from "./launch-player";
import { expect, test, type ElectronApplication } from "@playwright/test";

test("removing one reading releases its audio and redownloading restores its bookmark", async ({
  playwright,
}, info) => {
  const profile = info.outputPath("listener");
  await mkdir(profile, { recursive: true });
  const tracks = new Map<string, Buffer>(
    await Promise.all(
      ["crossing-1.mp3", "crossing-2.mp3"].map(
        async (name) =>
          [`/${name}`, await readFile(join("fixtures", name))] as const,
      ),
    ),
  );
  const server = createServer((req, res) => {
    const track = tracks.get(req.url ?? "");
    if (track) res.writeHead(200, { "Content-Type": "audio/mpeg" }).end(track);
    else res.writeHead(404).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture port");
  const origin = `http://127.0.0.1:${address.port}`;
  let app: ElectronApplication | undefined;
  async function launch() {
    app = await launchPlayer(playwright._electron, profile, origin);
    return app.firstWindow();
  }
  try {
    let page = await launch();
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const reading = (id: number) =>
      page.locator(`#shelf [data-id="fixture:${id}"]`);
    const time = () =>
      page.locator("audio").evaluate((a: HTMLAudioElement) => a.currentTime);
    await button("Discover").click();
    for (const id of [1, 2]) {
      await page
        .getByRole("button", {
          name: new RegExp(`The Ferry Crossing.*Recording ${id}$`),
        })
        .click();
      await button("Download").click();
      await expect(page.getByText("Available offline")).toBeVisible();
    }
    await button("Library").click();
    await reading(1).click();
    const audioFile = () =>
      page.locator("audio").evaluate((a: HTMLAudioElement) => a.src);
    const firstFile = fileURLToPath(await audioFile());
    await button("2. The Parcel").click();
    await button("Play").click();
    await expect.poll(time).toBeGreaterThan(1.2);
    const secondFile = fileURLToPath(await audioFile());
    const bookmark = await time();
    const selectedWhileRemoving = await button("Remove download").evaluate(
      (remove) => {
        // Keep all three clicks in one renderer task, before removal can resolve.
        (remove as HTMLButtonElement).click();
        document
          .querySelector<HTMLButtonElement>('#shelf [data-id="fixture:2"]')
          ?.click();
        document
          .querySelector<HTMLButtonElement>('#shelf [data-id="fixture:1"]')
          ?.click();
        return document
          .querySelector('#shelf [aria-current="true"]')
          ?.getAttribute("data-id");
      },
    );
    expect(selectedWhileRemoving).toBe("fixture:2");
    await expect(reading(1)).toContainText("Download needed");
    for (const file of [firstFile, secondFile]) {
      await expect
        .poll(() =>
          stat(file).then(
            () => true,
            (error: NodeJS.ErrnoException) => error.code !== "ENOENT",
          ),
        )
        .toBe(false);
    }
    await reading(2).click();
    await button("Play").click();
    await expect.poll(time).toBeGreaterThan(0.5);
    await app?.close();
    page = await launch();
    await expect(reading(2)).toHaveAttribute("aria-current", "true");
    await reading(1).click();
    await expect(button("Play")).toBeHidden();
    await button("Download again").click();
    await expect(button("Play")).toBeEnabled();
    await expect(button("2. The Parcel")).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect
      .poll(async () => Math.abs((await time()) - bookmark))
      .toBeLessThan(1);
    await button("Play").click();
    await expect.poll(time).toBeGreaterThan(bookmark + 0.5);
    await app?.close();
    page = await launch();
    await expect(reading(1)).toHaveAttribute("aria-current", "true");
    await expect(button("2. The Parcel")).toHaveAttribute(
      "aria-current",
      "true",
    );
    await expect(reading(1)).not.toContainText("Download needed");

    await reading(2).click();
    await button("Remove download").click();
    await expect(reading(2)).toContainText("Download needed");
    await reading(1).click();
    const archivedFile = fileURLToPath(await audioFile());
    const playable = page.locator(
      '#shelf button[data-id]:not([data-id="fixture:2"])',
    );
    const remaining = await playable.count();
    for (let i = 0; i < remaining; i++) {
      await playable.first().click();
      await button("Archive book").click();
    }
    const discover = () =>
      page.getByRole("heading", { name: "Discover", exact: true });
    await expect(discover()).toBeVisible();
    await app?.close();
    page = await launch();
    await expect(discover()).toBeVisible();
    await button("Library").click();
    await expect(reading(2)).toContainText("Download needed");
    await page.getByText("Archived books", { exact: true }).click();
    await page.getByRole("button", { name: /Delete .*Recording 1$/ }).click();
    await button("Delete book").click();
    await expect(page.locator("#archived-books")).not.toContainText(
      "Recording 1",
    );
    await expect(stat(archivedFile)).rejects.toMatchObject({ code: "ENOENT" });
    await button("Discover").click();
    await page
      .getByRole("button", { name: /The Ferry Crossing.*Recording 1$/ })
      .click();
    await button("Download").click();
    await expect(page.getByText("Available offline")).toBeVisible();
    await button("Library").click();
    await reading(1).click();
    await expect(button("1. The Bell")).toHaveAttribute("aria-current", "true");
    await expect.poll(time).toBe(0);
  } finally {
    await app?.close();
    server.close();
    server.closeAllConnections();
  }
});
