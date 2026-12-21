import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "./db/client.ts";
import { user } from "./db/schema.ts";

/**
 * The only way an account comes into existence. Login itself never creates one.
 * Returns the existing account if the address is already registered.
 */
export async function createUser(db: Db, input: { email: string; name: string }): Promise<{ id: string; created: boolean }> {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error(`"${input.email}" is not an email address`);

  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1);
  if (existing) return { id: existing.id, created: false };

  const id = randomUUID();
  await db.insert(user).values({ id, email, name: input.name.trim() || email, emailVerified: true });
  return { id, created: true };
}

export async function findUserByEmail(db: Db, email: string): Promise<{ id: string } | undefined> {
  const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email.trim().toLowerCase())).limit(1);
  return row;
}
