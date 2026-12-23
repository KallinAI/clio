import { type PhotoGroupChange, type PhotoGroupDTO, type PhotoQueueDTO, tagName, type ThingSummary } from "@clio/schema";
import { and, asc, eq, inArray, or, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import { entries, photoGroups, things } from "../db/schema.ts";
import { logSince } from "../days.ts";
import { placeKey } from "../shown.ts";
import { townName } from "./cities.ts";
import { changeImmich, type Connect, knownFaces, openImmich } from "./connections.ts";
import { groupsIn } from "./groups.ts";
import { MOST_PHOTOS } from "./history.ts";
import type { ImmichAlbum, ImmichPhoto } from "./immich.ts";
import { goingBy, isYou } from "./faces.ts";
import { placesAt, RECONNECT } from "./photos.ts";

/**
 * Old photos to write a few words about, one group after the other. groups.ts
 * says what a group is. This keeps them, says which comes next, and lets you
 * leave some out. What you write is a note, and shown.ts gives its entry what
 * the photos show.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

/** How many are sent at once, so that the pictures of the next one are there when you get to it. */
const NEXT = 3;
/** What you left for later comes after everything else for so long. Then it is back in its place. */
const LATER = "12 hours";
const MOST_LOGGED = 5;
/** So many rows go into the database at a time. */
const AT_ONCE = 200;

/**
 * Puts your photos into groups, in place of the ones that were still waiting. One
 * that is much the same as before keeps its id, so that a page that shows it can
 * go on. What was written about or skipped does not come up again. `userId` is
 * whose photos were read, and `albums` are null when they could not be seen.
 */
export async function queuePhotos(
  db: Db,
  connect: Connect,
  ownerId: string,
  { userId, photos, albums }: { userId: string; photos: readonly ImmichPhoto[]; albums: readonly ImmichAlbum[] | null },
): Promise<void> {
  const since = await logSince(db, ownerId);
  await db.transaction(async (tx) => {
    const account = await openImmich(tx, connect, ownerId);
    // Reading takes a while, and by now it may be another account, or none.
    if (account?.userId !== userId) return;
    await changeImmich(tx, ownerId, (data) => ({ ...data, grouped: { at: new Date().toISOString(), albums: albums !== null } }));
    const nobody = await nobodyIn(tx, ownerId, photos, account);
    // From then on the photos are on the page of their day.
    const found = groupsIn(photos, albums ?? [], nobody).filter(({ date }) => since === null || date < since);

    const before = await tx.select({ id: photoGroups.id, state: photoGroups.state, photoIds: photoGroups.photoIds }).from(photoGroups).where(eq(photoGroups.ownerId, ownerId)).orderBy(asc(photoGroups.id)).for("update");
    const finished = new Set(before.flatMap(({ state, photoIds }) => (state === "waiting" ? [] : photoIds)));
    const waiting = new Map(before.filter(({ state }) => state === "waiting").map((row) => [row.id, row]));
    const rowOf = new Map([...waiting.values()].flatMap(({ id, photoIds }) => photoIds.map((photoId) => [photoId, id] as const)));

    const rows: (typeof photoGroups.$inferInsert)[] = [];
    for (const { date, from, to, album, set, town, spot, people, photos: shown, lead, photoIds, videos } of found) {
      if (photoIds.filter((id) => finished.has(id)).length * 2 >= photoIds.length) continue;
      const shared = new Map<string, number>();
      for (const id of photoIds.flatMap((photoId) => rowOf.get(photoId) ?? [])) shared.set(id, (shared.get(id) ?? 0) + 1);
      const [same] = [...shared].filter(([id, count]) => waiting.has(id) && count * 2 >= photoIds.length).sort(([, a], [, b]) => b - a);
      if (same) waiting.delete(same[0]);
      rows.push({
        id: same?.[0] ?? crypto.randomUUID(),
        ownerId,
        position: rows.length,
        day: date,
        startsLocal: from,
        endsLocal: to,
        set,
        album: album?.name ?? null,
        town: town && { key: town.key, name: town.name, region: town.region, country: town.country, center: town.center },
        spot,
        people: people.map(({ id, name }) => ({ id, name })),
        photos: shown,
        lead,
        photoIds,
        videos,
      });
    }

    if (waiting.size > 0) await tx.delete(photoGroups).where(inArray(photoGroups.id, [...waiting.keys()]));
    const fresh = (column: string) => sql.raw(`excluded.${column}`);
    for (let at = 0; at < rows.length; at += AT_ONCE) {
      await tx
        .insert(photoGroups)
        .values(rows.slice(at, at + AT_ONCE))
        .onConflictDoUpdate({
          target: photoGroups.id,
          set: {
            position: fresh("position"),
            day: fresh("day"),
            startsLocal: fresh("starts_local"),
            endsLocal: fresh("ends_local"),
            set: fresh("set"),
            album: fresh("album"),
            town: fresh("town"),
            spot: fresh("spot"),
            people: fresh("people"),
            photos: fresh("photos"),
            lead: fresh("lead"),
            photoIds: fresh("photo_ids"),
            videos: fresh("videos"),
          },
        });
    }
  });
}

/** Whoever says nothing about a day: yourself, and the ones you left out. Someone you said is in your log is not among them. */
async function nobodyIn(db: DbOrTx, ownerId: string, photos: readonly ImmichPhoto[], account: { name: string | null; leaveOut: string[] }): Promise<Set<string>> {
  const names = new Map(photos.flatMap(({ people }) => people.map(({ id, name }) => [id, name] as const)));
  const known = await knownFaces(db, ownerId);
  const left = new Set(account.leaveOut);
  return new Set([...names].flatMap(([id, name]) => (!known.has(id) && (left.has(id) || isYou(name, account.name)) ? [id] : [])));
}

/** The next few groups, with whom and where the photos were taken as your log knows them now. */
export async function photoQueue(db: Db, connect: Connect, ownerId: string): Promise<PhotoQueueDTO> {
  const none = (state: PhotoQueueDTO["state"], more: Partial<PhotoQueueDTO> = {}): PhotoQueueDTO => ({ state, problem: null, read: 0, groups: [], left: 0, albums: true, ...more });
  if (!connect.immich) return none("off");
  const account = await openImmich(db, connect, ownerId);
  if (!account) return none("unconnected");
  if (!account.key) return none("problem", { problem: RECONNECT });

  // What an entry with words has photos of was written about already. It has no more of them than a group shows, so half of those will do.
  const waiting = await db.execute<Next>(sql`
    with told as (
        select distinct p.immich_id as id from entry_photos as p join entries as e on e.id = p.entry_id
        where e.owner_id = ${ownerId} and (e.title is not null or e.body is not null)
      ),
      hits as (
        select g.id, count(*) as count from photo_groups as g cross join lateral unnest(g.photo_ids) as photo(id) join told on told.id = photo.id
        where g.owner_id = ${ownerId} and g.state = 'waiting' group by g.id
      )
    select g.id, coalesce(g.later_at > now() - ${LATER}::interval, false) as later from photo_groups as g left join hits on hits.id = g.id
    where g.owner_id = ${ownerId} and g.state = 'waiting' and coalesce(hits.count, 0) * 2 < least(${MOST_PHOTOS}::int, cardinality(g.photo_ids))
    order by later, g.position`);
  const albums = account.grouped?.albums ?? true;
  if (waiting.rows.length === 0) {
    const library = connect.libraries.progress(ownerId);
    if (library?.state === "reading") return none("reading", { read: library.read, albums });
    if (library?.state === "problem") return none("problem", { problem: library.problem, read: library.read, albums });
    return none(account.grouped ? "ready" : "idle", { albums });
  }
  return none("ready", { groups: await groupsToWriteAbout(db, ownerId, waiting.rows.slice(0, NEXT), account), left: waiting.rows.length, albums });
}

interface Next extends Record<string, unknown> {
  id: string;
  later: boolean;
}

async function groupsToWriteAbout(db: Db, ownerId: string, next: Next[], account: { name: string | null; leaveOut: string[] }): Promise<PhotoGroupDTO[]> {
  const rows = await db.select().from(photoGroups).where(and(eq(photoGroups.ownerId, ownerId), inArray(photoGroups.id, next.map(({ id }) => id))));
  const sets = [...new Set(rows.map(({ set }) => set))];
  const parts = await db.execute<{ id: string; at: number; of: number }>(sql`
    select id, (row_number() over (partition by set order by starts_local, id))::int as at, (count(*) over (partition by set))::int as of
    from photo_groups where owner_id = ${ownerId} and set = any(${sql.param(sets)}::text[])`);
  const partOf = new Map(parts.rows.map(({ id, at, of }) => [id, { at, of }]));
  // Once you put the name of an album on what you wrote about it, that is likely what you want for the rest of it too.
  const albums = [...new Set(rows.flatMap(({ album }) => album ?? []))];
  const last = await db.execute<{ album: string; tags: string[] }>(sql`
    select distinct on (album) album, shown -> 'tags' as tags from photo_groups
    where owner_id = ${ownerId} and state = 'done' and album = any(${sql.param(albums)}::text[]) order by album, updated_at desc`);
  const tagsOf = new Map(last.rows.map(({ album, tags }) => [album, tags ?? []]));

  const mine = await db
    .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId, data: things.data })
    .from(things)
    .where(and(eq(things.ownerId, ownerId), inArray(things.kind, ["person", "place"])))
    .orderBy(asc(things.name), asc(things.id));
  const persons = mine.filter(({ kind }) => kind === "person");
  const faces = await knownFaces(db, ownerId, [...new Set(rows.flatMap(({ people }) => people.map(({ id }) => id)))]);
  const nobody = new Set(account.leaveOut);
  const said = await db
    .select({ id: entries.id, day: entries.day, title: entries.title, body: entries.body })
    .from(entries)
    .where(and(eq(entries.ownerId, ownerId), eq(entries.status, "confirmed"), eq(entries.datePrecision, "day"), inArray(entries.day, [...new Set(rows.map(({ day }) => day))]), sql`(${entries.title} is not null or ${entries.body} is not null)`))
    .orderBy(asc(entries.createdAt), asc(entries.id));

  return next.flatMap(({ id, later }): PhotoGroupDTO[] => {
    const row = rows.find((one) => one.id === id);
    if (!row) return [];
    const part = partOf.get(id);
    const tag = row.album && tagFor(row.album);
    const isRoutine = ({ id: placeId }: ThingSummary) => mine.find((place) => place.id === placeId)?.data.routine === true;
    const places = row.spot ? placesAt(row.spot, mine).filter((place) => !isRoutine(place)) : [];
    return [
      {
        id,
        date: row.day,
        from: row.startsLocal,
        to: row.endsLocal,
        album: row.album,
        part: part && part.of > 1 ? part : null,
        tag: tag ? { name: tag, on: (tagsOf.get(row.album ?? "") ?? []).includes(tag) } : null,
        where: [
          ...(row.town ? [{ key: row.town.key, name: townName(row.town), on: true }] : []),
          ...places.map((place) => ({ key: placeKey(place.id), name: place.name, on: places.length === 1 })),
        ],
        people: row.people.flatMap(({ id: immichId, name }) => {
          const person = faces.get(immichId) ?? null;
          if (!person && (nobody.has(immichId) || isYou(name, account.name))) return [];
          return [{ immichId, name, person, candidates: person ? [] : goingBy(name, persons) }];
        }),
        photos: row.photos,
        lead: row.lead,
        count: { photos: row.photoIds.length - row.videos, videos: row.videos },
        later,
        logged: said.filter(({ day }) => day === row.day).slice(0, MOST_LOGGED).map(({ id: entryId, title, body }) => ({ id: entryId, title: title ?? short(body ?? "") })),
      },
    ];
  });
}

/** The name of an album as a tag. A comma would make two of it. */
function tagFor(album: string): string | null {
  const name = album.replace(/^#+/, "").replaceAll(",", " ").replace(/\s+/g, " ").trim();
  return tagName.safeParse(name).success ? name : null;
}

const short = (words: string) => (words.length > 60 ? `${words.slice(0, 60).replace(/\s+\S*$/, "")}…` : words);

/** Leaves a group out, or for later, or takes that back. One that is gone or was written about meanwhile stays as it is. */
export async function changeGroup(db: Db, ownerId: string, groupId: string, { state, all }: Required<PhotoGroupChange>): Promise<void> {
  await db.transaction(async (tx) => {
    const [group] = await tx.select({ set: photoGroups.set, state: photoGroups.state }).from(photoGroups).where(and(eq(photoGroups.id, groupId), eq(photoGroups.ownerId, ownerId))).for("update");
    if (!group || group.state === "done") return;
    const which = and(eq(photoGroups.ownerId, ownerId), all ? eq(photoGroups.set, group.set) : eq(photoGroups.id, groupId));
    if (state === "waiting") {
      // All that went with it, and not what was left out before that.
      const together = sql`${photoGroups.updatedAt} = (select its.updated_at from photo_groups as its where its.id = ${groupId})`;
      await tx.update(photoGroups).set({ state, laterAt: null }).where(and(which, sql`${photoGroups.state} <> 'done'`, together));
      return;
    }
    // The one it was said about may be left out already. It goes along, so that taking this back brings all of it back.
    await tx.update(photoGroups).set(state === "later" ? { laterAt: sql`now()` } : { state }).where(and(which, or(eq(photoGroups.state, "waiting"), eq(photoGroups.id, groupId))));
  });
}
