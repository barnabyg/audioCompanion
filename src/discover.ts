const libraryView = element("main");
const discoverView = element("#discover-view");
const libraryNav = element<HTMLButtonElement>("#open-library");
const discoverNav = element<HTMLButtonElement>("#open-discover");
const searchField = element<HTMLSelectElement>("#search-field");
const searchTerm = element<HTMLInputElement>("#search-term");
const catalogueResults = element("#catalogue-results");
const catalogueStatus = element("#catalogue-status");
const previousPage = element<HTMLButtonElement>("#previous-page");
const nextPage = element<HTMLButtonElement>("#next-page");
const detailPanel = element("#recording-detail");
let catalogueQuery: CatalogueQuery = { field: "title", term: "", page: 1 };
let catalogueRequest = 0;
let detailRequest = 0;

function displayDuration(seconds: number) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return hours
    ? `${hours}h ${minutes}m`
    : minutes
      ? `${minutes}m`
      : `${Math.round(seconds)}s`;
}

async function showCatalogueDetail(recording: CatalogueRecording) {
  const request = ++detailRequest;
  for (const button of catalogueResults.querySelectorAll("button")) {
    button.setAttribute(
      "aria-current",
      String(button.dataset.recording === recording.id),
    );
  }
  detailPanel.hidden = false;
  element("#detail-title").textContent = recording.title;
  element("#detail-author").textContent = recording.author;
  element("#detail-reader").textContent = "";
  element("#detail-duration").textContent = recording.seconds
    ? displayDuration(recording.seconds)
    : "";
  element("#detail-actions").replaceChildren();
  const status = element("#detail-status");
  status.textContent = "Loading recording…";
  try {
    const detail = await window.player.detail(recording.id);
    if (request !== detailRequest) return;
    status.textContent = "";
    element("#detail-reader").textContent = detail.reader
      ? `Read by ${detail.reader}`
      : "";
    document.dispatchEvent(new CustomEvent("catalogue-detail", { detail }));
  } catch {
    if (request === detailRequest)
      status.textContent =
        "Could not load this recording. Select it to try again.";
  }
}

async function listCatalogue(query: CatalogueQuery) {
  const request = ++catalogueRequest;
  catalogueQuery = query;
  detailRequest++;
  detailPanel.hidden = true;
  element("#detail-actions").replaceChildren();
  catalogueResults.replaceChildren();
  previousPage.disabled = true;
  nextPage.disabled = true;
  element("#page-number").textContent = "";
  catalogueStatus.textContent = "Loading recordings…";
  try {
    const page = await window.player.catalogue(query);
    if (request !== catalogueRequest) return;
    catalogueStatus.textContent = page.recordings.length
      ? ""
      : "No recordings found.";
    for (const recording of page.recordings) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.recording = recording.id;
      const bookTitle = document.createElement("strong");
      bookTitle.textContent = recording.title;
      const metadata = document.createElement("span");
      metadata.textContent = [recording.author, `Recording ${recording.id}`]
        .filter(Boolean)
        .join(" · ");
      button.append(bookTitle, metadata);
      button.addEventListener(
        "click",
        () => void showCatalogueDetail(recording),
      );
      item.append(button);
      catalogueResults.append(item);
    }
    previousPage.disabled = query.page === 1;
    nextPage.disabled = !page.hasNext;
    element("#page-number").textContent = `Page ${query.page}`;
  } catch {
    if (request !== catalogueRequest) return;
    previousPage.disabled = query.page === 1;
    catalogueStatus.textContent =
      "Could not reach the catalogue. Check your connection and search again.";
  }
}

function openView(discover: boolean) {
  discoverView.hidden = !discover;
  libraryView.hidden = discover;
  discoverNav.setAttribute("aria-current", String(discover));
  libraryNav.setAttribute("aria-current", String(!discover));
  if (discover && catalogueRequest === 0) void listCatalogue(catalogueQuery);
}
libraryNav.addEventListener("click", () => openView(false));
discoverNav.addEventListener("click", () => openView(true));
searchField.addEventListener("change", () => {
  searchTerm.placeholder =
    searchField.value === "author" ? "Enter a surname…" : "Starts with…";
});
element("#catalogue-search").addEventListener("submit", (event) => {
  event.preventDefault();
  void listCatalogue({
    field: searchField.value === "author" ? "author" : "title",
    term: searchTerm.value.trim(),
    page: 1,
  });
});
previousPage.addEventListener(
  "click",
  () =>
    void listCatalogue({ ...catalogueQuery, page: catalogueQuery.page - 1 }),
);
nextPage.addEventListener(
  "click",
  () =>
    void listCatalogue({ ...catalogueQuery, page: catalogueQuery.page + 1 }),
);

if (!library.currentId) openView(true);
