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
  chapters: Chapter[];
  position: number;
  finished: boolean;
}

interface Library {
  recordings: Recording[];
  currentId: string;
}

interface PlayerBridge {
  library(): Library;
  save(id: string, position: number, finished: boolean, started: boolean): void;
}

interface Window {
  player: PlayerBridge;
}
