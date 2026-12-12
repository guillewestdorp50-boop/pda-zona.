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

test("encyclopedia merge preserves metadata from both devices and merges records by id", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const match = html.match(/function mergeEncyclopedia\(local,remote\)\s*\{[\s\S]*?\n \}/);
  assert.ok(match, "mergeEncyclopedia should exist in robot.html");
  const mergeEncyclopedia = vm.runInNewContext("(" + match[0] + ")");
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
  assert.deepEqual(merged.entries.map(item => item.id), ["shared", "remote-only", "local-only"]);
  assert.equal(merged.entries[0].title, "local edit");
  assert.deepEqual(merged.reports.map(item => item.id), ["remote-report", "local-report"]);
});

test("sync fingerprint ignores memory timestamps and JSON key order", async () => {
  const html = await readFile(new URL("../robot.html", import.meta.url), "utf8");
  const match = html.match(/function syncFingerprint\(value,docKey\)\s*\{[\s\S]*?\n \}/);
  assert.ok(match, "syncFingerprint should exist in robot.html");
  const syncFingerprint = vm.runInNewContext("(" + match[0] + ")");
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
  assert.match(syncSource, /if\(remoteDiff\)/);
});
