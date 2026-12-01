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
const saveFailure = "Your listening position could not be saved.";

const library = window.player.library();
let audio: HTMLAudioElement | undefined;
let selected: Recording | undefined;
let ready = false;

function clockTime(seconds: number) {
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function showTime() {
  if (!audio || !ready) return;
  position.value = String(audio.currentTime);
  elapsed.textContent = clockTime(audio.currentTime);
}

function checkpoint(started = false) {
  if (!selected || !audio || !ready || !Number.isFinite(audio.currentTime))
    return;
  selected.position = audio.currentTime;
  try {
    window.player.save(selected.id, selected.position, started);
    if (message.textContent === saveFailure) message.textContent = "";
  } catch {
    message.textContent = saveFailure;
  }
}

function showPlaying(playing: boolean) {
  playLabel.textContent = playing ? "Pause" : "Play";
  playIcon.textContent = playing ? "Ⅱ" : "▶";
}

function selectRecording(book: Recording) {
  if (selected?.id === book.id) return;
  checkpoint();
  const previous = audio;
  const media = document.createElement("audio");
  audio = media;
  selected = book;
  ready = false;
  if (previous) {
    previous.pause();
    previous.removeAttribute("src");
    previous.load();
    previous.remove();
  }
  document.body.append(media);
  media.preload = "auto";
  title.textContent = book.title;
  jacket.className = `jacket ${book.id}`;
  jacketTitle.textContent = book.title;
  message.textContent = "";
  for (const button of shelf.querySelectorAll("button")) {
    button.setAttribute("aria-current", String(button.dataset.id === book.id));
  }
  showPlaying(false);
  play.disabled = true;
  position.disabled = true;
  position.max = "0";
  position.value = "0";
  elapsed.textContent = clockTime(book.position);
  duration.textContent = "0:00";

  media.addEventListener("loadedmetadata", () => {
    if (media !== audio || !Number.isFinite(media.duration)) return;
    media.currentTime = Math.min(book.position, media.duration);
    position.max = String(media.duration);
    duration.textContent = clockTime(media.duration);
    ready = true;
    showTime();
    play.disabled = false;
    position.disabled = false;
  });
  media.addEventListener("playing", () => {
    if (media !== audio) return;
    checkpoint(true);
    showPlaying(true);
  });
  media.addEventListener("pause", () => {
    if (media !== audio) return;
    checkpoint();
    showPlaying(false);
  });
  media.addEventListener("timeupdate", () => {
    if (media === audio) showTime();
  });
  media.addEventListener("error", () => {
    if (media !== audio) return;
    play.disabled = true;
    position.disabled = true;
    message.textContent = "This recording could not be opened.";
  });
  media.src = book.audioUrl;
}

for (const book of library.recordings) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.className = `book ${book.id}`;
  button.dataset.id = book.id;
  const spine = document.createElement("span");
  spine.className = "spine";
  spine.setAttribute("aria-hidden", "true");
  button.append(spine, book.title);
  button.addEventListener("click", () => selectRecording(book));
  item.append(button);
  shelf.append(item);
}

play.addEventListener("click", () => {
  const media = audio;
  if (!media || !ready) return;
  if (media.paused) {
    if (media.currentTime >= media.duration) media.currentTime = 0;
    void media.play().catch(() => {
      if (media === audio)
        message.textContent =
          "Playback could not start. Press Play to try again.";
    });
  } else {
    media.pause();
    checkpoint();
  }
});
position.addEventListener("input", () => {
  if (!audio || !ready) return;
  audio.currentTime = position.valueAsNumber;
  showTime();
  checkpoint();
});
window.addEventListener("beforeunload", () => checkpoint());
window.setInterval(() => {
  if (audio && !audio.paused) checkpoint();
}, 1500);

const initial = library.recordings.find(
  (book) => book.id === library.currentId,
);
if (initial) selectRecording(initial);
