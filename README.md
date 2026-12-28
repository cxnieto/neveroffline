# Never Offline

Makes an existing website work without a connection, and proves that nothing people write is lost.

![A stock list with two changes waiting for a connection](docs/offline.png)

People keep reading the pages they have opened and keep saving. What they write waits on their device and is sent, in order, when the connection returns.

**[Break it in your browser](https://christian-nieto.vercel.app/neveroffline/index.html)**: cut the connection, or cut it just after a write arrives, and see what the server ends up with. The page runs the worker of this repository unchanged, against a server simulated in the browser ([`demo/`](demo)).

## Add it to a site

```powershell
git clone https://github.com/cxnieto/neveroffline
node neveroffline/src/cli.js add C:\code\my-site\public
```

That copies two files to the folder your site is served from. Then add one line to every page:

```html
<script src="/neveroffline-client.js" defer></script>
```

It works with `fetch` and with plain HTML forms, whatever the server is written in.

**The server part.** When a connection breaks, nobody can tell whether the write arrived. The browser sends it again, so without help some writes are saved twice. Every write carries an `Idempotency-Key` header. The server has to remember the keys it has seen, in the same transaction as the change:

```js
import { once } from "neveroffline/server";
const apply = once(db); // node:sqlite

const { status, body } = apply(request.headers["idempotency-key"], () => {
  db.prepare("INSERT INTO moves (item, quantity) VALUES (?, ?)").run(item, quantity);
  return { status: 201, body: { ok: true } };
});
```

[`src/server.js`](src/server.js) is 25 lines, and the same idea works with any database that has transactions.

**In the page.** `window.neveroffline` has `waiting`, `refused`, `retry()`, `dismiss(id)` and `forget()`. A `neveroffline` event fires when they change. Call `forget()` when somebody logs out: it deletes the pages kept for reading.

## The proof

`neveroffline test` uses a site in a real Chrome and breaks things at random moments: the connection drops before a write arrives, after it arrives but before the answer, or half way through the answer. It also closes the tab, closes the browser, stops the service worker and kills the server. At the end it compares what was typed with what the server has.

| | Writes | Arrived once | Arrived twice or more | Not saved, and the person was told | Lost silently |
| --- | --- | --- | --- | --- | --- |
| Example site, before | 500 | 229 | 0 | 271 | 0 |
| Example site, browser part only | 500 | 400 | 100 | 0 | 0 |
| **Example site, both parts** | 500 | **500** | 0 | 0 | 0 |
| Existing PHP site, before | 200 | 80 | 14 | 106 | 0 |
| Existing PHP site, browser part only | 200 | 159 | 38 | 3 | 0 |

In the row in bold, 225 requests were cut while they were being sent or answered, and 1,827 found no connection. All 500 writes also arrived in the order they were made.

- In the "before" rows the simulated person does not try again. A real one would, which saves more writes and creates more duplicates.
- The PHP site is [my Mini Twitter](https://github.com/cxnieto/mini-twitter-php), with one line added to its header and SQLite in place of MySQL. In three cases its page did not open in time.
- The breaks fall at different moments in every run. Repeated on 27 December 2026, the first row saved between 203 and 229 of 500 and the row in bold saved 499, 500 and 500.
- That missing write was never made: the connection was cut half way through the page, which opened without its form although a kept copy existed. Now the kept copy is shown, and 47 more sessions of 100 writes arrived complete.
- The breaks are far more frequent than in real life, on purpose.

Repeat it with `node evals/run.js`, or try your own site by writing a scenario like [`example/scenario.js`](example/scenario.js):

```powershell
npm install
npx playwright install chromium
node src/cli.js test example/scenario.js --writes 100 --seed 7
```

## Known limits

- The first visit needs a connection, and a write made in the first second of that visit is not protected yet.
- Two people who change the same thing offline are not reconciled. The last write to arrive wins, as on the site before.
- If a site answers a failed write with a redirect, for example to its login page, that looks like success. Return a 4xx status instead.
- If the login has expired, writes wait until the person logs in again, but only if the server answers 401 or 403.
- Uploads are kept whole in the browser's storage, and the browser can clear that storage if the disk is full.
- Tested in Chrome on Linux. Not tested in Safari or Firefox.

## Tests

```powershell
npm test
```

## License

MIT
