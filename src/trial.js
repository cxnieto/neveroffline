/** Uses a site in a real browser while its connection keeps breaking, and compares what people wrote with what arrived. */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, request as ask } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

export const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Sits between the browser and the site, and breaks the connection at the worst moments. */
export const badNetwork = async (target, chance) => {
  const cuts = { "before it arrives": 0, "after it arrives": 0, "half way through the answer": 0, "no connection": 0 };
  const network = { up: true, faults: false, cuts, port: 0 };
  const server = createServer((from, to) => {
    const cut = (how) => (cuts[how]++, from.socket.destroy());
    if (!network.up) return cut("no connection");
    const luck = network.faults ? chance() : 1, writes = from.method !== "GET";
    if (luck < (writes ? 0.12 : 0.04)) return cut("before it arrives");
    const there = ask({ host: "127.0.0.1", port: target(), path: from.url, method: from.method, headers: { ...from.headers, connection: "close" } }, (answer) => {
      const parts = [];
      answer.on("data", (part) => parts.push(part));
      answer.on("error", () => from.socket.destroy());
      answer.on("end", () => {
        const body = Buffer.concat(parts);
        if (writes && luck < 0.27) return cut("after it arrives");
        to.writeHead(answer.statusCode, answer.headers);
        if (luck < (writes ? 0.35 : 0.07) && body.length > 1) return to.write(body.subarray(0, body.length >> 1), () => cut("half way through the answer"));
        to.end(body);
      });
    });
    there.on("error", () => from.socket.destroy());
    from.pipe(there);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return Object.assign(network, { port: server.address().port, close: () => (server.closeAllConnections(), server.close()) });
};

/** Browsers stop an idle service worker whenever they like. This does it at a random moment. */
const stopWorkers = async (page) => {
  const devtools = await page.context().newCDPSession(page);
  await devtools.send("ServiceWorker.enable");
  await devtools.send("ServiceWorker.stopAllWorkers");
  await devtools.detach();
};

/**
 * `act` does one write as a person would, and says whether the page told them it was saved.
 * scenario: { start(): { command, env, port }, ready?: path, act(page, n): Promise<boolean>, arrived(): Promise<string[]>, name(n): string, prepare?(page) }
 */
export const trial = async (scenario, { writes = 100, seed = 1, killServer = true, log = () => {} } = {}) => {
  const chance = random(seed), profile = mkdtempSync(join(tmpdir(), "neveroffline-"));
  let site;
  const boot = async () => {
    const { command, env, cwd, port } = scenario.start();
    if (!site && (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false))) throw new Error(`Something else is already using port ${port}`);
    site = spawn(command[0], command.slice(1), { env: { ...process.env, ...env }, cwd, stdio: "ignore" });
    for (let i = 0; i < 100; i++) {
      if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) return;
      await sleep(50);
    }
    throw new Error("The site did not start");
  };
  await boot();
  const leave = () => site.kill("SIGKILL");
  process.once("exit", leave);
  const network = await badNetwork(() => scenario.start().port, chance), url = `http://localhost:${network.port}/`;
  const open = () => chromium.launchPersistentContext(profile, { executablePath: process.env.CHROME || undefined, viewport: { width: 1000, height: 800 } });
  let browser = await open(), page = browser.pages()[0] ?? (await browser.newPage());
  const visit = async () => page.goto(url + (scenario.path ?? ""), { waitUntil: "load", timeout: 15000 }).catch(() => {});
  await visit();
  await scenario.prepare?.(page, url);
  await sleep(1500);
  await visit();
  const events = { "tab closed": 0, "browser closed": 0, "server killed": 0, "connection lost": 0, "worker stopped": 0 }, told = [];
  network.faults = true;
  const began = Date.now();
  let stuck = false;
  for (let n = 0; n < writes; n++) {
    const luck = chance();
    if (luck < 0.1) (network.up = !network.up), network.up || events["connection lost"]++;
    else if (luck < 0.14) events["tab closed"]++, await page.close(), (page = await browser.newPage()), await visit();
    else if (luck < 0.155) events["browser closed"]++, await browser.close(), (browser = await open()), (page = browser.pages()[0] ?? (await browser.newPage())), await visit();
    else if (luck < 0.18 && killServer) events["server killed"]++, site.kill("SIGKILL"), await sleep(50), await boot();
    else if (luck < 0.21) events["worker stopped"]++, await stopWorkers(page);
    if (stuck) await visit();
    stuck = false;
    told.push(await scenario.act(page, n).catch((error) => {
      log(`write ${n}: ${error.message.split("\n")[0]} at ${page.url()}`);
      stuck = true;
      return false;
    }));
    if (n % 25 === 24) log(`${n + 1} writes`);
  }
  Object.assign(network, { up: true, faults: false });
  const wanted = Array.from({ length: writes }, (_, n) => scenario.name(n));
  if (page.isClosed()) page = await browser.newPage();
  await visit();
  for (let i = 0; i < 60; i++) {
    await page.evaluate(() => window.neveroffline?.retry()).catch(() => {});
    await sleep(500);
    const left = await page.evaluate(() => window.neveroffline?.waiting.length ?? 0).catch(() => 1);
    if (!left && i > 3) break;
  }
  const arrived = await scenario.arrived();
  await browser.close();
  leave();
  process.off("exit", leave);
  network.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  const count = (name) => arrived.filter((a) => a === name).length;
  const first = wanted.map((w) => arrived.indexOf(w)).filter((i) => i >= 0);
  const is = (test) => wanted.filter((w, n) => test(count(w), told[n])).length;
  return {
    writes, seed, once: is((c) => c === 1), repeated: is((c) => c > 1),
    lostSilently: is((c, said) => !c && said), lostWithWarning: is((c, said) => !c && !said), savedButToldNot: is((c, said) => c && !said),
    outOfOrder: first.filter((at, i) => i && at < first[i - 1]).length, cuts: network.cuts, events, seconds: Math.round((Date.now() - began) / 1000),
  };
};
