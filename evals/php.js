/** An existing PHP site that knows nothing about any of this. The only change is the script tag in its header. */
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

export default ({ port = 4320, plain = false } = {}) => {
  const folder = mkdtempSync(join(tmpdir(), "bluex-")), site = join(folder, "site"), file = join(folder, "site.db");
  cpSync(here("php-site"), site, { recursive: true });
  new DatabaseSync(file).exec(readFileSync(here("php-site.sql"), "utf8"));
  if (!plain) {
    execFileSync(process.execPath, [here("../src/cli.js"), "add", site]);
    const header = join(site, "config/header.php");
    writeFileSync(header, readFileSync(header, "utf8").replace("</head>", '    <script src="/neveroffline-client.js" defer></script>\n</head>'));
  }
  return {
    path: "create_tuit.php",
    start: () => ({ command: ["php", "-d", "session.cookie_lifetime=86400", "-S", `127.0.0.1:${port}`, "-t", site], env: { LEGACY_DSN: `sqlite:${file}` }, port }),
    name: (n) => `tuit ${n}`,
    async prepare(page, url) {
      this.url = url;
      await page.goto(`${url}index.php`);
      await page.fill("[name=username]", "ana");
      await page.fill("[name=password]", "clave1");
      await page.click("form [type=submit]");
      for (const path of ["feed.php", "create_tuit.php"]) await page.goto(url + path);
    },
    async act(page, n) {
      if (!page.url().endsWith("create_tuit.php")) await page.goto(`${this.url}create_tuit.php`, { timeout: 9000 });
      await page.fill("#content", `tuit ${n}`, { timeout: 3000 });
      await Promise.all([page.waitForNavigation({ timeout: 9000 }), page.click("#tuit-form [type=submit]", { timeout: 3000 })]);
      return (await page.title()) === "BlueX";
    },
    arrived: async () => new DatabaseSync(file, { readOnly: true }).prepare("SELECT content FROM posts WHERE id > 2 ORDER BY id").all().map((p) => p.content),
  };
};
