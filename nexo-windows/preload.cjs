const { contextBridge, ipcRenderer, webFrame } = require("electron");

let currentUtterance = null;
let selectedVoiceName = "";
try { selectedVoiceName = localStorage.getItem("nexo.windows.voice.name") || ""; } catch {}
let selectedRate = 0.88;

function runPage(code) {
  try { webFrame.executeJavaScript(code); } catch {}
}

function getVoices() {
  const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
  const spanish = voices.filter(v => /^es(?:-|_)/i.test(v.lang || ""));
  const ordered = spanish.slice().sort((a, b) => Number(/^es-US$/i.test(b.lang || "")) - Number(/^es-US$/i.test(a.lang || "")));
  const payload = ordered.map((voice, index) => ({
    name: voice.name,
    locale: voice.lang || "es-ES",
    localeLabel: voice.lang || "Español",
    network: false,
    selected: voice.name === selectedVoiceName || (!selectedVoiceName && /^es-US$/i.test(voice.lang || "")) || (!selectedVoiceName && !ordered.some(v => /^es-US$/i.test(v.lang || "")) && index === 0),
    quality: 0,
    engine: "Windows"
  }));
  runPage("window.onNexoVoicesLoaded && window.onNexoVoicesLoaded(" + JSON.stringify(JSON.stringify(payload)) + ")");
}

function chooseVoice() {
  const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
  return voices.find(v => v.name === selectedVoiceName) || voices.find(v => /^es(?:-|_)/i.test(v.lang || "")) || voices[0] || null;
}

function speak(text) {
  if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === "undefined") {
    runPage("window.onNativeSpeechError && window.onNativeSpeechError('Windows no ofrece una voz de texto disponible.')");
    return;
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(String(text || ""));
  const voice = chooseVoice();
  if (voice) utterance.voice = voice;
  utterance.lang = voice && voice.lang || "es-US";
  utterance.rate = selectedRate;
  currentUtterance = utterance;
  utterance.onstart = () => runPage("window.onNativeSpeechStart && window.onNativeSpeechStart()");
  utterance.onend = () => {
    currentUtterance = null;
    runPage("window.onNativeSpeechDone && window.onNativeSpeechDone()");
  };
  utterance.onerror = () => {
    currentUtterance = null;
    runPage("window.onNativeSpeechDone && window.onNativeSpeechDone()");
  };
  window.speechSynthesis.speak(utterance);
}

const androidApp = {
  getInstallId: () => ipcRenderer.sendSync("nexo:get-install-id"),
  saveBackup: (content, filename) => {
    const result = ipcRenderer.sendSync("nexo:save-backup", { content, filename });
    if (result && result.ok) runPage("window.onNexoBackupSaved && window.onNexoBackupSaved(true,'Respaldo guardado en Windows.')");
    else if (result && result.error) runPage("window.onNexoBackupSaved && window.onNexoBackupSaved(false," + JSON.stringify(result.error) + ")");
    return !!(result && result.ok);
  },
  saveConversationFile: (filename, content) => {
    const result = ipcRenderer.sendSync("nexo:save-conversation", { filename, content });
    return !!(result && result.ok);
  },
  exit: () => runPage("window.close()")
};

const androidSpeech = {
  speak,
  stop: () => { if (window.speechSynthesis) window.speechSynthesis.cancel(); currentUtterance = null; runPage("window.onNativeSpeechDone && window.onNativeSpeechDone()"); },
  getEngines: () => runPage("window.onNexoEnginesLoaded && window.onNexoEnginesLoaded(" + JSON.stringify(JSON.stringify([{ name: "windows-speech", label: "Voces de Windows", selected: true }])) + ")"),
  selectEngine: (name) => runPage("window.onNexoEngineSelected && window.onNexoEngineSelected(true," + JSON.stringify(String(name)) + ")"),
  getVoices,
  selectVoice: (name) => { selectedVoiceName = String(name || ""); try { localStorage.setItem("nexo.windows.voice.name", selectedVoiceName); } catch {} getVoices(); runPage("window.onNexoVoiceSelected && window.onNexoVoiceSelected(true," + JSON.stringify(selectedVoiceName) + ")"); },
  previewVoice: (name) => { selectedVoiceName = String(name || ""); speak("Hola, soy NEXO. Esta es una prueba de voz."); },
  openVoiceSettings: () => { ipcRenderer.send("nexo:open-voice-settings"); runPage("window.onNexoSpeechStatus && window.onNexoSpeechStatus('Abriendo configuración de voz de Windows. Instalá el paquete Español (Estados Unidos) si no aparece en la lista.')"); }
};

const androidUpdater = {
  isWindows: () => true,
  getVersionName: () => ipcRenderer.sendSync("nexo:get-app-version"),
  fetchReleases: async (callbackName) => {
    try {
      const result = await ipcRenderer.invoke("nexo:windows-fetch-releases");
      runPage("window[" + JSON.stringify(String(callbackName)) + "] && window[" + JSON.stringify(String(callbackName)) + "](" + JSON.stringify(result) + ")");
    } catch (error) {
      const payload = { ok: false, error: error && error.message || "No se pudo consultar la release Windows." };
      runPage("window[" + JSON.stringify(String(callbackName)) + "] && window[" + JSON.stringify(String(callbackName)) + "](" + JSON.stringify(payload) + ")");
    }
  },
  installUpdate: async (url) => {
    try {
      const result = await ipcRenderer.invoke("nexo:windows-install-update", String(url || ""));
      runPage("window.onNativeUpdateMessage && window.onNativeUpdateMessage(" + JSON.stringify(result.message || "Actualización preparada.") + ")");
    } catch (error) {
      runPage("window.onNativeUpdateMessage && window.onNativeUpdateMessage(" + JSON.stringify("Falló la actualización: " + (error && error.message || "error desconocido")) + ")");
    }
  }
};


const androidControl = {
  discover: () => ipcRenderer.invoke("control:discover"),
  probe: host => ipcRenderer.invoke("control:probe", String(host || "")),
  startPairing: host => ipcRenderer.invoke("control:pair", String(host || "")),
  connectPaired: host => ipcRenderer.invoke("control:pair", String(host || "")),
  submitPairingCode: code => ipcRenderer.invoke("control:submit-code", String(code || "")),
  sendAction: action => ipcRenderer.invoke("control:key", String(action || "")),
  isReady: () => ipcRenderer.sendSync("control:is-ready"),
  supportsAppLinks: () => ipcRenderer.sendSync("control:supports-app-links"),
  supportsTextInput: () => ipcRenderer.sendSync("control:supports-text-input"),
  supportsAbsoluteVolume: () => ipcRenderer.sendSync("control:supports-absolute-volume"),
  getVolumeInfo: () => ipcRenderer.sendSync("control:get-volume-info"),
  setVolumePercent: percent => ipcRenderer.sendSync("control:set-volume-percent", Number(percent)),
  adjustVolumePercent: delta => ipcRenderer.sendSync("control:adjust-volume-percent", Number(delta)),
  sendKey: keyCode => ipcRenderer.sendSync("control:send-key-sync", Number(keyCode)),
  sendKeyBurst: (keyCode, count, intervalMs) => ipcRenderer.sendSync("control:send-key-burst", Number(keyCode), Number(count), Number(intervalMs)),
  hasActiveVolumeBurst: () => ipcRenderer.sendSync("control:has-key-burst"),
  stopVolumeBurst: () => ipcRenderer.sendSync("control:stop-key-burst"),
  launchApp: link => ipcRenderer.sendSync("control:launch-app", String(link || "")),
  sendText: value => ipcRenderer.sendSync("control:send-text", String(value || "")),
  cancel: () => ipcRenderer.invoke("control:disconnect")
};
ipcRenderer.on("control:event", (_event, payload) => {
  try { window.dispatchEvent(new CustomEvent("nexo-control-event", { detail: payload })); } catch {}
});
ipcRenderer.on("control:discovery", (_event, payload) => {
  try { window.dispatchEvent(new CustomEvent("nexo-control-discovery", { detail: payload })); } catch {}
});

contextBridge.exposeInMainWorld("AndroidApp", androidApp);
contextBridge.exposeInMainWorld("AndroidControl", androidControl);
contextBridge.exposeInMainWorld("AndroidSpeech", androidSpeech);
contextBridge.exposeInMainWorld("AndroidUpdater", androidUpdater);

if (window.speechSynthesis) {
  window.speechSynthesis.addEventListener("voiceschanged", () => {
    try { getVoices(); } catch {}
  });
}
