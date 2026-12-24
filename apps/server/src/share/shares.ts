import { randomBytes } from "node:crypto";
import { mkdir, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pageOf, type ShareDTO, type SharedPage, type ShareLookDTO, type ShareOf, type SharePageDTO, type SharePhoto, type ShareSave, type SharesDTO, versionOf } from "@forget-me-not/schema";
import { and, desc, eq, isNotNull, lte } from "drizzle-orm";
import type { Connect } from "../connect/connections.ts";
import { ImmichProblem } from "../connect/immich.ts";
import type { Db } from "../db/client.ts";
import { shares } from "../db/schema.ts";
import type { Env } from "../env.ts";
import { SaveProblem } from "../things.ts";
import { lookAt } from "./entries.ts";
import { type PagePicture, writePage } from "./page.ts";
import { copyPhoto, forLink, openPhoto } from "./pictures.ts";

/**
 * Pages that are up. Each is a folder in `pages` with a name nobody can guess,
 * and a server that knows nothing but that folder hands it out. So the files
 * decide: a page is up while its folder is there, and taking it down is deleting
 * that. A folder is only ever put there because someone shared it just now.
 * Nothing else brings one back, neither a restart nor a backup, and what is
 * there without a row that says so is deleted.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

type Row = typeof shares.$inferSelect;

export interface Shares {
  list(ownerId: string): Promise<SharesDTO>;
  look(ownerId: string, of: ShareOf): Promise<ShareLookDTO>;
  /** A page again, to change it. */
  open(ownerId: string, id: string): Promise<SharePageDTO | null>;
  /**
   * Makes a page, or makes it anew in the same place, exactly as you saw it: when your
   * log changed since, it is refused. That takes a moment and goes on in the background.
   */
  share(ownerId: string, id: string, save: ShareSave): Promise<ShareDTO>;
  /** Takes it down. What you chose is kept, to share it again. */
  stop(ownerId: string, id: string): Promise<ShareDTO | null>;
  /** Takes it down and forgets it. */
  forget(ownerId: string, id: string): Promise<void>;
  /**
   * Tidies up after the last run of the server: pages that were being made then are not
   * any more, and none is up that a restored database or an old folder brought back.
   * From then on it takes down what is over.
   */
  start(): Promise<void>;
  /** Takes down what is over, and whatever is there that should not be. */
  sweep(): Promise<void>;
  /** Until every page that is being made is up. */
  idle(): Promise<void>;
  close(): Promise<void>;
}

/** 130 bits, in letters that cannot be mistaken for each other and that no message app takes for formatting. */
const LETTERS = "abcdefghijkmnpqrstuvwxyz23456789";
const TOKEN = new RegExp(`^[${LETTERS}]{26}$`);
const newToken = () => [...randomBytes(26)].map((byte) => LETTERS[byte % LETTERS.length]).join("");

/** So many photos are drawn at once. */
const AT_ONCE = 3;
const DAY_MS = 86_400_000;
/** How often to look for pages whose time is over. */
const SWEEP_EVERY_MS = 60_000;

const NOT_SET_UP = "Sharing is not set up on this server.";
const NOTHING_ON_IT = "There is nothing on this page yet. Leave in some photos, or say something about one of the entries.";
const CHANGED = "Something in your log changed since you looked at this page, so it was not shared. Look at it again first.";
const OLD_APP = "Only what you have seen is shared, and this app does not say yet which page that was. Update the app, or load it again in the browser.";
const INTERRUPTED = "The server was restarted while this page was being made. Share it again.";
const NO_PHOTOS = "None of the photos could be read, so the page was not made.";
const BROKEN = "The page could not be made. Try again in a moment.";
const FROM_IMMICH = {
  away: "Immich did not answer, so the photos could not be fetched. Try again in a moment.",
  refused: "Immich no longer accepts the key, so the photos could not be fetched. Connect it again with a new one.",
  unexpected: "Immich answered in a way the app does not understand, so the photos could not be fetched.",
} as const;

/** It was taken down, or shared again, while it was being made. */
class Dropped extends Error {}

export function createShares({
  db,
  connect,
  env,
  log = console.log,
}: {
  db: Db;
  connect: Connect;
  env: Pick<Env, "SHARE_URL" | "SHARES_DIR" | "UPLOADS_DIR">;
  log?: (line: string) => void;
}): Shares {
  const address = env.SHARE_URL?.replace(/\/*$/, "/") ?? null;
  const pages = resolve(env.SHARES_DIR, "pages");
  /** Nobody can reach this one. A page is made here and then moved, and taken down by moving it back. */
  const work = resolve(env.SHARES_DIR, "work");

  /** The pages that are being made, by their id: what is to be on each, which is what you saw, and how far it is. */
  const making = new Map<string, { since: Date; page: SharedPage; done: number; of: number }>();
  let queue: Promise<unknown> = Promise.resolve();
  let last: Promise<unknown> = Promise.resolve();
  let closed = false;
  let timer: NodeJS.Timeout | null = null;

  /** Folders are moved by one at a time. */
  function alone<T>(move: () => Promise<T>): Promise<T> {
    const its = last.then(move);
    last = its.catch(() => undefined);
    return its;
  }

  const mine = (ownerId: string, id: string) => and(eq(shares.id, id), eq(shares.ownerId, ownerId));
  const lookFor = (ownerId: string, { of, choices }: Pick<Row, "of" | "choices">) => lookAt(db, ownerId, of, choices.entries.map(({ id }) => id));
  const find = async (ownerId: string, id: string): Promise<Row | null> => (await db.select().from(shares).where(mine(ownerId, id)))[0] ?? null;

  function toDTO(row: Row): ShareDTO {
    const now = making.get(row.id);
    return {
      id: row.id,
      of: row.of,
      title: row.choices.title,
      url: row.token && address ? `${address}${row.token}/` : null,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      endsAt: row.endsAt?.toISOString() ?? null,
      entries: row.entries,
      photos: row.photos,
      leftOut: row.leftOut,
      making: row.makingSince ? { done: now?.done ?? 0, of: now?.of ?? 0 } : null,
      problem: row.problem,
      ended: row.ended,
    };
  }

  /** From here on nobody can open it, whatever becomes of the deleting. */
  async function takeAway(token: string): Promise<void> {
    if (!TOKEN.test(token)) return;
    await mkdir(work, { recursive: true });
    const gone = join(work, `gone-${newToken()}`);
    const moved = await rename(join(pages, token), gone).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return false;
        throw error;
      },
    );
    if (moved) await rm(gone, { recursive: true, force: true });
  }

  /** The files first. When that fails it is still up, and has to say so. */
  async function takeDown(row: Row, ended: "stopped" | "over"): Promise<void> {
    if (row.token) await takeAway(row.token);
    // One whose time is over may be shared again at this very moment. One that you take down is not to come up.
    await db.update(shares).set({ token: null, ...(row.token ? { ended } : {}), ...(ended === "stopped" ? { makingSince: null } : {}) }).where(eq(shares.id, row.id));
  }

  /** Copies the photos into the folder, a few at a time, and says what became of each. */
  async function copyPhotos(ownerId: string, id: string, since: Date, photos: readonly SharePhoto[], folder: string): Promise<Map<string, PagePicture>> {
    const pictures = new Map<string, PagePicture>();
    const left = photos.map((photo, at) => ({ photo, name: String(at + 1) }));
    const copyNext = async (): Promise<void> => {
      for (let next = left.shift(); next; next = left.shift()) {
        if (closed || making.get(id)?.since !== since) throw new Dropped();
        const { photo, name } = next;
        const opened = await openPhoto({ db, connect, uploadsDir: env.UPLOADS_DIR }, ownerId, photo);
        const copy = opened && (await copyPhoto(opened));
        if (copy) {
          const files = { small: `${name}.jpg`, large: `${name}-large.jpg` };
          await writeFile(join(folder, files.small), copy.small.data);
          await writeFile(join(folder, files.large), copy.large.data);
          pictures.set(photo.id, { ...files, width: copy.small.width, height: copy.small.height, largeWidth: copy.large.width });
        }
        const now = making.get(id);
        if (now) now.done++;
      }
    };
    await Promise.all(Array.from({ length: AT_ONCE }, copyNext));
    return pictures;
  }

  async function make(ownerId: string, id: string, since: Date): Promise<void> {
    const folder = join(work, newToken());
    const stillWanted = and(mine(ownerId, id), eq(shares.makingSince, since));
    try {
      const [row] = await db.select().from(shares).where(stillWanted);
      const now = making.get(id);
      if (!row || !address || now?.since !== since) return;
      // Not worked out from the log again: that may have changed since you pressed the button.
      const { page } = now;
      const photos = photosOf(page);
      now.of = photos.length;
      await mkdir(folder, { recursive: true });
      const pictures = await copyPhotos(ownerId, id, since, photos, folder);
      if (photos.length > 0 && pictures.size === 0) throw new SaveProblem(409, NO_PHOTOS);

      const written = withPictures(page, pictures);
      const first = photosOf(written)[0];
      const cover = row.choices.inLink && first ? pictures.get(first.id) : undefined;
      if (cover) await writeFile(join(folder, "link.jpg"), await forLink(join(folder, cover.large)));

      await alone(async () => {
        const [current] = await db.select().from(shares).where(stillWanted);
        if (!current || closed) throw new Dropped();
        // The same address as long as it is up. One that was taken down does not open again for whoever had the link.
        const token = current.token ?? newToken();
        const html = await writePage(written, pictures, { url: `${address}${token}/`, inLink: row.choices.inLink, linkPicture: cover ? "link.jpg" : null });
        await writeFile(join(folder, "index.html"), html);
        await mkdir(pages, { recursive: true });
        await takeAway(token);
        await rename(folder, join(pages, token));
        const publishedAt = new Date();
        try {
          await db
            .update(shares)
            .set({
              token,
              publishedAt,
              endsAt: row.choices.days === null ? null : new Date(publishedAt.getTime() + row.choices.days * DAY_MS),
              entries: written.days.reduce((count, { parts }) => parts.reduce((sum, part) => sum + part.entries, count), 0),
              photos: pictures.size,
              leftOut: photos.length - pictures.size,
              makingSince: null,
              problem: null,
              ended: null,
            })
            .where(mine(ownerId, id));
        } catch (error) {
          // Nothing says that it is up, so it must not be.
          await takeAway(token);
          throw error;
        }
      });
    } catch (error) {
      if (error instanceof Dropped) return;
      const known = error instanceof ImmichProblem ? FROM_IMMICH[error.reason] : error instanceof SaveProblem ? error.message : null;
      if (!known) log(`A page to share could not be made: ${reasonOf(error)}`);
      await db.update(shares).set({ makingSince: null, problem: known ?? BROKEN }).where(stillWanted);
    } finally {
      if (making.get(id)?.since === since) making.delete(id);
      await rm(folder, { recursive: true, force: true });
    }
  }

  async function sweep(): Promise<void> {
    await alone(async () => {
      const over = await db.select().from(shares).where(and(isNotNull(shares.token), lte(shares.endsAt, new Date())));
      for (const row of over) await takeDown(row, "over");

      const up = new Set((await db.select({ token: shares.token }).from(shares).where(isNotNull(shares.token))).flatMap(({ token }) => token ?? []));
      const there = await readdir(pages).catch((error: NodeJS.ErrnoException): string[] => {
        if (error.code === "ENOENT") return [];
        throw error;
      });
      for (const name of there) if (TOKEN.test(name) && !up.has(name)) await takeAway(name);
      for (const token of up) if (!there.includes(token)) await db.update(shares).set({ token: null, ended: "gone" }).where(eq(shares.token, token));
    });
  }

  return {
    async list(ownerId) {
      const rows = await db.select().from(shares).where(eq(shares.ownerId, ownerId)).orderBy(desc(shares.createdAt), desc(shares.id));
      return { ready: address !== null, shares: rows.map(toDTO) };
    },

    look: (ownerId, of) => lookAt(db, ownerId, of),

    async open(ownerId, id) {
      const row = await find(ownerId, id);
      return row && { share: toDTO(row), choices: row.choices, look: await lookFor(ownerId, row), seen: row.seen };
    },

    async share(ownerId, id, { of, choices, seen }) {
      if (!address) throw new SaveProblem(400, NOT_SET_UP);
      const before = await find(ownerId, id);
      // The same press, sent again because its answer got lost.
      if (before?.makingSince && isDeepStrictEqual([before.of, before.choices, before.seen], [of, choices, seen])) return toDTO(before);
      const now = await lookFor(ownerId, { of, choices });
      const page = pageOf(choices, now.entries);
      if (page.days.length === 0) throw new SaveProblem(400, NOTHING_ON_IT);
      if (seen === undefined) throw new SaveProblem(409, OLD_APP);
      if (seen !== versionOf(choices, now)) throw new SaveProblem(409, CHANGED);

      const since = new Date();
      const [row] = await db
        .insert(shares)
        .values({ id, ownerId, of, choices, seen, makingSince: since })
        .onConflictDoUpdate({ target: shares.id, set: { of, choices, seen, makingSince: since, problem: null, updatedAt: since }, setWhere: eq(shares.ownerId, ownerId) })
        .returning();
      if (!row) throw new SaveProblem(404, "There is no such page.");
      making.set(id, { since, page, done: 0, of: 0 });
      queue = queue.then(() => make(ownerId, id, since)).catch((error: unknown) => log(`A page to share could not be made: ${reasonOf(error)}`));
      return toDTO(row);
    },

    async stop(ownerId, id) {
      const row = await alone(async () => {
        const found = await find(ownerId, id);
        if (found) await takeDown(found, "stopped");
        return found;
      });
      if (!row) return null;
      making.delete(id);
      const after = await find(ownerId, id);
      return after && toDTO(after);
    },

    async forget(ownerId, id) {
      await alone(async () => {
        const row = await find(ownerId, id);
        if (row?.token) await takeAway(row.token);
        await db.delete(shares).where(mine(ownerId, id));
      });
      making.delete(id);
    },

    sweep,

    async start() {
      await rm(work, { recursive: true, force: true });
      await db.update(shares).set({ makingSince: null, problem: INTERRUPTED }).where(isNotNull(shares.makingSince));
      await sweep();
      timer = setInterval(() => void sweep().catch((error: unknown) => log(`Shared pages could not be looked through: ${reasonOf(error)}`)), SWEEP_EVERY_MS);
      timer.unref();
    },

    async idle() {
      await queue;
      await last;
    },

    async close() {
      closed = true;
      if (timer) clearInterval(timer);
      await queue;
      await last;
    },
  };
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** What a page has on it, once for each photo even when two entries have the same one. */
const photosOf = (page: SharedPage): SharePhoto[] => [...new Map(page.days.flatMap(({ parts }) => parts.flatMap(({ photos }) => photos)).map((photo) => [photo.id, photo])).values()];

/** The page without the photos there is no picture of, and without what is empty then. */
function withPictures(page: SharedPage, pictures: ReadonlyMap<string, PagePicture>): SharedPage {
  return {
    ...page,
    days: page.days
      .map((day) => ({
        ...day,
        parts: day.parts
          .map((part) => ({ ...part, photos: part.photos.filter(({ id }) => pictures.has(id)) }))
          .filter(({ about, text, photos }) => about !== null || text !== null || photos.length > 0),
      }))
      .filter(({ parts }) => parts.length > 0),
  };
}
