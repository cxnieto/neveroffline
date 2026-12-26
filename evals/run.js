import { existsSync, readFileSync, writeFileSync } from "node:fs";
import stock from "../example/scenario.js";
import { trial } from "../src/trial.js";
import php from "./php.js";

const WAYS = {
  "example, without neveroffline": () => stock({ env: { PLAIN: 1 } }),
  "example, browser side only": () => stock({ env: { NO_KEYS: 1 } }),
  "example, with the server part": () => stock(),
  "PHP site, without neveroffline": () => php({ plain: true }),
  "PHP site, browser side only": () => php(),
};
const [seeds = 5, writes = 100, only = ""] = process.argv.slice(2);
const file = new URL("results.json", import.meta.url);
const rows = existsSync(file) ? JSON.parse(readFileSync(file)) : {};
for (const [name, make] of Object.entries(WAYS)) {
  if (!name.includes(only)) continue;
  const runs = [];
  for (let seed = 1; seed <= seeds; seed++) runs.push(await trial(make(), { writes: Number(writes), seed }));
  const sum = (get) => runs.reduce((n, r) => n + get(r), 0);
  rows[name] = Object.fromEntries(["writes", "once", "repeated", "lostSilently", "lostWithWarning", "savedButToldNot", "outOfOrder"].map((k) => [k, sum((r) => r[k])]));
  for (const group of ["cuts", "events"]) rows[name][group] = Object.fromEntries(Object.keys(runs[0][group]).map((k) => [k, sum((r) => r[group][k])]));
  writeFileSync(file, JSON.stringify(rows, null, 1));
  console.log(name, JSON.stringify(rows[name]));
}
process.exit();
