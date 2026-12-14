// NEXO 1.0.219: validaciones de recuperación y compatibilidad de versión.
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

test("encyclopedia merge preserves metadata from both devices and merges records by id", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const match = html.match(/function mergeEncyclopedia\(local,remote\)\s*\{[\s\S]*?\n \}/);
  assert.ok(match, "mergeEncyclopedia should exist in robot.html");
  const parseJson = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };
  const mergeEncyclopedia = vm.runInNewContext("(" + match[0] + ")", { parseJson });
  const local = {
    schema: 1, createdAt: "2026-12-10T10:00:00.000Z",
    study: { startDate: "2026-12-10", targetDays: 365, localFlag: true },
    entries: [{ id: "shared", title: "local edit" }, { id: "local-only" }],
    reports: [{ id: "local-report" }]
  };
  const remote = {
    schema: 2, remoteMeta: "preserve",
    study: { endDate: "2027-12-10", remoteFlag: true },
    entries: [{ id: "shared", title: "remote copy" }, { id: "remote-only" }],
    reports: [{ id: "remote-report" }]
  };
  const merged = mergeEncyclopedia(JSON.stringify(local), JSON.stringify(remote));
  assert.equal(merged.schema, 1);
  assert.equal(merged.remoteMeta, "preserve");
  assert.equal(merged.createdAt, local.createdAt);
  assert.deepEqual(JSON.parse(JSON.stringify(merged.study)), {
    startDate: "2026-12-10", endDate: "2027-12-10", targetDays: 365,
    localFlag: true, remoteFlag: true
  });
  assert.deepEqual(Array.from(merged.entries, item => item.id), ["shared", "remote-only", "local-only"]);
  assert.equal(merged.entries[0].title, "local edit");
  assert.deepEqual(Array.from(merged.reports, item => item.id), ["remote-report", "local-report"]);
});

test("sync fingerprint ignores memory timestamps and JSON key order", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const match = html.match(/function syncFingerprint\(value,docKey\)\s*\{[\s\S]*?\n \}/);
  assert.ok(match, "syncFingerprint should exist in robot.html");
  const parseJson = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };
  const stableJson = value => Array.isArray(value) ? "[" + value.map(stableJson).join(",") + "]" :
    value && typeof value === "object" ? "{" + Object.keys(value).sort().map(key => JSON.stringify(key) + ":" + stableJson(value[key])).join(",") + "}" :
    JSON.stringify(value);
  const syncFingerprint = vm.runInNewContext("(" + match[0] + ")", { parseJson, stableJson });
  assert.equal(
    syncFingerprint('{"updatedAt":"2026-12-12T10:00:00Z","history":[],"profile":{}}', "memory"),
    syncFingerprint('{"profile":{},"history":[],"updatedAt":"2026-12-12T11:00:00Z"}', "memory")
  );
  assert.notEqual(
    syncFingerprint('{"entries":[{"id":"a"}]}', "encyclopedia"),
    syncFingerprint('{"entries":[{"id":"b"}]}', "encyclopedia")
  );
});

test("account synchronization updates the running interface without reloading the app", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const start = html.indexOf(" async function syncNow(){");
  const end = html.indexOf(" async function authenticate(mode){", start);
  assert.ok(start >= 0 && end > start, "syncNow should exist before authenticate");
  const syncSource = html.slice(start, end);
  assert.doesNotMatch(syncSource, /location\.reload\s*\(/);
  assert.match(syncSource, /window\.NexoEncyclopediaRefresh\(\)/);
  assert.match(syncSource, /restoreConversation\(\)/);
  assert.match(syncSource, /await recoverSavedAndroidChats\(\)/);
  assert.match(syncSource, /if\(remoteDiff\)/);
});


test("raw historical JSON backup imports all original messages into the main conversation", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  assert.match(html, /backup\.format==='NEXO_HISTORY_RAW_EXPORT_V1'/);
  assert.match(html, /history:Array\.isArray\(backup\.history\)\?backup\.history/);
  assert.match(html, /history\.splice\(0,history\.length,\.\.\.combined\)/);
  assert.match(html, /saveNexoState\(\);restoreConversation\(\)/);
  assert.match(html, /history\.forEach\(m=>addMessage/);
});

test("migration candidate advances the app version and preserves signed update checks", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const java = await readFile(new URL("../android/app/src/main/java/com/pdazona/explorador/MainActivity.java", import.meta.url), "utf8");
  const gradle = await readFile(new URL("../android/app/build.gradle", import.meta.url), "utf8");
  const workflow = await readFile(new URL("../../.github/workflows/exploradores-apk.yml", import.meta.url), "utf8");
  assert.match(gradle, /versionCode 231/);
  assert.match(gradle, /versionName '1.0.230'/);
  assert.match(java, /getVersionCode\(\) \{ return appVersionCode\(\); \}/);
  assert.match(java, /raw\.githubusercontent\.com\/guillewestdorp50-boop\/pda-zona\./);
  assert.match(java, /compact\.put\("version_code", item\.optInt\("version_code", 0\)\)/);
  assert.match(java, /content\.getBytes\(StandardCharsets\.UTF_8\)\.length > 100L \* 1024L \* 1024L/);
  assert.match(java, /length > 100L \* 1024L \* 1024L/);
  assert.match(html, /getVersionCode\(\)/);
  assert.match(html, /publishedCode > installedCode/);
  assert.match(html, /file\.size>1024\*1024\*1024/);
  assert.match(html, /El archivo supera el límite de 1 GB/);
  assert.match(workflow, /exploradores-v1.0.215-r2/);
  assert.match(workflow, /version_code: Number/);
});

test("logout locks the complete interface until the user authenticates again", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  assert.match(html, /body\.nexo-auth-locked #shell\{visibility:hidden!important;pointer-events:none!important\}/);
  assert.match(html, /\$\('nexoAccountClose'\)\.hidden=!authenticated/);
  assert.match(html, /if\(token\)overlay\.hidden=true/);
  assert.match(html, /if\(token&&e\.target===overlay\)overlay\.hidden=true/);
  assert.match(html, /if\(!token&&e\.key==='Escape'\)/);
  assert.match(html, /overlay\.hidden=false;try\{await clearKey\(\)/);
  assert.match(html, /Iniciá sesión para acceder a NEXO\. Tus datos locales permanecen guardados\./);
  assert.match(html, /await syncNow\(\);overlay\.hidden=true/);
  assert.match(html, /setBusy\(false,'La sesión venció o dejó de ser válida/);
  assert.match(html, /else setBusy\(false,e\.message\)/);
});

// Publicación verificada: la prueba acepta la versión vigente y mantiene el ancla histórica 1.0.215-r2.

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

test("voice core receives encyclopedia archive records for semantic recall", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const worker = await readFile(new URL("./worker.js", import.meta.url), "utf8");
  assert.match(html, /NexoEncyclopediaGetRecallArchive/);
  assert.match(html, /encyclopediaArchive/);
  assert.match(worker, /form\.get\("encyclopediaArchive"\)/);
  assert.match(worker, /retrieveMemoryContext\(transcript, \[\.\.\.\(Array\.isArray\(memoryArchive\)/);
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

test("every saved NEXO message gets a stable unique ID and encrypted account autosync is scheduled", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  assert.match(html, /if\(!item\.id\)item\.id='nexo-msg-/);
  assert.match(html, /if\(typeof item\.timestamp==='number'\)/);
  assert.match(html, /window\.dispatchEvent\(new Event\('nexo:memory-saved'\)\)/);
  assert.match(html, /window\.addEventListener\('nexo:memory-saved',scheduleAutomaticSync\)/);
  assert.match(html, /if\(window\.NexoChatBusy\|\|syncing\)/);
  assert.match(html, /await syncNow\(\)/);
});
test("legacy histories preserve repeated identical messages when synchronizing devices", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  assert.match(html, /legacy-\+index\+/);
  assert.match(html, /\.filter\(item=>item&&typeof item==='object'\)\.map\(\(item,index\)=>\(\.\.\.item,id:String\(item\.id\|\|legacyId\(item,index\)\)\)\)/);
});
