import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import scenario from "../example/scenario.js";
import { once } from "../src/server.js";
import { badNetwork, random, trial } from "../src/trial.js";

const PORT = 4330, here = (path) => fileURLToPath(new URL(path, import.meta.url));
const DB = join(mkdtempSync(join(tmpdir(), "stock-")), "stock.db");
let site, network, browser;

before(async () => {
  site = spawn(process.execPath, [here("../example/server.js")], { env: { ...process.env, PORT, DB }, stdio: "ignore" });
  while (!(await fetch(`http://127.0.0.1:${PORT}/`).catch(() => null))) await new Promise((done) => setTimeout(done, 50));
  network = await badNetwork(() => PORT, random(1));
  browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
});
after(async () => {
  await browser.close();
  network.close();
  site.kill();
});

const open = async (through = network) => {
  through.up = true;
  const page = await (await browser.newContext()).newPage();
  await page.goto(`http://localhost:${through.port}/`);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.reload();
  return page;
};
const add = async (page, item, quantity = 1) => {
  await page.fill("[name=item]", item);
  await page.fill("[name=quantity]", String(quantity));
  await page.click("button");
  await page.waitForFunction((item) => document.forms[0].dataset.done?.endsWith(item), item);
};
const saved = (item) => new DatabaseSync(DB, { readOnly: true }).prepare("SELECT count(*) AS n FROM moves WHERE item = ?").get(item).n;

test("what is written without a connection survives a reload and arrives once", async () => {
  const page = await open();
  network.up = false;
  await add(page, "nails", 40);
  await page.reload();
  await page.getByText("1 change saved here, waiting for a connection.").waitFor();
  assert.equal(await page.locator("td", { hasText: "nails" }).count(), 1);
  assert.equal(saved("nails"), 0);
  network.up = true;
  await page.evaluate(() => window.neveroffline.retry());
  await page.waitForFunction(() => window.neveroffline.waiting.length === 0 && !document.getElementById("neveroffline"));
  assert.equal(saved("nails"), 1);
});

test("a write the server refuses later is shown, not dropped", async () => {
  const page = await open();
  network.up = false;
  await page.evaluate(() => fetch("/moves", { method: "POST", headers: { "content-type": "application/json" }, body: '{"item":"","quantity":1}' }));
  network.up = true;
  await page.evaluate(() => window.neveroffline.retry());
  await page.getByText("The server refused 1 change you made earlier.").waitFor();
  const [refused] = await page.evaluate(() => window.neveroffline.refused);
  assert.equal(refused.status, 422);
  await page.evaluate((id) => window.neveroffline.dismiss(id), refused.id);
  await page.waitForFunction(() => window.neveroffline.refused.length === 0);
});

test("with a connection the page gets the real answer", async () => {
  const page = await open();
  const status = await page.evaluate(async () => (await fetch("/moves", { method: "POST", headers: { "content-type": "application/json" }, body: '{"item":"rope","quantity":2}' })).status);
  assert.equal(status, 201);
  const wrong = await page.evaluate(async () => (await fetch("/moves", { method: "POST", headers: { "content-type": "application/json" }, body: '{"item":""}' })).status);
  assert.equal(wrong, 422);
});

test("a page cut half way through is replaced by the kept copy", async (t) => {
  const half = await badNetwork(() => PORT, () => 0.05);
  t.after(half.close);
  const page = await open(half);
  half.faults = true;
  await page.reload();
  assert.ok(half.cuts["half way through the answer"]);
  await page.fill("[name=item]", "bolts", { timeout: 3000 });
});

test("the same key changes the database once, and a crash leaves nothing behind", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE t (n)");
  const apply = once(db), work = () => (db.exec("INSERT INTO t VALUES (1)"), { status: 201, body: { ok: true } });
  assert.deepEqual(apply("a", work), apply("a", work));
  assert.throws(() => apply("b", () => (work(), assert.fail("crash"))));
  assert.equal(db.prepare("SELECT count(*) AS n FROM t").get().n, 1);
  apply("b", work);
  assert.equal(db.prepare("SELECT count(*) AS n FROM t").get().n, 2);
});

test("30 writes over a connection that keeps breaking arrive once and in order", async () => {
  const result = await trial(scenario({ port: 4331 }), { writes: 30, seed: 4 });
  assert.equal(result.once, 30, JSON.stringify(result));
  assert.equal(result.outOfOrder, 0);
});

test("a server that is down is asked again with patience", async () => {
  let asked = 0;
  const down = createServer(async (request, answer) => {
    if (request.method === "POST") return asked++, answer.writeHead(503).end();
    const page = await fetch(`http://127.0.0.1:${PORT}${request.url}`);
    answer.writeHead(page.status, { "content-type": page.headers.get("content-type") }).end(Buffer.from(await page.arrayBuffer()));
  }).listen(0);
  await new Promise((done) => down.once("listening", done));
  const page = await open({ port: down.address().port });
  await add(page, "glue");
  await page.waitForTimeout(6000);
  await page.context().close();
  down.close();
  assert.ok(asked >= 2 && asked <= 12, `${asked} times in 6 seconds`);
});

test("add copies two files", () => {
  const folder = mkdtempSync(join(tmpdir(), "public-"));
  assert.match(execFileSync(process.execPath, [here("../src/cli.js"), "add", folder], { encoding: "utf8" }), /<script src="\/neveroffline-client.js" defer>/);
  assert.deepEqual(readdirSync(folder).sort(), ["neveroffline-client.js", "neveroffline.js"]);
});
