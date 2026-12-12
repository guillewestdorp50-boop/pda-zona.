const { app, BrowserWindow, dialog, ipcMain, shell, session, protocol } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

protocol.registerSchemesAsPrivileged([{
  scheme: "nexo",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}]);

let mainWindow;

function safeFilename(value, fallback) {
  const name = path.win32.basename(String(value || fallback)).replace(/[<>:"|?*\x00-\x1F]/g, "_");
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
    fs.writeFileSync(choice, payload.content, { encoding: "utf8" });
    return { ok: true, path: choice };
  } catch (error) {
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
  event.returnValue = writeJsonWithDialog(payload || {});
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
    fs.writeFileSync(destination, content, { encoding: "utf8" });
    event.returnValue = { ok: true, path: destination };
  } catch (error) {
    event.returnValue = { ok: false, error: error.message };
  }
});

function contentType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  return ({
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".glb": "model/gltf-binary",
    ".gltf": "model/gltf+json",
    ".fbx": "application/octet-stream",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".svg": "image/svg+xml"
  })[ext] || "application/octet-stream";
}

function registerNexoProtocol() {
  const rendererRoot = path.resolve(__dirname, "renderer");
  protocol.handle("nexo", async (request) => {
    try {
      const url = new URL(request.url);
      const relative = decodeURIComponent(url.pathname).replace(/^\/+/, "");
      const target = path.resolve(rendererRoot, relative);
      if (target !== rendererRoot && !target.startsWith(rendererRoot + path.sep)) {
        return new Response("Forbidden", { status: 403 });
      }
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        return new Response("Not found", { status: 404 });
      }
      const bytes = fs.readFileSync(target);
      return new Response(bytes, { status: 200, headers: { "Content-Type": contentType(target), "Access-Control-Allow-Origin": "*" } });
    } catch {
      return new Response("Not found", { status: 404 });
    }
  });
}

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

  mainWindow.loadURL("nexo://app/robot.html");

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("nexo://app/")) event.preventDefault();
  });

  mainWindow.webContents.on("did-finish-load", () => {
    mainWindow.webContents.insertCSS("#updateBtn{display:none!important}");
  });

  mainWindow.on("closed", () => { mainWindow = null; });
}

app.whenReady().then(() => {
  registerNexoProtocol();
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
