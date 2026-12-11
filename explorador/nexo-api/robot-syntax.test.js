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
