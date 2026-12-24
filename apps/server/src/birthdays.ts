import type { DayNoteDTO } from "@forget-me-not/schema";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { DbOrTx } from "./db/client.ts";
import { asked, type AskedAbout, type AskedBirthday, things } from "./db/schema.ts";

/**
 * Birthdays that notes put on somebody's page, and the way back. A row of
 * `asked` remembers each of them, without an answer where nobody had to be
 * asked. What a note says is read in assist/birthdaysSaid.ts, and what becomes
 * of it is in assist/seeToBirthdays.ts.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

/** Once somebody's birthday is on their page, there is nothing left to ask about it. */
export const settleBirthday = (tx: DbOrTx, ownerId: string, personId: string) =>
  tx.delete(asked).where(and(eq(asked.ownerId, ownerId), eq(asked.kind, "birthday"), eq(asked.state, "open"), sql`${asked.about} -> 'birthday' ->> 'personId' = ${personId}`));

/** Puts a birthday on somebody's page. Answers with the way back, or with nothing when they are not in the log any more. */
export async function putBirthday(tx: DbOrTx, ownerId: string, personId: string, born: string): Promise<AskedBirthday["put"]> {
  const [page] = await tx
    .select({ data: things.data, isFresh: sql<boolean>`${things.updatedAt} = ${things.createdAt}` })
    .from(things)
    .where(and(eq(things.id, personId), eq(things.ownerId, ownerId), eq(things.kind, "person")))
    .for("update");
  if (!page) return undefined;
  const [now] = await tx
    .update(things)
    .set({ data: { ...page.data, birthday: born }, updatedAt: sql`now()` })
    .where(eq(things.id, personId))
    .returning({ at: sql<string>`${things.updatedAt}::text` });
  await settleBirthday(tx, ownerId, personId);
  return { before: typeof page.data.birthday === "string" ? page.data.birthday : null, at: page.isFresh ? (now?.at ?? null) : null };
}

/** Takes birthdays off again wherever the page still says just that. A page that nobody else touched is then as if nothing had been. */
export async function takeBack(tx: DbOrTx, rows: readonly { ownerId: string; about: AskedAbout }[]): Promise<void> {
  for (const { ownerId, about } of rows) {
    const { personId, born, put } = about.birthday ?? {};
    if (!personId || !born || !put) continue;
    const its = and(eq(things.id, personId), eq(things.ownerId, ownerId));
    const [page] = await tx.select({ data: things.data }).from(things).where(its).for("update");
    if (!page || page.data.birthday !== born) continue;
    const { birthday: _taken, ...data } = page.data;
    await tx
      .update(things)
      .set({
        data: put.before ? { ...data, birthday: put.before } : data,
        updatedAt: sql`case when ${things.updatedAt} = ${put.at}::timestamptz then ${things.createdAt} else now() end`,
      })
      .where(its);
  }
}

/** What the assistant put on a page by itself because of some notes goes again, before they are read anew or left alone. What you answered stays. */
export async function takeBackOfNotes(tx: DbOrTx, noteIds: readonly string[]): Promise<void> {
  const rows = await tx
    .delete(asked)
    .where(and(inArray(asked.noteId, [...noteIds]), eq(asked.kind, "birthday"), eq(asked.state, "answered"), isNull(asked.answer)))
    .returning({ ownerId: asked.ownerId, about: asked.about });
  await takeBack(tx, rows);
}

/** The birthdays that notes put on somebody's page, as far as they still stand there. */
export async function birthdaysOfNotes(db: DbOrTx, ownerId: string, noteIds: readonly string[]): Promise<(DayNoteDTO["birthdays"][number] & { noteId: string })[]> {
  if (noteIds.length === 0) return [];
  return db
    .select({ noteId: asked.noteId, id: asked.id, person: { id: things.id, name: things.name }, birthday: sql<string>`${things.data} ->> 'birthday'` })
    .from(asked)
    .innerJoin(things, and(eq(things.ownerId, asked.ownerId), sql`${things.id}::text = ${asked.about} -> 'birthday' ->> 'personId'`, sql`${things.data} ->> 'birthday' = ${asked.about} -> 'birthday' ->> 'born'`))
    .where(and(eq(asked.ownerId, ownerId), inArray(asked.noteId, [...noteIds]), eq(asked.kind, "birthday"), eq(asked.state, "answered"), sql`${asked.about} -> 'birthday' ? 'put'`))
    .orderBy(asc(asked.createdAt), asc(asked.position), asc(asked.id));
}
