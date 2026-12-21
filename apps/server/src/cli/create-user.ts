import { createDb, runMigrations } from "../db/client.ts";
import { loadEnv } from "../env.ts";
import { createUser } from "../users.ts";

const [email, ...nameParts] = process.argv.slice(2);
if (!email) {
  console.error("Usage: user:create <email> [name]");
  process.exit(2);
}

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
await runMigrations(db, env.MIGRATIONS_DIR);
const result = await createUser(db, { email, name: nameParts.join(" ") });
await pool.end();
console.log(result.created ? `Created account for ${email}.` : `An account for ${email} already exists.`);
