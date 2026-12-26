import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

/** How a person uses the stock counter, for `neveroffline test example/scenario.js`. */
export default ({ port = 4310, env = {} } = {}) => {
  const DB = join(mkdtempSync(join(tmpdir(), "stock-")), "stock.db");
  return {
    start: () => ({ command: [process.execPath, new URL("server.js", import.meta.url).pathname.replace(/^\/(\w:)/, "$1")], env: { ...env, PORT: port, DB, NODE_NO_WARNINGS: "1" }, port }),
    name: (n) => `box ${n}`,
    async act(page, n) {
      await page.fill("[name=item]", `box ${n}`, { timeout: 3000 });
      await page.click("button", { timeout: 3000 });
      await page.waitForFunction((n) => document.forms[0].dataset.done?.endsWith(`box ${n}`), n, { timeout: 9000 });
      return page.evaluate(() => !document.forms[0].dataset.done.startsWith("not"));
    },
    arrived: async () => new DatabaseSync(DB, { readOnly: true }).prepare("SELECT item FROM moves ORDER BY id").all().map((m) => m.item),
  };
};
