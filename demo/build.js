// node demo/build.js [folder]: the page with the two files of neveroffline, as `neveroffline add` copies them.
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const out = process.argv[2] ?? "demo/dist";
mkdirSync(out, { recursive: true });
for (const [from, to] of [["index.html", "index.html"], ["page.js", "page.js"], ["worker.js", "worker.js"], ["../src/worker.js", "neveroffline.js"], ["../src/client.js", "neveroffline-client.js"]]) copyFileSync(fileURLToPath(new URL(from, import.meta.url)), join(out, to));
