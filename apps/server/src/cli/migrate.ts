import { createDb, runMigrations } from "../db/client.ts";
import { loadEnv } from "../env.ts";

const env = loadEnv();
const { db, pool } = createDb(env.DATABASE_URL);
await runMigrations(db, env.MIGRATIONS_DIR);
await pool.end();
console.log("Database is up to date.");
