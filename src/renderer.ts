function element<T extends HTMLElement>(selector: string): T {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing player control: ${selector}`);
  return node;
}

const shelf = element<HTMLUListElement>("#shelf");
const title = element("#title");
const jacket = element("#jacket");
const jacketTitle = element("#jacket-title");
const play = element<HTMLButtonElement>("#play");
const playLabel = element("#play-label");
const playIcon = element("#play-icon");
const position = element<HTMLInputElement>("#position");
const elapsed = element("#elapsed");
const duration = element("#duration");
const message = element("#message");
const chapterPanel = element("#chapter-panel");
const chapterList = element<HTMLOListElement>("#chapters");
const saveFailure = "Your listening position could not be saved.";

const library = window.player.library();
const archivedIds = new Set(library.archivedIds);
let audio: HTMLAudioElement | undefined;
let selected: Recording | undefined;
let removingId: string | undefined;
let ready = false;
let activeChapter: Chapter | undefined;
let fileEnd = 0;
let wantsPlayback = false;

function clockTime(seconds: number) {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function showTime(seconds: number) {
  position.value = String(seconds);
  elapsed.textContent = clockTime(seconds);
}

function fileOrigin(chapter: Chapter) {
  return chapter.start - (chapter.fileStart ?? 0);
}

function bookTime() {
  if (!audio || !activeChapter || !ready || selected?.finished)
    return selected?.position ?? 0;
  return Math.min(fileEnd, fileOrigin(activeChapter) + audio.currentTime);
}

function checkpoint(started = false): boolean {
  if (!selected) return true;
  selected.position = bookTime();
  try {
    window.player.save(
      selected.id,
      selected.position,
      selected.finished,
      started,
    );
    if (message.textContent === saveFailure) message.textContent = "";
    return true;
  } catch {
    message.textContent = saveFailure;
    return false;
  }
}

function showPlaying(playing: boolean) {
  playLabel.textContent = playing ? "Pause" : "Play";
  playIcon.textContent = playing ? "â…¡" : "â–¶";
}

function setFinished(book: Recording, finished: boolean) {
  book.finished = finished;
  element(`[data-id="${book.id}"] .finished`).hidden = !finished;
}

function startPlayback(media: HTMLAudioElement) {
  wantsPlayback = true;
  void media.play().catch(() => {
    if (media !== audio || !wantsPlayback) return;
    wantsPlayback = false;
    showPlaying(false);
    message.textContent = "Playback could not start. Press Play to try again.";
  });
}

function highlightChapter(book: Recording, chapter: Chapter) {
  if (activeChapter === chapter) return;
  activeChapter = chapter;
  for (const [index, button] of chapterList
    .querySelectorAll("button")
    .entries()) {
    const current = book.chapters[index] === chapter;
    button.setAttribute("aria-current", String(current));
    if (current && chapterList.scrollHeight > chapterList.clientHeight) {
      button.scrollIntoView({ block: "nearest" });
    }
  }
}

function detachAudio() {
  const previous = audio;
  audio = undefined;
  ready = false;
  if (previous) {
    previous.pause();
    previous.removeAttribute("src");
    previous.load();
    previous.remove();
  }
}

function loadChapter(book: Recording, chapter: Chapter) {
  const fileChapters = book.chapters.filter(
    (item) => item.audioUrl === chapter.audioUrl,
  );
  const last = fileChapters.at(-1) ?? chapter;
  fileEnd = last.end;
  detachAudio();
  const media = document.createElement("audio");
  audio = media;
  document.body.append(media);
  media.preload = "auto";
  showPlaying(wantsPlayback);
  play.disabled = true;
  position.disabled = false;
  showTime(book.position);

  media.addEventListener("loadedmetadata", () => {
    if (media !== audio || !Number.isFinite(media.duration)) return;
    if (message.textContent !== saveFailure) message.textContent = "";
    media.currentTime = Math.min(
      book.position - fileOrigin(chapter),
      media.duration,
    );
    ready = true;
    play.disabled = false;
    if (wantsPlayback) startPlayback(media);
  });
  media.addEventListener("playing", () => {
    if (media !== audio || media.paused) return;
    checkpoint(true);
    const index = library.recordings.indexOf(book);
    if (index > 0) {
      library.recordings.splice(index, 1);
      library.recordings.unshift(book);
      const row = shelf.querySelector(`[data-id="${book.id}"]`)?.parentElement;
      if (row && shelf.firstElementChild !== row) shelf.prepend(row);
    }
    showPlaying(true);
  });
  media.addEventListener("pause", () => {
    if (media !== audio) return;
    checkpoint();
    showPlaying(false);
  });
  media.addEventListener("timeupdate", () => {
    if (media !== audio || !ready) return;
    const seconds = bookTime();
    if (
      !activeChapter ||
      seconds >= activeChapter.end ||
      seconds < activeChapter.start
    ) {
      highlightChapter(
        book,
        fileChapters.find((item) => seconds < item.end) ?? last,
      );
    }
    showTime(seconds);
  });
  media.addEventListener("ended", () => {
    if (media !== audio || !media.ended) return;
    const next = book.chapters[book.chapters.indexOf(last) + 1];
    if (next) {
      seek(book, next.start);
      return;
    }
    wantsPlayback = false;
    book.position = last.end;
    setFinished(book, true);
    showPlaying(false);
    showTime(book.position);
    checkpoint();
  });
  media.addEventListener("error", () => {
    if (media !== audio) return;
    ready = false;
    wantsPlayback = false;
    showPlaying(false);
    play.disabled = true;
    position.disabled = true;
    message.textContent = "This recording could not be opened.";
  });
  media.src = chapter.audioUrl;
}

function cue(book: Recording, seconds: number) {
  const last = book.chapters.at(-1);
  if (!last) return;
  const chapter = book.chapters.find((track) => seconds < track.end) ?? last;
  book.position = Math.min(seconds, last.end);
  const changeFile = chapter.audioUrl !== activeChapter?.audioUrl;
  highlightChapter(book, chapter);
  if (changeFile || !audio || audio.error) {
    loadChapter(book, chapter);
  } else if (ready) {
    audio.currentTime = Math.min(
      book.position - fileOrigin(chapter),
      audio.duration,
    );
  }
  showTime(book.position);
}

function seek(book: Recording, seconds: number) {
  setFinished(book, false);
  cue(book, seconds);
  checkpoint();
}

function selectRecording(book: Recording) {
  if (selected === book || book.id === removingId) return;
  const last = book.chapters.at(-1);
  checkpoint();
  selected = book;
  element(".player").hidden = false;
  activeChapter = undefined;
  wantsPlayback = false;
  title.textContent = book.title;
  jacket.className = `jacket ${book.id}`;
  jacketTitle.textContent = book.title;
  message.textContent = "";
  for (const button of shelf.querySelectorAll("button")) {
    button.setAttribute("aria-current", String(button.dataset.id === book.id));
  }
  chapterList.replaceChildren();
  for (const [index, chapter] of book.chapters.entries()) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${index + 1}. ${chapter.title}`;
    button.addEventListener("click", () => seek(book, chapter.start));
    item.append(button);
    chapterList.append(item);
  }
  chapterPanel.hidden = book.chapters.length < 2;
  const shelfDownload = element("#shelf-download");
  shelfDownload.replaceChildren();
  element("#remove-download").hidden = !last || book.reader === undefined;
  element(".transport").hidden = !last;
  if (!last) {
    releaseAudio();
    showDownloadActions(shelfDownload, book.id, book.title, true);
    return;
  }
  position.max = String(last.end);
  duration.textContent = clockTime(last.end);
  cue(book, book.position);
}

function addShelfEntry(book: Recording) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = `book ${book.id}`;
  button.dataset.id = book.id;
  button.disabled = book.id === removingId;
  const spine = document.createElement("span");
  spine.className = "spine";
  spine.setAttribute("aria-hidden", "true");
  const finished = document.createElement("span");
  finished.className = "finished";
  finished.hidden = !book.finished;
  finished.textContent = "Finished";
  const label = document.createElement("span");
  label.textContent = book.title;
  if (book.reader !== undefined) {
    const edition = document.createElement("small");
    edition.className = "edition";
    edition.textContent = [
      book.reader,
      `Recording ${book.id.split(":").at(-1)}`,
      book.chapters.length ? "" : "Download needed",
    ]
      .filter(Boolean)
      .join(" Â· ");
    label.append(edition);
  }
  button.append(spine, label, finished);
  button.addEventListener("click", () => selectRecording(book));
  item.append(button);
  shelf.append(item);
}

function releaseAudio() {
  detachAudio();
  activeChapter = undefined;
  wantsPlayback = false;
}

function clearSelection() {
  selected = undefined;
  releaseAudio();
  element(".player").hidden = true;
}

function confirmDeletion(book: Recording, label: string) {
  const dialog = element<HTMLDialogElement>("#delete-dialog");
  element("#delete-title").textContent = `Delete ${label}?`;
  dialog.returnValue = "";
  dialog.addEventListener(
    "close",
    async () => {
      if (dialog.returnValue !== "delete") return;

      const status = element("#shelf-status");
      try {
        await window.player.deleteArchived(book.id);
        archivedIds.delete(book.id);
        downloadState.delete(book.id);
        status.textContent = `Deleted ${label}.`;
      } catch {
        status.textContent = `Could not delete ${label}. Try again after any download finishes.`;
      }
      status.hidden = false;
      refreshRecording(book.id);
      updateDownloadStatus();
      element("#archive summary").focus();
    },
    { once: true },
  );
  dialog.showModal();
}

function renderShelf() {
  shelf.replaceChildren();
  const archiveList = element("#archived-books");
  archiveList.replaceChildren();
  for (const book of library.recordings) {
    if (archivedIds.has(book.id)) {
      const row = document.createElement("li");
      const restore = document.createElement("button");
      restore.type = "button";
      const label = `${book.title}${book.reader !== undefined ? ` Â· ${book.reader} Â· Recording ${book.id.split(":").at(-1)}` : ""}`;
      restore.textContent = "Restore";
      restore.setAttribute("aria-label", `Restore ${label}`);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Delete";
      remove.setAttribute("aria-label", `Delete ${label}`);
      remove.addEventListener("click", () => confirmDeletion(book, label));
      const name = document.createElement("div");
      name.textContent = label;
      restore.addEventListener("click", () => setArchived(book, false));
      row.append(name, restore, remove);
      archiveList.append(row);
    } else {
      addShelfEntry(book);
    }
  }
  element("#archive-empty").hidden = archiveList.childElementCount > 0;
  const current = shelf.querySelector(`[data-id="${selected?.id}"]`);
  current?.setAttribute("aria-current", "true");
}

function setArchived(book: Recording, value: boolean) {
  const status = element("#shelf-status");
  if (selected === book && !checkpoint()) return;
  try {
    window.player.setArchived(book.id, value);
    status.hidden = true;
  } catch {
    status.textContent = "The shelf could not be updated. Try again.";
    status.hidden = false;
    return;
  }
  if (value) archivedIds.add(book.id);
  else archivedIds.delete(book.id);
  if (value && selected === book) clearSelection();
  renderShelf();
  if (!selected) {
    const next = library.recordings.find(
      (entry) =>
        entry.chapters.length &&
        entry.id !== removingId &&
        !archivedIds.has(entry.id),
    );
    if (next) selectRecording(next);
    else openView(true);
  }
}
element("#archive-book").addEventListener("click", () => {
  if (selected) setArchived(selected, true);
});
const removeButton = element<HTMLButtonElement>("#remove-download");
removeButton.addEventListener("click", async () => {
  const book = selected;
  if (!book || removingId || !checkpoint()) return;
  removingId = book.id;
  releaseAudio();
  play.disabled = true;
  position.disabled = true;
  chapterPanel.hidden = true;
  removeButton.disabled = true;
  renderShelf();
  let failed = false;
  try {
    await window.player.removeDownload(book.id);
  } catch {
    failed = true;
  } finally {
    removingId = undefined;
    removeButton.disabled = false;
  }
  refreshRecording(book.id);
  if (failed) {
    const status = element("#shelf-status");
    status.textContent =
      "Some audio files could not be removed. Reopen the player to retry.";
    status.hidden = false;
  }
  updateDownloadStatus();
});
renderShelf();

function refreshRecording(id: string) {
  const existing = new Map(library.recordings.map((book) => [book.id, book]));
  const snapshot = window.player.library();
  // Keep the active media element and its live bookmark when another reading changes.
  library.recordings = snapshot.recordings.map((book) =>
    book.id === id ? book : (existing.get(book.id) ?? book),
  );
  const next = selected?.id ?? snapshot.currentId;
  if (selected?.id === id) clearSelection();
  renderShelf();
  if (!selected) {
    const book = library.recordings.find((entry) => entry.id === next);
    if (book) selectRecording(book);
  }
}

interface DownloadState {
  phase: "active" | "cancelling" | "retry";
  message: string;
}
const downloadState = new Map<string, DownloadState>(
  library.interruptedDownloads.map((id) => [
    id,
    { phase: "retry", message: "Download incomplete." },
  ]),
);
const downloadControls = new Map<HTMLElement, () => void>();
function updateDownloadStatus() {
  for (const update of downloadControls.values()) update();
}
window.player.onDownloadProgress((id, status) => {
  if (downloadState.get(id)?.phase !== "active") return;
  downloadState.set(id, { phase: "active", message: status });
  updateDownloadStatus();
});
document.addEventListener("catalogue-detail", (event) => {
  const book = (event as CustomEvent<CatalogueDetail>).detail;
  const id = `${book.source}:${book.id}`;
  showDownloadActions(
    element("#detail-actions"),
    id,
    book.title,
    book.tracks.length > 0,
  );
});
function addActiveDownload(id: string, title: string) {
  const list = element("#active-downloads");
  const row = document.createElement("li");
  const name = document.createElement("strong");
  name.textContent = `${title} Â· Recording ${id.split(":").at(-1)}`;
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel download";
  row.append(name, status, cancel);
  list.append(row);
  downloadControls.set(row, () => {
    const state = downloadState.get(id);
    status.textContent = state?.message ?? "";
    cancel.disabled = state?.phase === "cancelling";
  });
  cancel.addEventListener("click", async () => {
    downloadState.set(id, {
      phase: "cancelling",
      message: "Cancelling downloadâ€¦",
    });
    updateDownloadStatus();
    try {
      await window.player.cancelDownload(id);
    } catch {
      if (downloadState.get(id)?.phase === "cancelling") {
        downloadState.set(id, {
          phase: "active",
          message: "Could not cancel. Try again.",
        });
        updateDownloadStatus();
      }
    }
  });
  return row;
}

function showDownloadActions(
  actions: HTMLElement,
  id: string,
  title: string,
  requestable: boolean,
) {
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const button = document.createElement("button");
  button.type = "button";
  actions.replaceChildren(button, status);
  downloadControls.set(actions, () => {
    const known = library.recordings.find((recording) => recording.id === id);
    const present = Boolean(known?.chapters.length);
    const state = downloadState.get(id);
    const transferring =
      state?.phase === "active" || state?.phase === "cancelling";
    button.hidden = present || !requestable || transferring;
    button.textContent =
      state?.phase === "retry"
        ? "Retry download"
        : known
          ? "Download again"
          : "Download";
    if (transferring) status.textContent = "";
    else if (present) status.textContent = "Available offline";
    else
      status.textContent =
        state?.message ??
        (!requestable ? "Audio unavailable" : known ? "Download needed" : "");
  });
  updateDownloadStatus();
  button.addEventListener("click", async () => {
    const transfer = addActiveDownload(id, title);
    downloadState.set(id, {
      phase: "active",
      message: "Preparing downloadâ€¦",
    });
    updateDownloadStatus();
    try {
      const result = await window.player.download(id);
      if (result === "cancelled") {
        downloadState.set(id, {
          phase: "retry",
          message: "Download cancelled.",
        });
        return;
      }
      refreshRecording(id);
      downloadState.delete(id);
    } catch {
      downloadState.set(id, {
        phase: "retry",
        message: "Download failed. Try again.",
      });
    } finally {
      downloadControls.delete(transfer);
      transfer.remove();
      updateDownloadStatus();
    }
  });
}

play.addEventListener("click", () => {
  const media = audio;
  if (!media || !ready || !selected) return;
  if (media.paused) {
    if (selected.finished || bookTime() >= Number(position.max)) {
      wantsPlayback = true;
      seek(selected, 0);
      if (media !== audio) return;
    }
    startPlayback(media);
  } else {
    wantsPlayback = false;
    media.pause();
    checkpoint();
  }
});
position.addEventListener("input", () => {
  if (selected) seek(selected, position.valueAsNumber);
});
window.addEventListener("beforeunload", () => checkpoint());
window.setInterval(() => {
  if (audio && !audio.paused) checkpoint();
}, 1500);

const initial = library.recordings.find(
  (book) => book.id === library.currentId,
);
if (initial) selectRecording(initial);
else clearSelection();
