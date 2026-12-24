import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { createDb, runMigrations } from "../db/client.ts";
import { loadEnv } from "../env.ts";
import { importText } from "../import/load.ts";
import { findUserByEmail } from "../users.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    email: { type: "string" },
    "dry-run": { type: "boolean", default: false },
    "allow-name-matches": { type: "boolean", default: false },
  },
});
const file = positionals[0];
if (!file || !values.email) {
  console.error("Usage: fixture:load <file.jsonl> --email <owner> [--dry-run] [--allow-name-matches]");
  process.exit(2);
}

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
await runMigrations(db, env.MIGRATIONS_DIR);

const owner = await findUserByEmail(db, values.email);
if (!owner) {
  console.error(`No account for ${values.email}. Create it first with user:create.`);
  await pool.end();
  process.exit(1);
}

const summary = await importText(db, owner.id, readFileSync(file, "utf8"), {
  dryRun: values["dry-run"],
  allowNameMatches: values["allow-name-matches"],
  filename: basename(file),
});
await pool.end();

for (const e of summary.errors) console.error(`line ${e.line}: ${e.message}`);
for (const c of summary.candidates) {
  console.error(`line ${c.line}: "${c.name}" has the same name as ${c.existing.map((x) => `${x.name} (${x.id})`).join(", ")}`);
}
for (const { line, title, body, existing, decided, likely } of summary.doubles) {
  console.error(`line ${line}: "${title ?? body}" is about the same as "${existing[0]?.title ?? existing[0]?.body}", and ${(decided ?? likely) === "same" ? "stays out" : "comes in as well"}`);
}
const verb = summary.dryRun ? "would insert" : "inserted";
console.log(
  `${summary.ok ? "OK" : "NOT IMPORTED"}: ${verb} ${summary.inserted.things} things and ${summary.inserted.entries} entries; ` +
    `skipped ${summary.skipped.things} things and ${summary.skipped.entries} entries already imported; ` +
    `matched ${summary.matched.things} things by outside id.`,
);
process.exit(summary.ok ? 0 : 1);
