import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import * as schema from "./schema.ts";

export type Db = ReturnType<typeof createDb>["db"];
/** The same query interface, inside or outside a transaction. */
export type DbOrTx = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

export function createDb(databaseUrl: string) {
  const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
  const db = drizzle({ client: pool, schema });
  return { pool, db };
}

/** Finds the migrations folder both when running from source and from the built bundle. */
export function defaultMigrationsDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [resolve(here, "../../drizzle"), resolve(here, "../drizzle"), resolve(here, "drizzle")];
  const found = candidates.find((dir) => existsSync(resolve(dir, "meta/_journal.json")));
  if (!found) throw new Error(`No migrations folder found. Looked in: ${candidates.join(", ")}`);
  return found;
}

export async function runMigrations(db: Db, migrationsFolder = defaultMigrationsDir()): Promise<void> {
  await migrate(db, { migrationsFolder });
}
