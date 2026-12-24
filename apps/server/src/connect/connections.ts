import type { ConnectionsDTO, PhotoPersonChange, ThingSummary } from "@forget-me-not/schema";
import { and, asc, eq, inArray, ne, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import { asked, type ConnectionData, connectorAccounts, days, photoGroups, thingIds, things } from "../db/schema.ts";
import type { Env } from "../env.ts";
import { createVault, type Vault } from "../secrets.ts";
import { type Calendars, createCalendars } from "./calendars.ts";
import { createFeedReader } from "./feed.ts";
import { createImmich, type Immich } from "./immich.ts";
import { createLibraries, type Libraries } from "./library.ts";

/** Every function here is scoped to one owner. Nothing reads or writes across accounts. */

/** What the connections need to work: where Immich is, the calendars, and the lock for the keys. */
export interface Connect {
  /** Null when this server has no Immich address. */
  immich: Immich | null;
  /** Whole photo libraries, read to look through years of them. */
  libraries: Libraries;
  calendars: Calendars;
  vault: Vault;
}

export function createConnect(env: Env): Connect {
  return {
    immich: env.IMMICH_URL ? createImmich(env.IMMICH_URL) : null,
    libraries: createLibraries(),
    calendars: createCalendars(createFeedReader(env.CALENDAR_LOCAL_HOSTS)),
    vault: createVault(env.AUTH_SECRET),
  };
}

/** A refusal the caller should pass on to the app as-is. */
export class ConnectionProblem extends Error {
  readonly status: 400 | 404 | 409;
  constructor(status: ConnectionProblem["status"], message: string) {
    super(message);
    this.status = status;
  }
}

/** The name `thing_ids` keeps Immich's recognized people under. */
export const IMMICH_PERSON = "immich_person";

const contextOf = (ownerId: string) => `immich:${ownerId}`;
export const calendarContext = (ownerId: string) => `calendar:${ownerId}`;

async function accountOf(db: DbOrTx, ownerId: string) {
  const [row] = await db
    .select()
    .from(connectorAccounts)
    .where(and(eq(connectorAccounts.ownerId, ownerId), eq(connectorAccounts.connector, "immich")));
  return row ?? null;
}

/** The calendars you connected, in the order you did. */
export function calendarAccounts(db: DbOrTx, ownerId: string) {
  return db
    .select()
    .from(connectorAccounts)
    .where(and(eq(connectorAccounts.ownerId, ownerId), eq(connectorAccounts.connector, "calendar")))
    .orderBy(asc(connectorAccounts.createdAt), asc(connectorAccounts.id));
}

/**
 * There is something new to know about the photos or the calendar of some days,
 * or of all, so they are held against the entries of those again (assist/around.ts).
 */
export async function lookAgain(tx: DbOrTx, ownerId: string, which?: readonly string[]): Promise<void> {
  // Not something you did to the day, so an import of it can still be undone.
  await tx.update(days).set({ lookedAroundAt: null, lookTries: 0, lookNextAt: null, updatedAt: sql`${days.updatedAt}` }).where(and(eq(days.ownerId, ownerId), which ? inArray(days.day, [...which]) : undefined));
}

/** Your Immich account with its key opened, ready to ask Immich something. Null when it is not connected. */
export async function openImmich(
  db: DbOrTx,
  connect: Connect,
  ownerId: string,
): Promise<{ immich: Immich; key: string | null; userId: string; name: string | null; leaveOut: string[]; grouped: ConnectionData["grouped"] } | null> {
  if (!connect.immich) return null;
  const account = await accountOf(db, ownerId);
  if (!account) return null;
  return {
    immich: connect.immich,
    key: connect.vault.open(account.secret, contextOf(ownerId)),
    userId: account.data.userId ?? "",
    name: account.name,
    leaveOut: account.data.leaveOut ?? [],
    grouped: account.data.grouped,
  };
}

/** Who in your log each of these recognized people is, by their id in Immich. */
export async function knownFaces(db: DbOrTx, ownerId: string, immichIds?: string[]): Promise<Map<string, ThingSummary>> {
  if (immichIds?.length === 0) return new Map();
  const rows = await db
    .select({ immichId: thingIds.externalId, id: things.id, kind: things.kind, name: things.name })
    .from(thingIds)
    .innerJoin(things, eq(things.id, thingIds.thingId))
    .where(
      and(
        eq(things.ownerId, ownerId),
        eq(thingIds.source, IMMICH_PERSON),
        immichIds ? inArray(thingIds.externalId, immichIds) : undefined,
      ),
    )
    .orderBy(asc(things.name), asc(thingIds.externalId));
  return new Map(rows.map(({ immichId, ...person }) => [immichId, person]));
}

export async function readConnections(db: Db, connect: Connect, ownerId: string): Promise<ConnectionsDTO> {
  const account = await accountOf(db, ownerId);
  const people = [...(await knownFaces(db, ownerId))].map(([immichId, person]) => ({ immichId, person: person as ThingSummary | null }));
  for (const immichId of account?.data.leaveOut ?? []) people.push({ immichId, person: null });
  return {
    immich: {
      available: connect.immich !== null,
      connected: account !== null,
      name: account?.name ?? null,
      people: account ? people : [],
    },
    calendars: (await calendarAccounts(db, ownerId)).map(({ id, name }) => ({ id, name })),
  };
}

/** Checks a key with Immich and keeps it, locked. Another key for the same account keeps who is who. */
export async function connectImmich(db: Db, connect: Connect, ownerId: string, key: string): Promise<void> {
  if (!connect.immich) throw new ConnectionProblem(409, "This server has not been told where Immich is.");
  const { userId, name } = await connect.immich.check(key);
  // It may be someone else's account, with other photos.
  connect.libraries.forget(ownerId);
  const secret = connect.vault.seal(key, contextOf(ownerId));
  await db.transaction(async (tx) => {
    const [before] = await tx
      .select({ id: connectorAccounts.id, data: connectorAccounts.data })
      .from(connectorAccounts)
      .where(and(eq(connectorAccounts.ownerId, ownerId), eq(connectorAccounts.connector, "immich")))
      .for("update");
    const isSame = before?.data.userId === userId;
    const data: ConnectionData = { ...(isSame ? before.data : {}), userId };
    // Someone else's photos are in other groups. What was written about the ones before stays.
    if (!isSame) await tx.delete(photoGroups).where(and(eq(photoGroups.ownerId, ownerId), ne(photoGroups.state, "done")));
    if (before) await tx.update(connectorAccounts).set({ secret, name, data }).where(eq(connectorAccounts.id, before.id));
    else await tx.insert(connectorAccounts).values({ ownerId, connector: "immich", secret, name, data });
    await lookAgain(tx, ownerId);
  });
}

/** Forgets the key. Entries keep the photos they point at, and who is who stays for the next time. */
export async function disconnectImmich(db: Db, connect: Connect, ownerId: string): Promise<void> {
  connect.libraries.forget(ownerId);
  await db
    .delete(connectorAccounts)
    .where(and(eq(connectorAccounts.ownerId, ownerId), eq(connectorAccounts.connector, "immich")));
}

/**
 * Remembers who someone Immich recognizes is, in place of whatever was
 * remembered before. The person has to be in the log already: a new one joins
 * it with the entry that first names them, like any new thing.
 */
export async function setFace(tx: DbOrTx, ownerId: string, immichId: string, personId: string): Promise<void> {
  const [person] = await tx
    .select({ id: things.id })
    .from(things)
    .where(and(eq(things.id, personId), eq(things.ownerId, ownerId), eq(things.kind, "person")));
  if (!person) throw new ConnectionProblem(400, "That is not one of the people in your log.");
  await forgetFace(tx, ownerId, immichId);
  await tx.insert(thingIds).values({ thingId: person.id, source: IMMICH_PERSON, externalId: immichId }).onConflictDoNothing();
}

/** Whatever is said about them now, a question about it is settled, and they are in photos of any day. */
async function forgetFace(tx: DbOrTx, ownerId: string, immichId: string): Promise<void> {
  await tx.delete(thingIds).where(
    and(
      eq(thingIds.source, IMMICH_PERSON),
      eq(thingIds.externalId, immichId),
      inArray(thingIds.thingId, tx.select({ id: things.id }).from(things).where(eq(things.ownerId, ownerId))),
    ),
  );
  await changeLeftOut(tx, ownerId, (ids) => ids.filter((id) => id !== immichId));
  await tx.delete(asked).where(and(eq(asked.ownerId, ownerId), eq(asked.kind, "face"), eq(asked.state, "open"), sql`${asked.about} -> 'face' ->> 'immichId' = ${immichId}`));
  await lookAgain(tx, ownerId);
}

const changeLeftOut = (tx: DbOrTx, ownerId: string, change: (ids: string[]) => string[]): Promise<boolean> =>
  changeImmich(tx, ownerId, (data) => ({ ...data, leaveOut: change(data.leaveOut ?? []) }));

/** Changes what is kept with your Immich key. False when there is none. */
export async function changeImmich(tx: DbOrTx, ownerId: string, change: (data: ConnectionData) => ConnectionData): Promise<boolean> {
  const [account] = await tx
    .select({ id: connectorAccounts.id, data: connectorAccounts.data })
    .from(connectorAccounts)
    .where(and(eq(connectorAccounts.ownerId, ownerId), eq(connectorAccounts.connector, "immich")))
    .for("update");
  if (!account) return false;
  await tx.update(connectorAccounts).set({ data: change(account.data) }).where(eq(connectorAccounts.id, account.id));
  return true;
}

/** Your answer to "who is this?": someone in your log, nobody to suggest, or (null) ask me again. */
export async function answerFace(db: Db, ownerId: string, immichId: string, answer: PhotoPersonChange | null): Promise<void> {
  await db.transaction(async (tx) => {
    if (answer && "personId" in answer) return setFace(tx, ownerId, immichId, answer.personId);
    if (!answer) return forgetFace(tx, ownerId, immichId);
    if (!(await leaveOutFace(tx, ownerId, immichId))) throw new ConnectionProblem(409, "Immich is not connected.");
  });
}

/** Somebody Immich recognizes who is nobody to name, such as a stranger in the background. False when Immich is not connected. */
export async function leaveOutFace(tx: DbOrTx, ownerId: string, immichId: string): Promise<boolean> {
  await forgetFace(tx, ownerId, immichId);
  return changeLeftOut(tx, ownerId, (ids) => [...ids, immichId].slice(-500));
}
