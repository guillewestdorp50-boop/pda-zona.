const { contextBridge, ipcRenderer, webFrame } = require("electron");

let currentUtterance = null;
let selectedVoiceName = "";
let selectedRate = 0.88;

function runPage(code) {
  try { webFrame.executeJavaScript(code); } catch {}
}

function getVoices() {
  const voices = window.speechSynthesis ? window.speechSynthesis.getVoices() : [];
  const spanish = voices.filter(v => /^es(?:-|_)/i.test(v.lang || ""));
  const payload = spanish.map((voice, index) => ({
    name: voice.name,
    locale: voice.lang || "es-ES",
    localeLabel: voice.lang || "Español",
    network: false,
    selected: voice.name === selectedVoiceName || (!selectedVoiceName && index === 0),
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
  utterance.lang = voice && voice.lang || "es-AR";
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
  selectVoice: (name) => { selectedVoiceName = String(name || ""); getVoices(); runPage("window.onNexoVoiceSelected && window.onNexoVoiceSelected(true," + JSON.stringify(selectedVoiceName) + ")"); },
  previewVoice: (name) => { selectedVoiceName = String(name || ""); speak("Hola, soy NEXO. Esta es una prueba de voz."); },
  openVoiceSettings: () => runPage("window.onNexoSpeechStatus && window.onNexoSpeechStatus('Las voces se administran desde la configuración de Windows.')")
};

const androidUpdater = {
  getVersionName: () => "Windows " + process.versions.electron,
  fetchReleases: (callbackName) => runPage("window[" + JSON.stringify(String(callbackName)) + "] && window[" + JSON.stringify(String(callbackName)) + "]({ok:false,error:'El actualizador de Android no se utiliza en Windows.'})"),
  installUpdate: () => runPage("window.onNativeUpdateMessage && window.onNativeUpdateMessage('La actualización de Windows se distribuirá como instalador independiente.')")
};

contextBridge.exposeInMainWorld("AndroidApp", androidApp);
contextBridge.exposeInMainWorld("AndroidSpeech", androidSpeech);
contextBridge.exposeInMainWorld("AndroidUpdater", androidUpdater);

if (window.speechSynthesis) {
  window.speechSynthesis.addEventListener("voiceschanged", () => {
    try { getVoices(); } catch {}
  });
}
