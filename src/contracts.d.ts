interface Recording {
  id: string;
  title: string;
  audioUrl: string;
  position: number;
}

interface Library {
  recordings: Recording[];
  currentId: string;
}

interface PlayerBridge {
  library(): Library;
  save(id: string, position: number, started: boolean): void;
}

interface Window {
  player: PlayerBridge;
}
