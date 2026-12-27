const { app, BrowserWindow, ipcMain, dialog, shell, net } = require("electron");
const path = require("path");
const fs = require("fs");

let win = null;
let pendingOpen = process.argv.slice(1).find((a) => /\.cadlite$/i.test(a) && fs.existsSync(a)) || null;

app.commandLine.appendSwitch("no-sandbox"); // lokale App ohne Fremdinhalte; vermeidet SUID/AppArmor-Probleme (AppImage, Ubuntu 24.04)
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on("second-instance", (_e, argv) => {
  if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  const f = argv.find((a) => /\.cadlite$/i.test(a) && fs.existsSync(a));
  if (f) sendOpen(f);
});

function sendOpen(p) {
  try { win.webContents.send("open-path", { path: p, data: new Uint8Array(fs.readFileSync(p)) }); } catch (e) { dialog.showErrorBox("CadLite", "Datei konnte nicht geöffnet werden:\n" + e.message); }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 940, minWidth: 1000, minHeight: 640, backgroundColor: "#14171b", title: "CadLite",
    icon: path.join(__dirname, "build", "icon.png"),
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, "dist", "index.html"));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.once("did-finish-load", () => { if (pendingOpen) setTimeout(() => sendOpen(pendingOpen), 2500); });
}

ipcMain.handle("save-file", async (_e, { defaultName, filters, data, path: p }) => {
  let target = p;
  if (!target) {
    const r = await dialog.showSaveDialog(win, { defaultPath: defaultName, filters });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  fs.writeFileSync(target, Buffer.from(data));
  return target;
});
ipcMain.handle("open-file", async (_e, { filters }) => {
  const r = await dialog.showOpenDialog(win, { properties: ["openFile"], filters });
  if (r.canceled || !r.filePaths[0]) return null;
  return { path: r.filePaths[0], data: new Uint8Array(fs.readFileSync(r.filePaths[0])) };
});

// ---------------------------------------------------------------- Updates (GitHub Releases)
const REPO = "friedlro/cadlite";
const newer = (a, b) => { const A = String(a).replace(/^v/, "").split(".").map(Number), B = String(b).replace(/^v/, "").split(".").map(Number); for (let i = 0; i < 3; i++) { if ((A[i] || 0) !== (B[i] || 0)) return (A[i] || 0) > (B[i] || 0); } return false; };
let updating = false;
async function checkUpdates(manual) {
  if (updating) return { status: "busy" };
  const info = (message, detail) => dialog.showMessageBox(win, { type: "info", title: "CadLite Update", message, detail, buttons: ["OK"] });
  if (!app.isPackaged) { if (manual) await info("Im Entwicklungsmodus gibt es keine Updates."); return { status: "dev" }; }
  updating = true;
  try {
    const canAuto = process.platform === "win32" || !!process.env.APPIMAGE;
    if (canAuto) {
      const { autoUpdater } = require("electron-updater");
      autoUpdater.autoDownload = false; autoUpdater.logger = null;
      const r = await autoUpdater.checkForUpdates();
      if (!r || !r.isUpdateAvailable) { if (manual) await info("CadLite ist aktuell.", "Version " + app.getVersion()); return { status: "current" }; }
      const v = r.updateInfo.version;
      const a = await dialog.showMessageBox(win, { type: "question", title: "CadLite Update", message: `Version ${v} ist verfügbar (installiert: ${app.getVersion()}).`, detail: "Jetzt herunterladen? Deine Projekte bleiben unverändert.", buttons: ["Herunterladen", "Später"], defaultId: 0, cancelId: 1 });
      if (a.response !== 0) return { status: "later" };
      win.setTitle("CadLite – Update wird geladen …");
      await autoUpdater.downloadUpdate(); win.setTitle("CadLite");
      const b = await dialog.showMessageBox(win, { type: "question", title: "CadLite Update", message: `Version ${v} ist heruntergeladen.`, detail: "Jetzt neu starten und installieren? Ungespeicherte Änderungen vorher speichern.", buttons: ["Neu starten & installieren", "Später (beim Beenden)"], defaultId: 0, cancelId: 1 });
      autoUpdater.autoInstallOnAppQuit = true;
      if (b.response === 0) autoUpdater.quitAndInstall();
      return { status: "downloaded" };
    }
    // macOS (nicht signiert) und .deb: neue Version nur melden, Download im Browser
    const res = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { "User-Agent": "CadLite" } });
    if (res.status === 404) { if (manual) await info("Noch kein Update veröffentlicht.", "Auf GitHub gibt es bisher kein Release (oder das Repository ist privat). Installiert: Version " + app.getVersion()); return { status: "none" }; }
    if (!res.ok) throw new Error("GitHub antwortet mit " + res.status);
    const rel = await res.json();
    if (!rel.tag_name || !newer(rel.tag_name, app.getVersion())) { if (manual) await info("CadLite ist aktuell.", "Version " + app.getVersion()); return { status: "current" }; }
    const a = await dialog.showMessageBox(win, { type: "question", title: "CadLite Update", message: `Version ${rel.tag_name.replace(/^v/, "")} ist verfügbar (installiert: ${app.getVersion()}).`, detail: "Auf dieser Plattform wird das Update manuell installiert. Die Download-Seite jetzt öffnen?", buttons: ["Download-Seite öffnen", "Später"], defaultId: 0, cancelId: 1 });
    if (a.response === 0) shell.openExternal(rel.html_url);
    return { status: "available" };
  } catch (e) {
    if (/404|Cannot find|latest.*\.yml|No published versions/i.test(String(e && (e.message || e)))) { if (manual) await info("Noch kein Update veröffentlicht.", "Auf GitHub gibt es bisher kein Release (oder das Repository ist privat). Installiert: Version " + app.getVersion()); return { status: "none" }; }
    if (manual) dialog.showErrorBox("CadLite Update", "Die Update-Prüfung ist fehlgeschlagen:\n" + (e.message || e));
    return { status: "error" };
  } finally { updating = false; win && win.setTitle("CadLite"); }
}
ipcMain.handle("check-updates", () => checkUpdates(true));
ipcMain.handle("app-version", () => app.getVersion());

app.whenReady().then(() => { createWindow(); setTimeout(() => checkUpdates(false), 8000); });
app.on("window-all-closed", () => app.quit());
