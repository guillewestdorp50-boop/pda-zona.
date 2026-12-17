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

  mainWindow.on("closed", () => { mainWindow = null; });
}




ipcMain.on("nexo:get-app-version", event => { event.returnValue = app.getVersion(); });
ipcMain.on("nexo:open-voice-settings", () => { shell.openExternal("ms-settings:speech").catch(() => {}); });

// Actualizador Windows independiente: solo acepta assets de la release estable de NEXO Windows.
ipcMain.handle("nexo:windows-fetch-releases", async () => {
  const response = await fetch("https://api.github.com/repos/guillewestdorp50-boop/pda-zona./releases?per_page=30", {
    headers: { "Accept": "application/vnd.github+json", "User-Agent": "NEXO-Windows-Updater" }
  });
  if (!response.ok) throw new Error("GitHub respondió HTTP " + response.status);
  const releases = await response.json();
  return { ok: true, releases: releases.filter(r => !r.draft && !r.prerelease && /^nexo-windows-v\d+\.\d+\.\d+$/.test(r.tag_name || "")) };
});
ipcMain.handle("nexo:windows-install-update", async (_event, assetUrl) => {
  const url = String(assetUrl || "");
  if (!/^https:\/\/github\.com\/guillewestdorp50-boop\/pda-zona\.\/releases\/download\/nexo-windows-v\d+\.\d+\.\d+\/NEXO-Windows-Setup-[\d.]+\.exe$/.test(url)) {
    throw new Error("El enlace del instalador no pertenece a una release Windows oficial.");
  }
  const dir = path.join(app.getPath("temp"), "NEXO-Windows-Update");
  fs.mkdirSync(dir, { recursive: true });
  const filename = path.basename(new URL(url).pathname);
  const destination = path.join(dir, filename);
  const [binaryResponse, hashResponse] = await Promise.all([
    fetch(url, { headers: { "User-Agent": "NEXO-Windows-Updater" } }),
    fetch(url + ".sha256", { headers: { "User-Agent": "NEXO-Windows-Updater" } })
  ]);
  if (!binaryResponse.ok || !hashResponse.ok) throw new Error("No se pudo descargar el instalador y su SHA256.");
  const bytes = Buffer.from(await binaryResponse.arrayBuffer());
  if (bytes.length < 20 * 1024 * 1024 || bytes.length > 300 * 1024 * 1024) throw new Error("El tamaño del instalador no es válido.");
  const expected = (await hashResponse.text()).trim().split(/\s+/)[0].toLowerCase();
  const actual = crypto.createHash("sha256").update(bytes).digest("hex");
  if (!/^[a-f0-9]{64}$/.test(expected) || expected !== actual) throw new Error("La verificación SHA256 del instalador falló. No se ejecutó.");
  fs.writeFileSync(destination, bytes);
  const { spawn } = require("node:child_process");
  const child = spawn(destination, [], { detached: true, stdio: "ignore", windowsHide: false });
  child.unref();
  setTimeout(() => app.quit(), 700);
  return { ok: true, message: "Instalador verificado. Iniciando actualización de NEXO Windows." };
});

// CONTROL Windows: Android TV Remote v2, red local y emparejamiento persistente.
let controlRemote = null;
let controlRemoteHost = "";
let controlReady = false;
let controlVolumeState = null;
let controlKeyBurstTimer = null;
let controlLibrary = null;
let controlBonjour = null;
let controlBrowser = null;
let controlScanTimer = null;

function controlEvent(stage, message, host = controlRemoteHost, extra = {}) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("control:event", { stage, message, host, ...extra });
  }
}
function controlCertPath() { return path.join(app.getPath("userData"), "control-remote-v2.json"); }
function readControlCert() {
  try {
    const value = JSON.parse(fs.readFileSync(controlCertPath(), "utf8"));
    return value && value.key && value.cert ? { key: value.key, cert: value.cert } : null;
  } catch { return null; }
}
function saveControlCert(cert, host) {
  if (!cert || !cert.key || !cert.cert) throw new Error("El televisor no entregó credenciales válidas.");
  fs.mkdirSync(path.dirname(controlCertPath()), { recursive: true });
  fs.writeFileSync(controlCertPath(), JSON.stringify({ ...cert, host, savedAt: new Date().toISOString() }, null, 2), { encoding: "utf8", mode: 0o600 });
}
function stopControlRemote() {
  if (controlKeyBurstTimer) clearInterval(controlKeyBurstTimer);
  controlKeyBurstTimer = null;
  controlReady = false;
  try { controlRemote?.stop(); } catch {}
  controlRemote = null;
}
async function ensureControlLibrary() {
  if (!controlLibrary) controlLibrary = await import("@kud/androidtv-remote");
  return controlLibrary;
}
async function probeControlHost(host) {
  const net = require("node:net");
  const probe = port => new Promise(resolve => {
    const socket = new net.Socket();
    socket.setTimeout(1400);
    socket.once("connect", () => { socket.destroy(); resolve(true); });
    socket.once("timeout", () => { socket.destroy(); resolve(false); });
    socket.once("error", () => resolve(false));
    socket.connect(port, host);
  });
  const [pairingPort, remotePort] = await Promise.all([probe(6467), probe(6466)]);
  return { name: "Android TV / Noblex", host, pairingPort, remotePort, protocol: pairingPort && remotePort };
}
ipcMain.handle("control:probe", async (_event, host) => {
  const value = String(host || "").trim();
  if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) return { ok: false, error: "Dirección IP no válida." };
  return { ok: true, devices: [await probeControlHost(value)], source: "manual-probe" };
});
ipcMain.handle("control:discover", async () => {
  try {
    const { Bonjour } = await import("bonjour-service");
    if (controlBrowser) { try { controlBrowser.stop(); } catch {} }
    if (controlBonjour) { try { controlBonjour.destroy(); } catch {} }
    controlBonjour = new Bonjour();
    const found = new Map();
    const publish = () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("control:discovery", { ok: true, devices: [...found.values()], source: "mdns" });
    };
    controlBrowser = controlBonjour.find({ type: "androidtvremote2", protocol: "tcp" });
    controlBrowser.on("up", async service => {
      const host = (service.addresses || []).find(x => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(x));
      if (!host) return;
      const device = await probeControlHost(host);
      device.name = service.name || "Android TV";
      found.set(host, device);
      publish();
    });
    controlBrowser.start();
    if (controlScanTimer) clearTimeout(controlScanTimer);
    controlScanTimer = setTimeout(() => {
      try { controlBrowser?.stop(); controlBonjour?.destroy(); } catch {}
      controlBrowser = null; controlBonjour = null;
      publish();
    }, 7000);
    return { ok: true, started: true };
  } catch (error) { return { ok: false, error: "No se pudo iniciar la búsqueda local: " + error.message }; }
});
ipcMain.handle("control:pair", async (_event, host) => {
  const value = String(host || "").trim();
  if (!/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) throw new Error("Dirección IP no válida.");
  stopControlRemote();
  controlRemoteHost = value;
  const lib = await ensureControlLibrary();
  const saved = readControlCert();
  const remote = lib.createAndroidRemote(value, { ...(saved ? { cert: saved } : {}), manufacturer: "NEXO", model: "Windows" });
  controlRemote = remote;
  remote.on("secret", () => controlEvent("code_required", "La TV mostró el PIN de seis caracteres. Ingresalo para emparejar.", value));
  remote.on("ready", () => {
    controlReady = true;
    try { saveControlCert(remote.getCertificate(), value); } catch (error) { controlEvent("error", error.message, value); return; }
    controlEvent("remote_ready", "Televisor emparejado y mando seguro conectado.", value);
  });
  remote.on("unpaired", () => {
    try { fs.rmSync(controlCertPath(), { force: true }); } catch {}
    controlEvent("disconnected", "El televisor revocó el emparejamiento. Hay que emparejar otra vez.", value);
  });
  remote.on("powered", powered => controlEvent("state", powered ? "Televisor encendido." : "Televisor apagado.", value, { powered }));
  remote.on("volume", volume => { controlVolumeState = volume; controlEvent("state", "Estado de volumen actualizado.", value, { volume }); });
  remote.on("error", error => controlEvent("error", error?.message || "Error del protocolo Android TV.", value));
  const started = await remote.start();
  if (!started && controlRemote === remote) controlEvent("error", "No se pudo abrir el canal seguro. Comprobá que ambos equipos estén en la misma red.", value);
  return { ok: !!started };
});
ipcMain.handle("control:submit-code", async (_event, code) => {
  if (!controlRemote) throw new Error("No hay una sesión de emparejamiento activa.");
  const normalized = String(code || "").replace(/\s/g, "").toUpperCase();
  if (!/^[0-9A-F]{6}$/.test(normalized)) throw new Error("El PIN debe tener seis caracteres hexadecimales (0–9 y A–F).");
  const accepted = controlRemote.sendCode(normalized);
  if (!accepted) throw new Error("El PIN no pudo enviarse. Iniciá el emparejamiento nuevamente.");
  return { ok: true };
});
ipcMain.handle("control:key", async (_event, action) => {
  if (!controlRemote) return { ok: false, error: "El mando no está conectado." };
  const lib = await ensureControlLibrary();
  const keys = {
    home: lib.RemoteKeyCode.KEYCODE_HOME, up: lib.RemoteKeyCode.KEYCODE_DPAD_UP,
    down: lib.RemoteKeyCode.KEYCODE_DPAD_DOWN, left: lib.RemoteKeyCode.KEYCODE_DPAD_LEFT,
    right: lib.RemoteKeyCode.KEYCODE_DPAD_RIGHT, select: lib.RemoteKeyCode.KEYCODE_DPAD_CENTER,
    back: lib.RemoteKeyCode.KEYCODE_BACK, menu: lib.RemoteKeyCode.KEYCODE_MENU,
    settings: lib.RemoteKeyCode.KEYCODE_SETTINGS, "volume-down": lib.RemoteKeyCode.KEYCODE_VOLUME_DOWN,
    "volume-up": lib.RemoteKeyCode.KEYCODE_VOLUME_UP, mute: lib.RemoteKeyCode.KEYCODE_VOLUME_MUTE,
    "play-pause": lib.RemoteKeyCode.KEYCODE_MEDIA_PLAY_PAUSE
  };
  if (action === "power") controlRemote.sendPower();
  else if (Number.isInteger(keys[action])) controlRemote.sendKey(keys[action]);
  else return { ok: false, error: "Acción de mando no admitida." };
  return { ok: true };
});

ipcMain.on("control:is-ready", event => { event.returnValue = !!controlReady; });
ipcMain.on("control:supports-app-links", event => { event.returnValue = !!controlReady; });
ipcMain.on("control:supports-text-input", event => { event.returnValue = !!controlReady; });
ipcMain.on("control:supports-absolute-volume", event => { event.returnValue = false; });
ipcMain.on("control:get-volume-info", event => { event.returnValue = JSON.stringify(controlVolumeState || {}); });
ipcMain.on("control:set-volume-percent", event => { event.returnValue = false; });
ipcMain.on("control:adjust-volume-percent", event => { event.returnValue = false; });
ipcMain.on("control:send-key-sync", (event, keyCode) => {
  try { const code = Number(keyCode); if (!controlReady || !Number.isInteger(code)) { event.returnValue = false; return; } controlRemote.sendKey(code); event.returnValue = true; } catch { event.returnValue = false; }
});
ipcMain.on("control:send-key-burst", (event, keyCode, count, intervalMs) => {
  try {
    const code = Number(keyCode), total = Math.max(1, Math.min(40, Number(count) || 1)), delay = Math.max(60, Math.min(500, Number(intervalMs) || 110));
    if (!controlReady || !Number.isInteger(code)) { event.returnValue = false; return; }
    if (controlKeyBurstTimer) clearInterval(controlKeyBurstTimer);
    let sent = 0;
    controlKeyBurstTimer = setInterval(() => {
      if (!controlReady || !controlRemote || sent >= total) { clearInterval(controlKeyBurstTimer); controlKeyBurstTimer = null; return; }
      try { controlRemote.sendKey(code); sent++; } catch { clearInterval(controlKeyBurstTimer); controlKeyBurstTimer = null; }
    }, delay);
    event.returnValue = true;
  } catch { event.returnValue = false; }
});
ipcMain.on("control:has-key-burst", event => { event.returnValue = !!controlKeyBurstTimer; });
ipcMain.on("control:stop-key-burst", event => { if (controlKeyBurstTimer) clearInterval(controlKeyBurstTimer); controlKeyBurstTimer = null; event.returnValue = true; });
ipcMain.on("control:launch-app", (event, link) => {
  try { if (!controlReady || typeof link !== "string" || !/^https?:\/\//i.test(link)) { event.returnValue = false; return; } controlRemote.sendAppLink(link); event.returnValue = true; } catch { event.returnValue = false; }
});
ipcMain.on("control:send-text", (event, value) => {
  try { if (!controlReady || typeof value !== "string" || value.length > 500) { event.returnValue = false; return; } controlRemote.sendText(value); event.returnValue = true; } catch { event.returnValue = false; }
});

ipcMain.handle("control:disconnect", async () => { stopControlRemote(); controlEvent("disconnected", "Mando desconectado."); return { ok: true }; });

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
