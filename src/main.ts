import {
  app,
  BrowserWindow,
  ipcMain,
  net,
  type IpcMainInvokeEvent,
} from "electron";
import { createCatalogueSource } from "./catalogue";
import { join, isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { openDownloads } from "./downloads";

import { readAudioChapters } from "./audio-chapters";

function chapters(
  tracks: [file: string, title: string, seconds: number][],
): Chapter[] {
  let end = 0;
  return tracks.map(([file, title, seconds]) => {
    const start = end;
    end += seconds;
    return {
      title,
      audioUrl: pathToFileURL(join(__dirname, "../fixtures", file)).href,
      start,
      end,
    };
  });
}

// Durations come from the bundled MP3s, in seconds on the book's timeline.
const recordings = [
  {
    id: "lantern",
    title: "The Lantern Keeper",
    chapters: chapters([["lantern.mp3", "The Lantern Keeper", 52.009796]]),
  },
  {
    id: "orchard",
    title: "The Winter Orchard",
    chapters: chapters([["orchard.mp3", "The Winter Orchard", 45.557551]]),
  },
  {
    id: "crossing",
    title: "The Ferry Crossing",
    chapters: chapters([
      ["crossing-1.mp3", "The Bell", 19.121633],
      ["crossing-2.mp3", "The Parcel", 20.140408],
    ]),
  },
];
const page = join(__dirname, "../ui/index.html");
const dataDirectory = process.env.AUDIOCOMPANION_USER_DATA;
if (dataDirectory && isAbsolute(dataDirectory)) {
  app.setPath("userData", dataDirectory);
}

let database: DatabaseSync | undefined;
let mainWindow: BrowserWindow | null = null;

const catalogue = createCatalogueSource((url, options) =>
  net.fetch(url, options),
);

async function openLibrary() {
  ipcMain.handle("catalogue:list", (event, query: CatalogueQuery) => {
    if (
      event.senderFrame !== mainWindow?.webContents.mainFrame ||
      !query ||
      (query.field !== "title" && query.field !== "author") ||
      typeof query.term !== "string" ||
      !Number.isSafeInteger(query.page) ||
      query.page < 1
    )
      throw new Error("Invalid catalogue request.");
    return catalogue.list(query);
  });
  function lookupRecording(event: IpcMainInvokeEvent, id: unknown) {
    if (
      event.senderFrame !== mainWindow?.webContents.mainFrame ||
      typeof id !== "string" ||
      !/^\d+$/.test(id)
    )
      throw new Error("Invalid recording.");
    return catalogue.detail(id);
  }
  ipcMain.handle("catalogue:detail", lookupRecording);
  database = new DatabaseSync(join(app.getPath("userData"), "library.sqlite"));
  const downloads = await openDownloads(app.getPath("userData"), database);
  ipcMain.handle("library:download", async (event, id: unknown) => {
    const book = await lookupRecording(event, id);
    await downloads.download(book, (status) => {
      if (!event.sender.isDestroyed())
        event.sender.send(
          "library:download-progress",
          `${book.source}:${book.id}`,
          status,
        );
    });
  });
  database.exec(`
    CREATE TABLE IF NOT EXISTS progress (
      recording TEXT PRIMARY KEY,
      seconds REAL NOT NULL,
      play_order INTEGER NOT NULL
    )
  `);
  if (
    !database
      .prepare("PRAGMA table_info(progress)")
      .all()
      .some((column) => column.name === "finished")
  ) {
    database.exec(
      "ALTER TABLE progress ADD COLUMN finished INTEGER NOT NULL DEFAULT 0",
    );
  }
  const read = database.prepare(
    "SELECT seconds, finished FROM progress WHERE recording = ?",
  );
  const last = database.prepare(
    "SELECT recording FROM progress WHERE play_order > 0 ORDER BY play_order DESC LIMIT 1",
  );
  const save = database.prepare(`
    INSERT INTO progress(recording, seconds, finished, play_order)
    VALUES (?, ?, ?, CASE WHEN ? THEN (SELECT COALESCE(MAX(play_order), 0) + 1 FROM progress) ELSE 0 END)
    ON CONFLICT(recording) DO UPDATE SET seconds = excluded.seconds,
      finished = excluded.finished,
      play_order = CASE WHEN excluded.play_order > 0 THEN excluded.play_order ELSE progress.play_order END
  `);

  ipcMain.on("library:read", (event) => {
    if (event.senderFrame !== mainWindow?.webContents.mainFrame) {
      event.returnValue = null;
      return;
    }
    event.returnValue = {
      recordings: [...recordings, ...downloads.recordings.values()].map(
        (book) => {
          const progress = read.get(book.id);
          return {
            ...book,
            position: Number(progress?.seconds ?? 0),
            finished: progress?.finished === 1,
          };
        },
      ),
      currentId: String(last.get()?.recording ?? "lantern"),
    } satisfies Library;
  });
  ipcMain.on(
    "library:save",
    (
      event,
      id: unknown,
      seconds: unknown,
      finished: unknown,
      started: unknown,
    ) => {
      if (
        event.senderFrame !== mainWindow?.webContents.mainFrame ||
        typeof id !== "string" ||
        (!downloads.recordings.has(id) &&
          !recordings.some((book) => book.id === id)) ||
        typeof seconds !== "number" ||
        !Number.isFinite(seconds) ||
        seconds < 0 ||
        typeof finished !== "boolean" ||
        typeof started !== "boolean"
      ) {
        event.returnValue = false;
        return;
      }
      try {
        save.run(id, seconds, Number(finished), Number(started));
        event.returnValue = true;
      } catch {
        event.returnValue = false;
      }
    },
  );
}

function createWindow() {
  mainWindow = new BrowserWindow({
    title: "audioCompanion",
    width: 1152,
    height: 760,
    minWidth: 850,
    minHeight: 590,
    backgroundColor: "#f6f3ec",
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      backgroundThrottling: false,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  mainWindow.removeMenu();
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  mainWindow.webContents.on("will-navigate", (event) => event.preventDefault());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
  void mainWindow.loadFile(page);
}

if (app.requestSingleInstanceLock()) {
  app.on("second-instance", () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  void app.whenReady().then(async () => {
    const title = "Harbour Signals";
    recordings.push({
      id: "harbour",
      title,
      chapters: await readAudioChapters(
        join(__dirname, "../fixtures/harbour-signals.m4b"),
        title,
      ),
    });
    await openLibrary();
    createWindow();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => database?.close());
} else {
  app.quit();
}
