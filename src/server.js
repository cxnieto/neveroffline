/**
 * Makes a write happen once, however many times it arrives. The key is saved in the same
 * transaction as the change itself, so a crash leaves both or neither.
 *
 * `db` is a node:sqlite DatabaseSync. `work` returns { status, body }.
 */
export const once = (db) => {
  db.exec("CREATE TABLE IF NOT EXISTS neveroffline_done (key TEXT PRIMARY KEY, status INTEGER, body TEXT, at TEXT DEFAULT CURRENT_TIMESTAMP)");
  const find = db.prepare("SELECT status, body FROM neveroffline_done WHERE key = ?");
  const keep = db.prepare("INSERT INTO neveroffline_done (key, status, body) VALUES (?, ?, ?)");
  return (key, work) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const seen = key && find.get(key);
      const answer = seen ? { status: seen.status, body: JSON.parse(seen.body) } : work();
      if (key && !seen) keep.run(key, answer.status, JSON.stringify(answer.body ?? null));
      db.exec("COMMIT");
      return answer;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
};
