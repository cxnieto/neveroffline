/** A stock counter. It worked before neveroffline: PLAIN=1 serves it that way. */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { once } from "../src/server.js";

const { PLAIN, NO_KEYS, PORT = 3000, DB = "stock.db" } = process.env;
const db = new DatabaseSync(DB);
db.exec("PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS moves (id INTEGER PRIMARY KEY, item TEXT NOT NULL, quantity INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP)");
const apply = once(db);
const page = readFileSync(new URL("public/index.html", import.meta.url), "utf8");
const files = { "/neveroffline.js": "../src/worker.js", "/neveroffline-client.js": "../src/client.js" };

createServer(async (request, response) => {
  const give = (status, body, type = "application/json") => response.writeHead(status, { "content-type": type }).end(type === "application/json" ? JSON.stringify(body) : body);
  if (request.method === "GET" && request.url === "/") return give(200, PLAIN ? page.replace(/<script src="\/neveroffline.*\n/, "") : page, "text/html; charset=utf-8");
  if (request.method === "GET" && files[request.url]) return give(200, readFileSync(new URL(files[request.url], import.meta.url)), "text/javascript");
  if (request.method === "GET" && request.url === "/moves") return give(200, db.prepare("SELECT id, item, quantity, at FROM moves ORDER BY id DESC LIMIT 50").all());
  if (request.method === "POST" && request.url === "/moves") {
    let text = "";
    for await (const part of request) text += part;
    const { item, quantity } = JSON.parse(text);
    if (!item || !Number.isInteger(quantity)) return give(422, { error: "Say what and how many" });
    const answer = apply(NO_KEYS ? null : request.headers["idempotency-key"], () => {
      const { lastInsertRowid } = db.prepare("INSERT INTO moves (item, quantity) VALUES (?, ?)").run(item, quantity);
      return { status: 201, body: { id: Number(lastInsertRowid), item, quantity } };
    });
    return give(answer.status, answer.body);
  }
  give(404, { error: "Not found" });
}).listen(PORT, () => console.log(`http://localhost:${PORT}`));
