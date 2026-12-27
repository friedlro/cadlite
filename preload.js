const { contextBridge, ipcRenderer } = require("electron");
const fs = require("fs");
const path = require("path");
contextBridge.exposeInMainWorld("cadAPI", {
  readWasm: () => new Uint8Array(fs.readFileSync(path.join(__dirname, "dist", "replicad_single.wasm"))),
  saveFile: (o) => ipcRenderer.invoke("save-file", o),
  openFile: (o) => ipcRenderer.invoke("open-file", o),
  checkUpdates: () => ipcRenderer.invoke("check-updates"),
  version: () => ipcRenderer.invoke("app-version"),
  onOpen: (cb) => ipcRenderer.on("open-path", (_e, p) => cb(p)),
});
