import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const config = join(homedir(), ".config");
const directory =
  process.env.CONNECTOR_HOME || join(config, "claude-connector");
const digest = (key) => createHash("sha256").update(key).digest("hex");
const stats =
  "name, credit_limit, used, input_tokens, output_tokens, estimated_usd";

export function openLedger(location = directory) {
  if (location !== ":memory:")
    mkdirSync(location, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(
    location === ":memory:" ? location : join(location, "usage.sqlite"),
  );
  db.exec(`
    PRAGMA busy_timeout = 3000;
    CREATE TABLE IF NOT EXISTS apps (
      name TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, credit_limit INTEGER,
      used INTEGER NOT NULL DEFAULT 0, input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0, estimated_usd REAL NOT NULL DEFAULT 0
    ) STRICT;
  `);
  return {
    close: () => db.close(),
    list: () =>
      db.prepare("SELECT " + stats + " FROM apps ORDER BY name").all(),
    create(name, limit = null) {
      const key = "ccx_" + randomBytes(32).toString("base64url");
      const result = db
        .prepare(
          "INSERT OR IGNORE INTO apps (name, digest, credit_limit) VALUES (?, ?, ?)",
        )
        .run(name, digest(key), limit);
      if (!result.changes) throw Error("An app with this name already exists.");
      return key;
    },
    limit: (name, limit) =>
      db
        .prepare("UPDATE apps SET credit_limit = ? WHERE name = ?")
        .run(limit, name).changes,
    revoke: (name) =>
      db.prepare("DELETE FROM apps WHERE name = ?").run(name).changes,
    lookup: (key) =>
      db
        .prepare("SELECT " + stats + " FROM apps WHERE digest = ?")
        .get(digest(key)),
    // Reserve before spawning, so concurrent calls cannot spend the same credit.
    reserve: (key) =>
      db
        .prepare(
          `UPDATE apps SET used = used + 1
      WHERE digest = ? AND (credit_limit IS NULL OR used < credit_limit)`,
        )
        .run(digest(key)).changes,
    refund: (key) =>
      db
        .prepare("UPDATE apps SET used = used - 1 WHERE digest = ?")
        .run(digest(key)),
    record: (key, usage) =>
      db
        .prepare(
          `UPDATE apps SET input_tokens = input_tokens + ?,
      output_tokens = output_tokens + ?, estimated_usd = estimated_usd + ? WHERE digest = ?`,
        )
        .run(usage.input, usage.output, usage.cost, digest(key)),
  };
}

function manage(ledger, [command, name, amount]) {
  if (command === "list") return console.table(ledger.list());
  if (command === "setup") name = "sysengine";
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name || ""))
    throw Error("Specify an app name using letters, digits, - or _.");
  const limit =
    amount === "unlimited" || amount === undefined ? null : Number(amount);
  if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0))
    throw Error("Use a non-negative credit limit or unlimited.");
  if (command === "setup") {
    const folder = join(config, "sysengine");
    const path = join(folder, "claude-cli.env");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const key = ledger.create(name);
    try {
      writeFileSync(
        path,
        `CLAUDE_CLI_URL=http://host.docker.internal:${process.env.CONNECTOR_PORT || 8787}\nCLAUDE_CLI_KEY=${key}\n`,
        { flag: "wx", mode: 0o600 },
      );
    } catch (error) {
      ledger.revoke(name);
      throw error;
    }
    return console.log("Created Sysengine credentials at", path);
  }
  if (command === "create") return console.log(ledger.create(name, limit));
  if (command === "limit" && amount !== undefined) {
    if (!ledger.limit(name, limit)) throw Error("Unknown app.");
    return;
  }
  if (command === "revoke") {
    if (!ledger.revoke(name)) throw Error("Unknown app.");
    return;
  }
  throw Error(
    "Use create <app> [limit], list, limit <app> <limit> or revoke <app>.",
  );
}

if (import.meta.main) {
  const ledger = openLedger();
  try {
    manage(ledger, process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    ledger.close();
  }
}
