import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { verifyAudioPayload } from "./audio-integrity";
import { readAudioChapters } from "./audio-chapters";
import { net } from "electron";

interface StoredTrack {
  title: string;
  seconds: number;
  extension?: "mp3" | "m4b";
  markers?: { title: string; start: number }[];
}

const downloadDirectory = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

async function downloadTrack(
  track: CatalogueDetail["tracks"][number],
  basePath: string,
  signal: AbortSignal,
  progress: (amount: string) => void,
): Promise<StoredTrack> {
  const response = await net.fetch(track.url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(30 * 60_000)]),
  });
  if (
    response.status !== 200 ||
    !response.body ||
    /(?:text\/|json|xml)/i.test(response.headers.get("content-type") ?? "")
  ) {
    await response.body?.cancel();
    throw new Error("The audio file is unavailable.");
  }
  const extension =
    /audio\/(?:mp4|x-m4[ab])/i.test(
      response.headers.get("content-type") ?? "",
    ) || /\.m4[ab]$/i.test(new URL(track.url).pathname)
      ? "m4b"
      : "mp3";
  const file = `${basePath}.${extension}`;
  const length = response.headers.has("content-encoding")
    ? null
    : response.headers.get("content-length");
  let lastReported = Date.now();
  let received = 0;
  const measured = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (Date.now() - lastReported >= 500) {
          progress(
            Number(length) > 0
              ? `${Math.min(100, Math.floor((received / Number(length)) * 100))}%`
              : `${(received / 1_000_000).toFixed(1)} MB`,
          );
          lastReported = Date.now();
        }
        controller.enqueue(chunk);
      },
    }),
  );
  await pipeline(measured, createWriteStream(file, { flags: "wx" }), {
    signal,
  });
  if (!received || (length !== null && received !== Number(length))) {
    throw new Error("The audio file is incomplete.");
  }
  // Catalogue durations can be rounded. When HTTP omits a byte count,
  // use a tighter duration check for tracks without an encoder index.
  const durationAllowance =
    length === null
      ? Math.max(2, track.seconds / 100)
      : Math.max(5, track.seconds / 4);
  const mediaBytes = await verifyAudioPayload(
    file,
    extension,
    received,
    track.seconds - durationAllowance,
    signal,
  );
  const chapters = await readAudioChapters(file, track.title, mediaBytes);
  const last = chapters.at(-1);
  if (!last) throw new Error("The file has no playable audio.");
  return {
    title: track.title,
    seconds: last.end,
    extension,
    markers: chapters.map(({ title, start }) => ({ title, start })),
  };
}

// Names inside this app-owned directory are generated locally, independently of
// catalogue IDs, titles and URLs. SQLite publishes the complete recording.
export async function openDownloads(profile: string, database: DatabaseSync) {
  const root = join(profile, "downloads");
  database.exec(`
    CREATE TABLE IF NOT EXISTS downloads (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, reader TEXT NOT NULL,
      directory TEXT NOT NULL UNIQUE, tracks TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS download_attempts (id TEXT PRIMARY KEY)
  `);
  const beginAttempt = database.prepare(
    "INSERT OR IGNORE INTO download_attempts(id) VALUES (?)",
  );
  const forgetAttempt = database.prepare(
    "DELETE FROM download_attempts WHERE id = ?",
  );
  const interrupted = database.prepare("SELECT id FROM download_attempts");
  const rows = database.prepare("SELECT * FROM downloads ORDER BY rowid");
  const insert = database.prepare(
    `INSERT INTO downloads (id, title, reader, directory, tracks) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, reader = excluded.reader,
       directory = excluded.directory, tracks = excluded.tracks`,
  );
  const location = database.prepare(
    "SELECT directory FROM downloads WHERE id = ?",
  );
  const markRemoved = database.prepare(
    "UPDATE downloads SET tracks = '[]' WHERE id = ?",
  );
  const recordings = new Map<
    string,
    Omit<Recording, "finished" | "position">
  >();
  const directories = new Set<string>();
  function remember(
    id: string,
    title: string,
    reader: string,
    directory: string,
    tracks: StoredTrack[],
  ) {
    let end = 0;
    const chapters = tracks.flatMap((track, index) => {
      const fileOrigin = end;
      end += track.seconds;
      const audioUrl = pathToFileURL(
        join(root, directory, `${index}.${track.extension ?? "mp3"}`),
      ).href;
      const markers = track.markers ?? [{ title: track.title, start: 0 }];
      return markers.map((marker, i) => ({
        title: marker.title,
        start: fileOrigin + marker.start,
        end: fileOrigin + (markers[i + 1]?.start ?? track.seconds),
        fileStart: marker.start,
        audioUrl,
      }));
    });
    recordings.set(id, { id, title, reader, chapters });
  }
  for (const row of rows.all()) {
    const directory = String(row.directory);
    const tracks: StoredTrack[] = JSON.parse(String(row.tracks));
    if (tracks.length) directories.add(directory);
    remember(
      String(row.id),
      String(row.title),
      String(row.reader),
      directory,
      tracks,
    );
  }
  // Reclaim partial transfers and audio left behind by an interrupted removal.
  // A missing or temporarily inaccessible download folder must not block playback.
  const entries = await readdir(root, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      downloadDirectory.test(entry.name) &&
      !directories.has(entry.name)
    ) {
      // Windows may still hold a file open. The next launch retries cleanup.
      void rm(join(root, entry.name), { recursive: true, force: true }).catch(
        () => {},
      );
    }
  }

  const active = new Map<
    string,
    { controller: AbortController; result: Promise<"complete" | "cancelled"> }
  >();
  async function acquire(
    book: CatalogueDetail,
    id: string,
    signal: AbortSignal,
    progress: (text: string) => void,
  ) {
    signal.throwIfAborted();
    if (!book.tracks.length) {
      throw new Error("The catalogue has incomplete track information.");
    }
    const directory = randomUUID();
    const staging = join(root, directory);
    await mkdir(staging, { recursive: true });
    const tracks: StoredTrack[] = [];
    try {
      for (const [index, track] of book.tracks.entries()) {
        const label = `Downloading track ${index + 1} of ${book.tracks.length}`;
        progress(label);
        const file = join(staging, String(index));
        tracks.push(
          await downloadTrack(track, file, signal, (amount) =>
            progress(`${label} · ${amount}`),
          ),
        );
      }
      signal.throwIfAborted();
      database.exec("BEGIN");
      try {
        insert.run(
          id,
          book.title,
          book.reader,
          directory,
          JSON.stringify(tracks),
        );
        forgetAttempt.run(id);
        database.exec("COMMIT");
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    } catch (error) {
      await rm(staging, { recursive: true, force: true, maxRetries: 4 });
      throw error;
    }
    remember(id, book.title, book.reader, directory, tracks);
  }
  return {
    recordings,
    isDownloading: (id: string) => active.has(id),
    interrupted: () => interrupted.all().map((row) => String(row.id)),
    async remove(id: string) {
      const book = recordings.get(id);
      const directory = String(location.get(id)?.directory ?? "");
      if (!book || !downloadDirectory.test(directory))
        throw new Error("Unknown download.");
      // Persist unavailability before touching the files. A crash here leaves the
      // bookmark intact and startup cleanup can finish releasing the old directory.
      markRemoved.run(id);
      book.chapters = [];
      await rm(join(root, directory), {
        recursive: true,
        force: true,
        maxRetries: 5,
      });
    },
    cancel(id: string) {
      active.get(id)?.controller.abort();
    },
    async download(
      id: string,
      lookup: (signal: AbortSignal) => Promise<CatalogueDetail>,
      progress: (text: string) => void,
    ): Promise<"complete" | "cancelled"> {
      if (recordings.get(id)?.chapters.length) return "complete";
      const existing = active.get(id);
      if (existing) return existing.result;
      beginAttempt.run(id);
      const controller = new AbortController();
      const { signal } = controller;
      const result = lookup(signal)
        .then((book) => acquire(book, id, signal, progress))
        .then(() => "complete" as const)
        .catch((error: unknown) => {
          if (!signal.aborted) throw error;
          forgetAttempt.run(id);
          return "cancelled" as const;
        })
        .finally(() => active.delete(id));
      active.set(id, { controller, result });
      return result;
    },
  };
}
