const fs = require("node:fs");
const path = require("node:path");

const sourceRoot = path.resolve(__dirname, "../renderer-source");
const rendererRoot = path.resolve(__dirname, "../renderer");

function copyFile(relativePath) {
  const source = path.join(sourceRoot, relativePath);
  const destination = path.join(rendererRoot, relativePath);
  if (!fs.existsSync(source)) {
    throw new Error("Falta un recurso requerido de NEXO: " + relativePath);
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

function copyDirectory(relativePath) {
  const source = path.join(sourceRoot, relativePath);
  const destination = path.join(rendererRoot, relativePath);
  if (!fs.existsSync(source)) {
    throw new Error("Falta una carpeta requerida de NEXO: " + relativePath);
  }
  fs.cpSync(source, destination, { recursive: true, force: true });
}

fs.rmSync(rendererRoot, { recursive: true, force: true });
fs.mkdirSync(rendererRoot, { recursive: true });

copyFile("robot.html");
copyFile("nexo-motion.js");
copyFile("nexo-pets.js");
copyFile("nexo-browser-worker.js");
copyDirectory("models");
copyDirectory("control");

console.log("NEXO Windows: interfaz, modelo 3D, movimientos, mascotas y módulo CONTROL preparados.");
