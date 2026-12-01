import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { expect, test, type ElectronApplication } from "@playwright/test";
import { launchPlayer } from "./launch-player";

test("an active download can be cancelled after catalogue details and search become unavailable", async ({
  playwright,
}, info) => {
  const profile = info.outputPath("listener");
  await mkdir(profile, { recursive: true });
  let catalogueAvailable = true;
  let audioStarted = false;
  let audioClosed = false;
  const server = createServer((request, response) => {
    if (request.url?.startsWith("/track.mp3")) {
      response.writeHead(200, { "Content-Type": "audio/mpeg" });
      response.write(Buffer.alloc(4096));
      audioStarted = true;
      response.on("close", () => {
        audioClosed = true;
      });
    } else if (catalogueAvailable) {
      const books = ["11", "12"].map((id) => ({
        id,
        title: id === "11" ? "The First Story" : "The Second Story",
        num_sections: "1",
        sections: [
          {
            section_number: "1",
            title: "Chapter one",
            listen_url: "https://audio.example/track.mp3",
          },
        ],
      }));
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ books }));
    } else {
      response.writeHead(503).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string")
    throw new Error("Missing fixture port");
  const origin = `http://127.0.0.1:${address.port}`;
  let app: ElectronApplication | undefined;
  try {
    app = await launchPlayer(playwright._electron, profile, "");
    await app.evaluate(({ session }, localOrigin) => {
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ["https://librivox.org/*", "https://audio.example/*"] },
        (request, reply) => {
          const { pathname, search } = new URL(request.url);
          reply({ redirectURL: localOrigin + pathname + search });
        },
      );
    }, origin);
    const page = await app.firstWindow();
    const button = (name: string | RegExp) =>
      page.getByRole("button", { name, exact: true });
    await button("Discover").click();
    await button(/The First Story.*Recording 11/).click();
    await button("Download").click();
    await expect.poll(() => audioStarted).toBe(true);
    catalogueAvailable = false;
    await button(/The Second Story.*Recording 12/).click();
    await expect(
      page.getByText("Could not load this recording.", { exact: false }),
    ).toBeVisible();
    await button("Search").click();
    await expect(
      page.getByText("Could not reach the catalogue.", { exact: false }),
    ).toBeVisible();
    await expect(button("Cancel download")).toBeVisible();
    await button("Cancel download").click();
    await expect.poll(() => audioClosed).toBe(true);
    await button("Library").click();
    await expect(button(/The First Story/)).toHaveCount(0);
  } finally {
    server.close();
    server.closeAllConnections();
    await app?.close();
  }
});
