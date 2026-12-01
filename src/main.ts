import { app, BrowserWindow, ipcMain } from "electron";
import { join, isAbsolute } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const recordings = [
  { id: "lantern", title: "The Lantern Keeper" },
  { id: "orchard", title: "The Winter Orchard" },
];
const page = join(__dirname, "../ui/index.html");
const dataDirectory = process.env.AUDIOCOMPANION_USER_DATA;
if (dataDirectory && isAbsolute(dataDirectory)) {
  app.setPath("userData", dataDirectory);
}

let database: DatabaseSync | undefined;
let mainWindow: BrowserWindow | null = null;

function openLibrary() {
  database = new DatabaseSync(join(app.getPath("userData"), "library.sqlite"));
  database.exec(`
    CREATE TABLE IF NOT EXISTS progress (
      recording TEXT PRIMARY KEY,
      seconds REAL NOT NULL,
      play_order INTEGER NOT NULL
    )
  `);
  const read = database.prepare(
    "SELECT seconds FROM progress WHERE recording = ?",
  );
  const last = database.prepare(
    "SELECT recording FROM progress WHERE play_order > 0 ORDER BY play_order DESC LIMIT 1",
  );
  const save = database.prepare(`
    INSERT INTO progress(recording, seconds, play_order)
    VALUES (?, ?, CASE WHEN ? THEN (SELECT COALESCE(MAX(play_order), 0) + 1 FROM progress) ELSE 0 END)
    ON CONFLICT(recording) DO UPDATE SET seconds = excluded.seconds,
      play_order = CASE WHEN excluded.play_order > 0 THEN excluded.play_order ELSE progress.play_order END
  `);

  ipcMain.on("library:read", (event) => {
    if (event.senderFrame !== mainWindow?.webContents.mainFrame) {
      event.returnValue = null;
      return;
    }
    event.returnValue = {
      recordings: recordings.map(({ id, title }) => ({
        id,
        title,
        audioUrl: pathToFileURL(join(__dirname, `../fixtures/${id}.mp3`)).href,
        position: Number(read.get(id)?.seconds ?? 0),
      })),
      currentId: String(last.get()?.recording ?? "lantern"),
    } satisfies Library;
  });
  ipcMain.on(
    "library:save",
    (event, id: unknown, seconds: unknown, started: unknown) => {
      if (
        event.senderFrame !== mainWindow?.webContents.mainFrame ||
        !recordings.some((book) => book.id === id) ||
        typeof id !== "string" ||
        typeof seconds !== "number" ||
        !Number.isFinite(seconds) ||
        seconds < 0 ||
        typeof started !== "boolean"
      ) {
        event.returnValue = false;
        return;
      }
      try {
        save.run(id, seconds, Number(started));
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
  void app.whenReady().then(() => {
    openLibrary();
    createWindow();
  });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => database?.close());
} else {
  app.quit();
}
