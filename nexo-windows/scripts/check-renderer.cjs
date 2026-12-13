const fs = require("node:fs");
const vm = require("node:vm");
const html = fs.readFileSync("renderer-source/robot.html", "utf8");
const scripts = [...html.matchAll(/<script(?![^>]*\\bsrc=)[^>]*>([\\s\\S]*?)<\\/script>/gi)];
if (!scripts.length) throw new Error("No se encontraron scripts inline para validar.");
for (let i = 0; i < scripts.length; i++) {
  const source = scripts[i][1];
  if (!source.trim()) continue;
  new vm.Script(source, { filename: "robot-inline-" + (i + 1) + ".js" });
}
console.log("NEXO Windows: " + scripts.length + " bloques inline revisados sin errores de sintaxis.");
