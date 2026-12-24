import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { WorkMedium } from "@forget-me-not/schema";
import type { Env } from "../env.ts";
import { type CoverSize, type FoundTitle, HEADERS, LookupProblem, openLibrary, type TitleCatalog, tvMaze, wikipedia } from "./catalogs.ts";

/** Looking titles up in public catalogs, and the pictures of their covers. */
export interface Lookup {
  /** What there is a catalog for. */
  media: WorkMedium[];
  find(medium: WorkMedium, words: string): Promise<FoundTitle[]>;
  /**
   * The picture of a cover, as a JPEG. With `keep` it is stored, so that it is still there when the
   * catalog is not, and is in the backups. Null when the catalog has no such picture.
   */
  cover(ref: string, options: { size: CoverSize; keep: boolean }): Promise<Buffer | null>;
}

const ASKED_AGAIN_AFTER_MS = 24 * 3_600_000;
const ANSWERS_KEPT = 300;
const PICTURE_WITHIN_MS = 12_000;
const MAX_PICTURE_BYTES = 3_000_000;
const MAX_REDIRECTS = 4;

const NO_PICTURE = "The picture could not be fetched. Try again in a moment.";

export function createLookup(env: Pick<Env, "UPLOADS_DIR" | "LOOKUP_STAND_IN" | "LOOKUP_CONTACT">): Lookup {
  const standIn = env.LOOKUP_STAND_IN;
  // Open Library asks for no more than a request a second, TVmaze for no more than two. Wikipedia and Wikidata allow ten in a minute, and many more to whoever says how to reach them.
  const every = (pauseMs: number, atOnce = 1) => (standIn ? { pauseMs: 0 } : { pauseMs, atOnce });
  const catalogs: TitleCatalog[] = [
    openLibrary({ search: standIn ?? "https://openlibrary.org", covers: standIn ?? "https://covers.openlibrary.org" }, every(1000)),
    wikipedia({ search: standIn ?? "https://en.wikipedia.org", facts: standIn ?? "https://query.wikidata.org" }, every(env.LOOKUP_CONTACT ? 1000 : 10_000, 4), env.LOOKUP_CONTACT),
    tvMaze({ search: standIn ?? "https://api.tvmaze.com", pictures: standIn ?? "https://static.tvmaze.com" }, every(500)),
  ];
  const folder = resolve(env.UPLOADS_DIR, "covers");
  /** What the catalogs said lately, so that looking again costs them nothing. */
  const answers = new Map<string, { at: number; found: Promise<FoundTitle[]> }>();

  /** A picture may be handed on to a server of the same catalog, and to nowhere else. */
  async function fetchPicture(hosts: RegExp, address: string): Promise<Buffer | null> {
    const signal = AbortSignal.timeout(PICTURE_WITHIN_MS);
    let url = new URL(address);
    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const response = await fetch(url, { headers: HEADERS, redirect: "manual", signal });
        const next = response.headers.get("location");
        if (response.status >= 300 && response.status < 400 && next) {
          await response.body?.cancel();
          url = new URL(next, url);
          const expected = url.protocol === "https:" && hosts.test(url.hostname);
          if (!expected && url.origin !== standIn) break;
          continue;
        }
        if (response.status === 404) {
          await response.body?.cancel();
          return null;
        }
        if (!response.ok || !response.body) break;
        const chunks: Uint8Array[] = [];
        let size = 0;
        for await (const chunk of response.body) {
          size += chunk.length;
          if (size > MAX_PICTURE_BYTES) return null;
          chunks.push(chunk);
        }
        const picture = Buffer.concat(chunks);
        // By what it is, not by what it says it is.
        return picture.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? picture : null;
      }
    } catch {
      // Unreachable or too slow.
    }
    throw new LookupProblem(502, NO_PICTURE);
  }

  return {
    media: catalogs.map(({ medium }) => medium),

    find(medium, words) {
      const catalog = catalogs.find((one) => one.medium === medium);
      if (!catalog) return Promise.reject(new LookupProblem(409, "There is no catalog to look that up in yet."));
      const key = `${medium} ${words.trim().replace(/\s+/g, " ").toLowerCase()}`;
      const before = answers.get(key);
      if (before && Date.now() - before.at < ASKED_AGAIN_AFTER_MS) return before.found;
      const found = catalog.find(words);
      answers.set(key, { at: Date.now(), found });
      // Only an answer is worth keeping.
      found.catch(() => answers.delete(key));
      const [oldest] = answers.keys();
      if (answers.size > ANSWERS_KEPT && oldest !== undefined) answers.delete(oldest);
      return found;
    },

    async cover(ref, { size, keep }) {
      const [source = "", number = ""] = ref.split(":");
      const covers = catalogs.find((one) => one.source === source)?.covers;
      if (!covers || !/^[\d-]+$/.test(number)) return null;
      const file = join(folder, `${source}-${number}.jpg`);
      const kept = await readFile(file).catch(() => null);
      if (kept) return kept;
      const picture = await fetchPicture(covers.hosts, covers.at(number, keep ? "large" : size));
      if (picture && keep) {
        await mkdir(folder, { recursive: true });
        // Never half a picture under its own name.
        const incoming = join(folder, `.${randomUUID()}`);
        try {
          await writeFile(incoming, picture);
          await rename(incoming, file);
        } finally {
          await rm(incoming, { force: true });
        }
      }
      return picture;
    },
  };
}
