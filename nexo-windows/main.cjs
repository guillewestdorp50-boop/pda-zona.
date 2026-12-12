const { app, BrowserWindow, dialog, ipcMain, shell, session } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const APP_VERSION = app.getVersion();
let mainWindow;

function safeFilename(value, fallback) {
  const name = path.basename(String(value || fallback)).replace(/[<>:"/\\\\|?*\x00-\x1F]/g, "_");
  return name || fallback;
}

function writeJsonWithDialog(payload) {
  if (typeof payload.content !== "string" || payload.content.length < 2) return { ok: false, error: "El contenido está vacío." };
  const filename = safeFilename(payload.filename, "NEXO-respaldo.json");
  const choice = dialog.showSaveDialogSync(mainWindow, {
    title: "Guardar respaldo de NEXO",
    defaultPath: path.join(app.getPath("documents"), filename),
    buttonLabel: "Guardar respaldo",
    filters: [{ name: "Respaldo JSON", extensions: ["json"] }]
  });
  if (!choice) return { ok: false, cancelled: true };
  try {
    fs.writeFileSync(choice, payload.content, { encoding: "utf8", flag: "wx" });
    return { ok: true, path: choice };
  } catch (error) {
    if (error && error.code === "EEXIST") {
      try {
        fs.writeFileSync(choice, payload.content, { encoding: "utf8" });
        return { ok: true, path: choice };
      } catch (writeError) {
        return { ok: false, error: writeError.message };
      }
    }
    return { ok: false, error: error.message };
  }
}

ipcMain.on("nexo:get-install-id", (event) => {
  try {
    const idPath = path.join(app.getPath("userData"), "install-id.txt");
    fs.mkdirSync(path.dirname(idPath), { recursive: true });
    let id = fs.existsSync(idPath) ? fs.readFileSync(idPath, "utf8").trim() : "";
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      id = crypto.randomUUID();
      fs.writeFileSync(idPath, id, "utf8");
    }
    event.returnValue = id;
  } catch {
    event.returnValue = "";
  }
});

ipcMain.on("nexo:save-backup", (event, payload) => {
  const result = writeJsonWithDialog(payload || {});
  event.returnValue = result;
});

ipcMain.on("nexo:save-conversation", (event, payload) => {
  try {
    const filename = safeFilename(payload && payload.filename, "NEXO_conversacion.json");
    if (!/^NEXO_[A-Za-z0-9_-]{1,80}\.json$/.test(filename)) throw new Error("Nombre de archivo no válido.");
    const content = String(payload && payload.content || "");
    if (content.length > 1024 * 1024) throw new Error("La conversación supera el límite de 1 MB.");
    JSON.parse(content);
    const folder = path.join(app.getPath("documents"), "NEXO", "Conversaciones");
    fs.mkdirSync(folder, { recursive: true });
    const destination = path.join(folder, filename);
    fs.writeFileSync(destination, content, { encoding: "utf8", flag: "wx" });
    event.returnValue = { ok: true, path: destination };
  } catch (error) {
    event.returnValue = { ok: false, error: error.message };
  }
});

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 900,
    minHeight: 650,
    backgroundColor: "#030711",
    title: "NEXO",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, "renderer", "robot.html"));

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file://")) event.preventDefault();
  });

  mainWindow.webContents.on("did-finish-load", () => {
    mainWindow.webContents.insertCSS("#updateBtn{display:none!important}");
  });

  mainWindow.on("closed", () => { mainWindow = null; });
}

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === "media");
  });
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
