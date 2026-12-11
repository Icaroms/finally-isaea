import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const rootDir = dirname(scriptDir);
const srcWorker = join(
  rootDir,
  "node_modules",
  "pdfjs-dist",
  "build",
  "pdf.worker.min.mjs"
);
const destWorker = join(rootDir, "public", "pdf.worker.min.mjs");

if (!existsSync(srcWorker)) {
  console.warn("pdf.worker.min.mjs nao encontrado em node_modules; ignorado.");
  process.exit(0);
}

mkdirSync(dirname(destWorker), { recursive: true });
copyFileSync(srcWorker, destWorker);
console.log("Worker pdf.js atualizado em public/pdf.worker.min.mjs");
