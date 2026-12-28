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
  function validateRecording(
    event: IpcMainInvokeEvent,
    id: unknown,
  ): asserts id is string {
    if (
      event.senderFrame !== mainWindow?.webContents.mainFrame ||
      typeof id !== "string" ||
      !/^\d+$/.test(id)
    )
      throw new Error("Invalid recording.");
  }
  ipcMain.handle("catalogue:detail", (event, id: unknown) => {
    validateRecording(event, id);
    return catalogue.detail(id);
  });
  database = new DatabaseSync(join(app.getPath("userData"), "library.sqlite"));
  const downloads = await openDownloads(app.getPath("userData"), database);
  function sourceId(event: IpcMainInvokeEvent, key: unknown) {
    const prefix = `${catalogue.source}:`;
    const id =
      typeof key === "string" && key.startsWith(prefix)
        ? key.slice(prefix.length)
        : null;
    validateRecording(event, id);
    return id;
  }
  const deleting = new Set<string>();
  ipcMain.handle("library:download", async (event, key: string) => {
    const id = sourceId(event, key);
    if (deleting.has(key)) throw new Error("Deletion in progress.");
    return downloads.download(
      key,
      (signal) => catalogue.detail(id, signal),
      (status) => {
        if (!event.sender.isDestroyed())
          event.sender.send("library:download-progress", key, status);
      },
    );
  });
  ipcMain.handle("library:cancel-download", (event, key: string) => {
    sourceId(event, key);
    downloads.cancel(key);
  });
  ipcMain.handle("library:remove-download", (event, key: unknown) => {
    if (
      event.senderFrame !== mainWindow?.webContents.mainFrame ||
      typeof key !== "string"
    )
      throw new Error("Invalid recording.");
    return downloads.remove(key);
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
  database.exec(
    "CREATE TABLE IF NOT EXISTS archive (recording TEXT PRIMARY KEY)",
  );
  const db = database;
  db.exec(
    "CREATE TABLE IF NOT EXISTS deleted_samples (recording TEXT PRIMARY KEY)",
  );
  const deletedSamples = new Set(
    db
      .prepare("SELECT recording FROM deleted_samples")
      .all()
      .map((row) => String(row.recording)),
  );
  const archived = database.prepare("SELECT recording FROM archive");
  const archive = database.prepare("INSERT OR IGNORE INTO archive VALUES (?)");
  const restore = database.prepare("DELETE FROM archive WHERE recording = ?");
  const read = database.prepare(
    "SELECT seconds, finished, play_order FROM progress WHERE recording = ?",
  );
  function knownRecording(id: unknown): id is string {
    return (
      typeof id === "string" &&
      !deletedSamples.has(id) &&
      (downloads.recordings.has(id) ||
        recordings.some((book) => book.id === id))
    );
  }
  ipcMain.handle("library:delete-archived", async (event, id: unknown) => {
    if (
      event.senderFrame !== mainWindow?.webContents.mainFrame ||
      !knownRecording(id) ||
      deleting.has(id) ||
      downloads.isDownloading(id) ||
      !db.prepare("SELECT 1 FROM archive WHERE recording = ?").get(id)
    )
      throw new Error("This archived book cannot be deleted right now.");
    deleting.add(id);
    try {
      const downloaded = downloads.recordings.has(id);
      if (downloaded) await downloads.remove(id);
      db.exec("BEGIN");
      try {
        if (downloaded) {
          db.prepare("DELETE FROM downloads WHERE id = ?").run(id);
          db.prepare("DELETE FROM download_attempts WHERE id = ?").run(id);
        } else {
          db.prepare("INSERT INTO deleted_samples VALUES (?)").run(id);
        }
        db.prepare("DELETE FROM progress WHERE recording = ?").run(id);
        restore.run(id);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      if (downloaded) downloads.recordings.delete(id);
      else deletedSamples.add(id);
    } finally {
      deleting.delete(id);
    }
  });
  ipcMain.on("library:archive", (event, id: unknown, value: unknown) => {
    if (
      event.senderFrame !== mainWindow?.webContents.mainFrame ||
      !knownRecording(id) ||
      deleting.has(id) ||
      typeof value !== "boolean"
    ) {
      event.returnValue = false;
      return;
    }
    try {
      (value ? archive : restore).run(id);
      event.returnValue = true;
    } catch {
      event.returnValue = false;
    }
  });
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
    const archivedIds = archived.all().map((row) => String(row.recording));
    const books = [...recordings, ...downloads.recordings.values()]
      .filter((book) => !deletedSamples.has(book.id))
      .map((book) => {
        const progress = read.get(book.id);
        return {
          ...book,
          position: Number(progress?.seconds ?? 0),
          finished: progress?.finished === 1,
          playOrder: Number(progress?.play_order ?? 0),
        };
      })
      .sort(
        (a, b) =>
          Number(Boolean(b.chapters.length)) -
            Number(Boolean(a.chapters.length)) || b.playOrder - a.playOrder,
      );
    event.returnValue = {
      recordings: books,
      archivedIds,
      interruptedDownloads: downloads.interrupted(),
      currentId:
        books.find(
          (book) => book.chapters.length && !archivedIds.includes(book.id),
        )?.id ?? null,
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
        !knownRecording(id) ||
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
