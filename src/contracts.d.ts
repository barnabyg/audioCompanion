interface Chapter {
  title: string;
  audioUrl: string;
  /** Time in the audio file at the beginning of this chapter, in seconds. */
  fileStart?: number;
  start: number;
  end: number;
}

interface Recording {
  id: string;
  title: string;
  reader?: string;
  chapters: Chapter[];
  position: number;
  finished: boolean;
}

interface Library {
  recordings: Recording[];
  archivedIds: string[];
  currentId: string | null;
  interruptedDownloads: string[];
}

interface CatalogueQuery {
  field: "title" | "author";
  term: string;
  page: number;
}
interface CatalogueRecording {
  id: string;
  source: string;
  title: string;
  author: string;
  seconds: number | null;
}
interface CatalogueDetail extends CatalogueRecording {
  reader: string;
  tracks: { title: string; url: string; seconds: number }[];
}
interface CataloguePage {
  recordings: CatalogueRecording[];
  hasNext: boolean;
}

interface PlayerBridge {
  catalogue(query: CatalogueQuery): Promise<CataloguePage>;
  detail(id: string): Promise<CatalogueDetail>;
  download(id: string): Promise<"complete" | "cancelled">;
  cancelDownload(id: string): Promise<void>;
  deleteArchived(id: string): Promise<void>;
  removeDownload(id: string): Promise<void>;
  onDownloadProgress(listener: (id: string, status: string) => void): void;
  library(): Library;
  setArchived(id: string, archived: boolean): void;
  save(id: string, position: number, finished: boolean, started: boolean): void;
}

interface Window {
  player: PlayerBridge;
}
