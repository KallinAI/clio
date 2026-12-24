import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { createDb, runMigrations } from "../db/client.ts";
import { loadEnv } from "../env.ts";
import { collectLog } from "../export/log.ts";
import { zipOf } from "../export/zip.ts";
import { findUserByEmail } from "../users.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { email: { type: "string" } } });
const today = new Date().toISOString().slice(0, 10);
const file = positionals[0] ?? `forget-me-not-${today}.zip`;
if (!values.email) {
  console.error("Usage: log:export --email <owner> [file.zip]    With - for the file, it goes to standard output.");
  process.exit(2);
}

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
await runMigrations(db, env.MIGRATIONS_DIR);

const owner = await findUserByEmail(db, values.email);
if (!owner) {
  console.error(`No account for ${values.email}.`);
  await pool.end();
  process.exit(1);
}

const log = await collectLog(db, owner.id, env.UPLOADS_DIR);
await pool.end();
const { stream, size } = await zipOf(log, today);
// Whoever runs this may be on a machine others use too.
if (file === "-") await pipeline(stream, process.stdout, { end: false });
else await pipeline(stream, createWriteStream(file, { mode: 0o600 }));
console.error(`${file}: ${log.records.length - 1} records and ${log.files.length} files, ${size} bytes${log.missing > 0 ? `; ${log.missing} files never arrived` : ""}`);
