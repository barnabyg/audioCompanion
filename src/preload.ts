import { contextBridge, ipcRenderer } from "electron";

const player: PlayerBridge = {
  library: () => ipcRenderer.sendSync("library:read") as Library,
  save(id, position, started) {
    if (!ipcRenderer.sendSync("library:save", id, position, started)) {
      throw new Error("The listening position could not be saved.");
    }
  },
};
contextBridge.exposeInMainWorld("player", player);
