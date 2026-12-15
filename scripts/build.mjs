// Embeds src/gate.html and src/content.html into the worker and writes
// dist/worker.js, ready to deploy with wrangler or paste into the
// Cloudflare dashboard.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const worker = readFileSync(join(root, "src/worker.js"), "utf8");
const gate = readFileSync(join(root, "src/gate.html"), "utf8");
const contentPath = existsSync(join(root, "src/content.html"))
  ? join(root, "src/content.html")
  : join(root, "src/content.example.html");
const content = readFileSync(contentPath, "utf8");

const out = worker
  .replace('"__GATE_HTML_PLACEHOLDER__"', JSON.stringify(gate))
  .replace('"__CONTENT_HTML_PLACEHOLDER__"', JSON.stringify(content));

if (out.includes("__GATE_HTML_PLACEHOLDER__") || out.includes("__CONTENT_HTML_PLACEHOLDER__")) {
  throw new Error("Placeholder replacement failed");
}
mkdirSync(join(root, "dist"), { recursive: true });
writeFileSync(join(root, "dist/worker.js"), out);
console.log("Built dist/worker.js (" + out.length + " bytes), content from " + contentPath);
