import { contextBridge, ipcRenderer } from "electron";

const player: PlayerBridge = {
  catalogue: (query) => ipcRenderer.invoke("catalogue:list", query),
  detail: (id) => ipcRenderer.invoke("catalogue:detail", id),
  download: (id) => ipcRenderer.invoke("library:download", id),
  cancelDownload: (id) => ipcRenderer.invoke("library:cancel-download", id),
  deleteArchived: (id) => ipcRenderer.invoke("library:delete-archived", id),
  removeDownload: (id) => ipcRenderer.invoke("library:remove-download", id),
  onDownloadProgress(listener) {
    ipcRenderer.on(
      "library:download-progress",
      (_event, id: string, status: string) => listener(id, status),
    );
  },
  library: () => ipcRenderer.sendSync("library:read") as Library,
  setArchived(id, archived) {
    if (!ipcRenderer.sendSync("library:archive", id, archived)) {
      throw new Error("The shelf could not be updated.");
    }
  },
  save(id, position, finished, started) {
    if (
      !ipcRenderer.sendSync("library:save", id, position, finished, started)
    ) {
      throw new Error("The listening position could not be saved.");
    }
  },
};
contextBridge.exposeInMainWorld("player", player);
