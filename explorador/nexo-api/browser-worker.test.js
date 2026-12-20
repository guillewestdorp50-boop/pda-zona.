import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("./browser-worker.js", import.meta.url), "utf8");

test("NEXO local runtime uses AI Horde and contains no hosted backend bindings", () => {
  assert.match(source, /https:\/\/oai\.aihorde\.net\/v1/);
  assert.match(source, /window\.NexoLocalApi/);
  assert.match(source, /provider:"AI Horde"/);
  assert.doesNotMatch(source, /Cloudflare|CF-|@cf\/|wrangler|env\.DB|Supabase|supabase/i);
  assert.doesNotThrow(() => new vm.Script(source, { filename: "browser-worker.js" }));
});

test("AI context budget preserves the system instruction and newest turns", () => {
  const match = source.match(/function fitContext\(inputMessages\)\s*\{[\s\S]*?\n \}/);
  assert.ok(match, "fitContext should exist");
  const fitContext = vm.runInNewContext("(" + match[0] + ")");
  const messages = [{ role: "system", content: "SYSTEM".repeat(1000) }];
  for (let i = 0; i < 80; i++) {
    messages.push({ role: "user", content: "old-" + i + "x".repeat(2500) });
    messages.push({ role: "assistant", content: "reply-" + i + "y".repeat(2500) });
  }
  messages.push({ role: "user", content: "LATEST_OPERATOR_MESSAGE" });
  const result = fitContext(messages);
  assert.equal(result[0].role, "system");
  assert.equal(result[0].content, "SYSTEM".repeat(1000));
  assert.ok(result.reduce((n, item) => n + item.content.length, 0) <= 30000);
  assert.equal(result.at(-1).content, "LATEST_OPERATOR_MESSAGE");
});
