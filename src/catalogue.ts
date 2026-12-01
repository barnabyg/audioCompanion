import { readFileSync } from "node:fs";
import { join } from "node:path";

type CatalogueFetch = (url: string, options: RequestInit) => Promise<Response>;

export interface CatalogueSource {
  readonly source: string;
  list(query: CatalogueQuery): Promise<CataloguePage>;
  detail(id: string, signal?: AbortSignal): Promise<CatalogueDetail>;
}

interface Section {
  section_number: string;
  title: string;
  listen_url: string;
  playtime: string;
  readers?: { display_name: string }[];
}

interface Book {
  id: string;
  title: string;
  authors?: { first_name: string; last_name: string }[];
  totaltimesecs?: number;
  num_sections: string;
  sections?: Section[];
}

function summary(book: Book, source: string): CatalogueRecording {
  return {
    source,
    id: String(book.id),
    title: book.title.trim(),
    author: (book.authors ?? [])
      .map((a) => [a.first_name, a.last_name].filter(Boolean).join(" "))
      .filter(Boolean)
      .join(", "),
    seconds: Number(book.totaltimesecs) > 0 ? Number(book.totaltimesecs) : null,
  };
}

function audioUrl(raw: string, fixtureOrigin?: string): string {
  if (!URL.canParse(raw)) return "";
  const url = new URL(raw);
  if (url.username || url.password) return "";
  if (url.protocol === "http:" && url.origin !== fixtureOrigin)
    url.protocol = "https:";
  if (
    url.protocol === "https:" ||
    (url.protocol === "http:" && url.origin === fixtureOrigin)
  )
    return url.href;
  return "";
}

function detail(
  book: Book,
  source: string,
  fixtureOrigin?: string,
): CatalogueDetail {
  const sections = [...(book.sections ?? [])].sort(
    (a, b) => Number(a.section_number) - Number(b.section_number),
  );
  const readers = new Set(
    sections.flatMap((s) =>
      (s.readers ?? []).map((r) => r.display_name?.trim()).filter(Boolean),
    ),
  );
  const tracks = sections.map((s) => ({
    title: s.title?.trim() || `Section ${s.section_number}`,
    url: audioUrl(s.listen_url, fixtureOrigin),
    seconds:
      Number(s.playtime) > 0 && Number.isFinite(Number(s.playtime))
        ? Number(s.playtime)
        : 0,
  }));
  const complete =
    tracks.length === Number(book.num_sections) &&
    sections.every(
      (s, i) =>
        Number(s.section_number) >= 0 &&
        (i === 0 ||
          Number(s.section_number) > Number(sections[i - 1]?.section_number)),
    ) &&
    tracks.every((track) => track.url !== "");
  return {
    ...summary(book, source),
    reader: [...readers].join(", "),
    tracks: complete ? tracks : [],
  };
}

class LibriVox implements CatalogueSource {
  readonly source = "librivox";
  constructor(private readonly request: CatalogueFetch) {}
  private async books(
    params: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<Book[]> {
    const url = new URL("https://librivox.org/api/feed/audiobooks/");
    url.search = new URLSearchParams({ format: "json", ...params }).toString();
    const response = await this.request(url.href, {
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(60_000)])
        : AbortSignal.timeout(60_000),
    });
    // LibriVox reports a search with no matches as a 404 with a JSON error.
    if (response.status === 404) {
      const payload = await response.json();
      if (payload?.error === "Audiobooks could not be found") return [];
      throw new Error("LibriVox catalogue unavailable.");
    }
    if (!response.ok) throw new Error("LibriVox catalogue unavailable.");
    const result = await response.json();
    if (!Array.isArray(result.books))
      throw new Error("Unexpected LibriVox catalogue response.");
    return result.books;
  }
  async list({ term, field, page }: CatalogueQuery): Promise<CataloguePage> {
    const size = 12;
    const books = await this.books({
      limit: String(size + 1),
      offset: String((page - 1) * size),
      ...(term ? { [field]: `^${term}` } : {}),
    });
    return {
      recordings: books.slice(0, size).map((b) => summary(b, this.source)),
      hasNext: books.length > size,
    };
  }
  async detail(id: string, signal?: AbortSignal): Promise<CatalogueDetail> {
    const books = await this.books({ id, extended: "1" }, signal);
    const book = books.find((b) => String(b.id) === id);
    if (!book) throw new Error("Recording unavailable.");
    return detail(book, this.source);
  }
}

function fixtureSource(origin: URL): CatalogueSource {
  const liveSamples: Book[] = JSON.parse(
    readFileSync(join(__dirname, "../fixtures/catalogue.json"), "utf8"),
  );
  const readings: Book[] = ["1", "2"].map((id) => ({
    id,
    title: "The Ferry Crossing",
    authors: [{ first_name: "River", last_name: "Guild" }],
    num_sections: "2",
    totaltimesecs: 39,
    sections: ["The Bell", "The Parcel"].map((title, i) => ({
      title,
      section_number: String(i + 1),
      playtime: i === 0 ? "19.121633" : "20.140408",
      listen_url: new URL(`/crossing-${i + 1}.mp3`, origin).href,
      readers: [
        { display_name: i === 1 && id === "2" ? "Rowan Hart" : "Avery Bell" },
      ],
    })),
  }));
  const books = [...readings, ...liveSamples];
  return {
    source: "fixture",
    async list({ term, field, page }) {
      const searchTerm = term.toLowerCase();
      const rows = books
        .filter((book) =>
          field === "title"
            ? book.title.toLowerCase().startsWith(searchTerm)
            : (book.authors ?? []).some((author) =>
                author.last_name.toLowerCase().endsWith(searchTerm),
              ),
        )
        .map((book) => summary(book, "fixture"));
      const start = (page - 1) * 2;
      return {
        recordings: rows.slice(start, start + 2),
        hasNext: rows.length > start + 2,
      };
    },
    async detail(id) {
      const book = books.find((b) => b.id === id);
      if (!book) throw new Error("Recording unavailable.");
      return detail(book, "fixture", origin.origin);
    },
  };
}

export function createCatalogueSource(
  request: CatalogueFetch,
): CatalogueSource {
  const testOrigin = process.env.AUDIOCOMPANION_TEST_SOURCE;
  if (testOrigin) {
    const origin = new URL(testOrigin);
    if (origin.protocol !== "http:" || origin.hostname !== "127.0.0.1")
      throw new Error("The test catalogue requires a loopback HTTP server.");
    return fixtureSource(origin);
  }
  return new LibriVox(request);
}
