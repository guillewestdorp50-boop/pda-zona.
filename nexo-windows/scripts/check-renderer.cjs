const fs = require("node:fs");
const vm = require("node:vm");
const html = fs.readFileSync("renderer-source/robot.html", "utf8");
const browserWorker = fs.readFileSync("renderer-source/nexo-browser-worker.js", "utf8");
new vm.Script(browserWorker, { filename: "nexo-browser-worker.js" });
const scripts = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)]
  .filter(match => !/\bsrc\s*=/.test(match[1]) && !/\btype\s*=\s*["'](?:importmap|application\/json|application\/ld\+json)["']/i.test(match[1]));
if (!scripts.length) throw new Error("No se encontraron scripts JavaScript inline para validar.");
for (let i = 0; i < scripts.length; i++) {
  const source = scripts[i][2];
  if (!source.trim()) continue;
  new vm.Script(source, { filename: "robot-inline-" + (i + 1) + ".js" });
}
console.log("NEXO Windows: worker local y " + scripts.length + " bloques JavaScript inline revisados sin errores de sintaxis.");
