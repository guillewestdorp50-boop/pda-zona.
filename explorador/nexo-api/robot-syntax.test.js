// NEXO 1.0.219: validaciones de recuperación y compatibilidad de versión.
// Publicación estable autorizada por WEST el 2026-12-20.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

test("all classic inline scripts in robot.html parse without syntax errors", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(match => !/type=["'](?:module|importmap)["']/.test(match[1]))
    .map(match => match[2])
    .filter(source => source.trim().length > 0);
  assert.ok(scripts.length > 0, "robot.html should contain inline scripts");
  scripts.forEach((source, index) => {
    assert.doesNotThrow(() => new vm.Script(source, { filename: "robot-inline-" + index + ".js" }));
  });
});

test("typed chat client searches the imported full history before sending a message", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const match = html.match(/function buildNexoMemoryRecall\(query\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, "buildNexoMemoryRecall should exist");
  const history = [
    {role:"user",content:"Nexo salió otro viaje de 60 kilómetros."},
    {role:"assistant",content:"Estoy listo para acompañarte."},
    {role:"user",content:"Es un viaje con pasajeros. Lo llevo para Villa María y después me vuelvo solo."},
    {role:"assistant",content:"Entiendo, lo llevás a Villa María y regresás solo."},
    {role:"user",content:"Estoy llegando al domicilio del pasajero."}
  ];
  const recall = vm.runInNewContext("(" + match[0] + ")", {history,window:{NexoEncyclopediaRecall:()=>""}})("Qué te pareció el viaje a Villa María?");
  assert.match(recall, /Lo llevo para Villa María/i);
  assert.match(recall, /me vuelvo solo/i);
  assert.match(recall, /domicilio del pasajero/i);
});

test("raw historical JSON backup imports all original messages into the main conversation", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  assert.match(html, /backup\.format==='NEXO_HISTORY_RAW_EXPORT_V1'/);
  assert.match(html, /history:Array\.isArray\(backup\.history\)\?backup\.history/);
  assert.match(html, /history\.splice\(0,history\.length,\.\.\.combined\)/);
  assert.match(html, /saveNexoState\(\);restoreConversation\(\)/);
  assert.match(html, /history\.forEach\(m=>addMessage/);
});

test("Android WebView exposes a native JSON document picker and import preserves local memory", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const java = await readFile(new URL("../android/app/src/main/java/com/pdazona/explorador/MainActivity.java", import.meta.url), "utf8");
  assert.match(java, /onShowFileChooser\(WebView view, ValueCallback<Uri\[]>/);
  assert.match(java, /Intent\.ACTION_OPEN_DOCUMENT/);
  assert.match(java, /REQUEST_OPEN_NEXO_BACKUP/);
  assert.match(html, /async function importNexoBackup\(file\)/);
  assert.match(html, /Se combinará el respaldo con la memoria actual/);
  assert.match(html, /history\.splice\(0,history\.length/);
  assert.doesNotMatch(html.slice(html.indexOf("async function importNexoBackup(file)"), html.indexOf("window.onNexoBackupSaved")), /store\.clear\(\)/);
});

// Publicación Android NEXO 1.0.221: importador de respaldos de hasta 1 GB. [publish]


test("all saved Android conversations are automatically loaded into the primary chat at startup", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const startup = html.slice(html.indexOf("restoreConversation();\n// NEXO 1.0.225"), html.indexOf("function setNexoMode(mode)"));
  assert.match(startup, /readSavedConversationFiles/);
  assert.match(startup, /recoverSavedAndroidChats\(\)/);
  assert.match(html, /history\.forEach\(m=>addMessage/);
  assert.match(html, /history\.splice\(0,history\.length,\.\.\.imported,\.\.\.extras\)/);
});


test("recovered Android history is visibly rendered in the primary chat and starts at the history marker", async () => {
 const html=await readFile(new URL("../robot.html",import.meta.url),"utf8");
 const recovery=html.slice(html.indexOf("async function recoverSavedAndroidChats"),html.indexOf("function bindRecoverSavedChatsButton"));
 assert.match(recovery,/messagesEl\.querySelectorAll\('\.msg'\)/);
 assert.match(recovery,/className='history-recovery-marker'/);
 assert.match(recovery,/messagesEl\.insertBefore\(marker,messagesEl\.firstChild\)/);
 assert.match(recovery,/messagesEl\.scrollTop=0/);
 assert.match(recovery,/burbujas comprobadas dentro del chat principal/);
});

test("NEXO archive imports memory, individual conversations and encyclopedia JSON formats", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  assert.match(html, /backup\.format==='NEXO_MEMORY_BACKUP'/);
  assert.match(html, /backup\.format==='NEXO_CONVERSATION_V1'/);
  assert.match(html, /backup\.format==='NEXO_HISTORY_RAW_EXPORT_V1'/);
  assert.match(html, /backup\.format==='NEXO_ENCYCLOPEDIA_V1'/);
  assert.match(html, /window\.NexoEncyclopediaImportData/);
  assert.match(html, /window\.NexoEncyclopediaRecall/);
  assert.match(html, /await importNexoBackup\(file\)/);
  assert.doesNotMatch(html, /history:history\.slice\(-2000\)/);
  assert.doesNotMatch(html, /content:String\(m\.content\|\|""\)\.slice\(0,2500\)/);
  assert.doesNotMatch(html, /content:String\(item\.content\|\|''\)\.slice\(0,2200\)/);
});

test("large NEXO_MEMORY_BACKUP v1 with rawState imports every message", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const match = html.match(/function normalizeNexoBackupState\(backup\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, "normalizeNexoBackupState should exist");
  const normalize = vm.runInNewContext("(" + match[0] + ")", {});
  const messages = Array.from({length:687}, (_,i) => ({
    role: i % 2 ? "assistant" : "user",
    content: "Mensaje histórico " + (i+1),
    timestamp: new Date(2026,0,1,0,i).toISOString()
  }));
  const backup = {
    format: "NEXO_MEMORY_BACKUP",
    schemaVersion: 1,
    rawState: JSON.stringify({
      history: messages,
      profile: {name:"Guille"},
      memorySummary: "Continuidad histórica completa",
      memoryMessageCount: 687,
      recoveryBootstrapVersion: 1,
      updatedAt: "2026-12-13T07:00:00.000Z"
    })
  };
  const incoming = normalize(backup);
  assert.equal(incoming.history.length, 687);
  assert.equal(incoming.history[0].content, "Mensaje histórico 1");
  assert.equal(incoming.history[686].content, "Mensaje histórico 687");
  assert.equal(incoming.profile.name, "Guille");
  assert.equal(incoming.memoryMessageCount, 687);
  assert.match(incoming.memorySummary, /Continuidad histórica completa/);
});

test("NEXO_MEMORY_BACKUP v1 remains compatible with legacy state payloads", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const match = html.match(/function normalizeNexoBackupState\(backup\)\s*\{[\s\S]*?\n\}/);
  assert.ok(match, "normalizeNexoBackupState should exist");
  const normalize = vm.runInNewContext("(" + match[0] + ")", {});
  const incoming = normalize({format:"NEXO_MEMORY_BACKUP",schemaVersion:1,state:{
    history:[{role:"user",content:"legacy"}],profile:{name:"Legacy"},memorySummary:"old",memoryMessageCount:1
  }});
  assert.equal(incoming.history[0].content, "legacy");
  assert.equal(incoming.profile.name, "Legacy");
});

test("typed chat sends the complete local history and retrieval from the complete local archive", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  assert.match(html, /memoryMatches:buildNexoMemoryRecall\(text\)/);
  assert.match(html, /messages:history\.map/);
  assert.doesNotMatch(html, /history\.slice\(-16\)/);
  assert.doesNotMatch(html, /rows\.slice\(0,12\)/);
  assert.match(html, /history\.length-4/);
  assert.match(html, /ARCHIVO HISTÓRICO COMPLETO CONSULTADO/);
});


test("Christmas 3D scene is isolated from NEXO chat and its GLB assets are packaged", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const scene = await readFile(new URL("../nexo-christmas.js", import.meta.url), "utf8");
  const gradle = await readFile(new URL("../android/app/build.gradle", import.meta.url), "utf8");
  assert.match(html, /nexo-christmas\.js\?v=1\.0\.\d+/);
  assert.match(gradle, /christmas-tree\.glb/);
  assert.match(gradle, /christmas-gift\.glb/);
  assert.match(gradle, /nexo-christmas\.js/);
  assert.match(scene, /christmas-tree\.glb/);
  assert.match(scene, /christmas-gift\.glb/);
  assert.match(scene, /requestAnimationFrame/);
  assert.doesNotMatch(scene, /sendToNexo|messagesEl|localStorage|history\.push|fetch\(/);
});


test("AI Horde selects the model with the strongest live worker availability before model preference", async () => {
  const worker = await readFile(new URL("./browser-worker.js", import.meta.url), "utf8");
  assert.match(worker, /function availability\(item\)[\s\S]*?return workers\/\(queued\+1\);/);
  assert.match(worker, /candidates\.sort\(\(a,b\)=>availability\(b\)-availability\(a\)[\s\S]*?rank\(a\.id\)-rank\(b\.id\)/);
});


test("Android voice messages keep the original WAV clip and use the system recognizer without forcing offline mode", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const java = await readFile(new URL("../android/app/src/main/java/com/pdazona/explorador/MainActivity.java", import.meta.url), "utf8");
  const worker = await readFile(new URL("./browser-worker.js", import.meta.url), "utf8");
  const filePaths = await readFile(new URL("../android/app/src/main/res/xml/file_paths.xml", import.meta.url), "utf8");
  assert.match(java, /AudioRecord/);
  assert.match(java, /SpeechRecognizer\.createSpeechRecognizer\(this\)/);
  assert.doesNotMatch(java, /SpeechRecognizer\.createOnDeviceSpeechRecognizer/);
  assert.match(java, /RecognizerIntent\.EXTRA_PREFER_OFFLINE, false/);
  assert.match(java, /RecognizerIntent\.EXTRA_AUDIO_SOURCE/);
  assert.match(java, /RecognizerIntent\.EXTRA_AUDIO_INJECT_SOURCE/);
  assert.match(java, /FileProvider\.getUriForFile/);
  assert.match(filePaths, /<cache-path name="nexo_voice_cache" path="\."\s*\/>/);
  assert.doesNotMatch(java, /isOnDeviceRecognitionAvailable\(this\)/);
  assert.match(java, /createNativeWavFile/);
  assert.match(html, /window\.onNativeAudioTranscript/);
  assert.match(html, /sendVoiceMessage\(voicePendingBlob,voicePendingTranscript\)/);
  assert.match(html, /await saveAudioLocally\(audioId,blob\)/);
  assert.match(html, /saveUntranscribedNativeVoice/);
  assert.match(worker, /form\.get\("transcript"\)/);
  assert.match(worker, /window\.NexoLocalEngine\.fetch/);
  assert.doesNotMatch(worker, /VOICE_MODEL/);
  assert.doesNotMatch(worker, /La voz no está disponible en modo sin servidor/);
});

test("Chispa walks for 60 effective seconds, then sits facing the Christmas tree for ten minutes", async () => {
  const pets = await readFile(new URL("../nexo-pets.js", import.meta.url), "utf8");
  const christmas = await readFile(new URL("../nexo-christmas.js", import.meta.url), "utf8");
  assert.match(pets, /cycleElapsed>=60/);
  assert.match(pets, /routePauseUntil=t\+600/);
  assert.match(pets, /getChispaSeat/);
  assert.match(christmas, /getChispaSeat: \(\) =>/);
  assert.match(christmas, /facingX: TREE_OFFSET_X \+ 0\.02/);
  assert.doesNotMatch(pets, /cycleElapsed>=30/);
});


test("saved WAV voice messages can be sent to the system recognizer again and their text is persisted", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const java = await readFile(new URL("../android/app/src/main/java/com/pdazona/explorador/MainActivity.java", import.meta.url), "utf8");
  assert.match(html, /transcribeSavedAudio\(id,transcript,transcriptButton\)/);
  assert.match(html, /window\.AndroidAudio\.transcribeSavedAudio\(base64,id\)/);
  assert.match(html, /window\.onSavedAudioTranscript=/);
  assert.match(html, /message\.content=value;saveNexoState\(\)/);
  assert.match(html, /button\.dataset\.transcribed='true'/);
  assert.match(java, /@JavascriptInterface public void transcribeSavedAudio\(String base64Wav, String audioId\)/);
  assert.match(java, /header\.getShort\(20\) != 1/);
  assert.match(java, /onSavedAudioTranscript/);
});


test("Chispa puppy GLB shaping preserves the original rig and six animation clips", async () => {
  const gradle = await readFile(new URL("../android/app/build.gradle", import.meta.url), "utf8");
  const pets = await readFile(new URL("../nexo-pets.js", import.meta.url), "utf8");
  assert.match(gradle, /shapeChispaPuppyModel/);
  assert.match(gradle, /'Head': \[1\.30d, 1\.28d, 1\.02d\]/);
  assert.match(gradle, /requiredClips = \['Idle', 'Walk', 'Trot', 'Run', 'Sit', 'Bark'\]/);
  assert.match(gradle, /channel\.target\?\.path == 'scale'/);
  assert.match(gradle, /chispaPuppyModelFile/);
  assert.match(pets, /loadPetModel\('\.\/models\/chispa-beagle\.glb',true\)/);
  assert.match(pets, /petModelFallbackAttempted/);
});

test("native audio transcription retries a no-match result once with Spanish from Spain", async () => {
  const java = await readFile(new URL("../android/app/src/main/java/com/pdazona/explorador/MainActivity.java", import.meta.url), "utf8");
  assert.match(java, /error == SpeechRecognizer\.ERROR_NO_MATCH/);
  assert.match(java, /transcript\.isEmpty\(\) && allowLocaleFallback/);
  assert.match(java, /startNativeAudioTranscription\("es-ES", savedAudioId, false\)/);
  assert.match(java, /No se reconocieron palabras en el mensaje con español argentino ni español de España/);
});
