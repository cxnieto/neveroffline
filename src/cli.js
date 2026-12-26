#!/usr/bin/env node
import { copyFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [command, target, ...rest] = process.argv.slice(2);
const option = (name, otherwise) => (rest.includes(`--${name}`) ? Number(rest[rest.indexOf(`--${name}`) + 1]) : otherwise);

if (command === "add" && target && existsSync(target)) {
  for (const [from, to] of [["worker.js", "neveroffline.js"], ["client.js", "neveroffline-client.js"]]) copyFileSync(new URL(from, import.meta.url), join(target, to));
  console.log(`Copied neveroffline.js and neveroffline-client.js to ${target}. They have to be served from the root of the site.\nAdd this to every page:\n\n  <script src="/neveroffline-client.js" defer></script>\n`);
} else if (command === "test" && target) {
  const { trial } = await import("./trial.js");
  const { default: scenario } = await import(pathToFileURL(resolve(target)));
  const r = await trial(typeof scenario === "function" ? scenario() : scenario, { writes: option("writes", 100), seed: option("seed", 1), log: console.log });
  const cuts = Object.values(r.cuts).reduce((a, b) => a + b, 0);
  console.log(`\n${r.writes} writes, ${cuts} broken connections, ${Object.entries(r.events).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  console.log(`arrived once ${r.once}, repeated ${r.repeated}, lost ${r.lostSilently + r.lostWithWarning} (${r.lostSilently} without a warning), out of order ${r.outOfOrder}`);
  process.exit(r.once === r.writes && !r.outOfOrder ? 0 : 1);
} else {
  console.log("neveroffline add <public folder>\nneveroffline test <scenario.js> [--writes 100] [--seed 1]");
  process.exit(command ? 1 : 0);
}
