import { setTimeout as sleep } from "node:timers/promises";
import type { Catalog, LookupHit, WorkMedium } from "@clio/schema";
import { z } from "zod";

/**
 * Asking public catalogs about a title: Open Library for books, TVmaze for
 * shows. They are sent the words that were asked for and nothing else, and only
 * when someone presses the button. What was asked is never logged.
 */

/** Something could not be looked up or changed, in words fit to show. */
export class LookupProblem extends Error {
  readonly status: 400 | 404 | 409 | 502;
  constructor(status: LookupProblem["status"], message: string) {
    super(message);
    this.status = status;
  }
}

/** A title as the catalog has it, before anyone's log is looked at. */
export type FoundTitle = Omit<LookupHit, "inLog">;

export type CoverSize = "small" | "large";

export interface TitleCatalog {
  source: Catalog;
  medium: WorkMedium;
  /** What fits these words, the likeliest first. */
  find(words: string): Promise<FoundTitle[]>;
  /** Where the picture of a cover is, by its number. */
  picture(number: string, size: CoverSize): string;
  /** The websites its pictures may come from. A redirect to anywhere else is not followed. */
  pictureHosts: RegExp;
}

const ANSWER_WITHIN_MS = 12_000;
const SHOWN = 6;
/** Says what is asking without saying who. */
export const HEADERS = { "user-agent": "title-lookup/1.0" };

/** Asks a service for JSON, leaving a pause between one request and the next. */
function asker(service: string, pauseMs: number) {
  let free = 0;
  return async (address: string): Promise<unknown> => {
    const wait = free - Date.now();
    free = Math.max(free, Date.now()) + pauseMs;
    if (wait > 0) await sleep(wait);
    let why = "no answer";
    try {
      const response = await fetch(address, { headers: { ...HEADERS, accept: "application/json" }, signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
      if (response.ok) return (await response.json()) as unknown;
      why = `status ${response.status}`;
      await response.body?.cancel();
    } catch {
      // Too slow, unreachable, or not JSON. All of them mean the same to whoever asked.
    }
    console.error(`${service}: ${why}`);
    throw new LookupProblem(502, `${service} did not answer. Try again in a moment.`);
  };
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** The words of a title, without accents, signs and capitals. */
const wordsOf = (text: string) => plain(text).match(/[\p{L}\p{N}]+/gu) ?? [];
/** Two spellings of one title: "medium raw" and "Medium Raw", "The Road" and "Road". */
export const sameTitle = (a: string, b: string) => {
  const bare = (text: string) => wordsOf(text.replace(/['’]/g, "")).join(" ").replace(/^(the|a|an) (?=.)/, "");
  return bare(a) !== "" && bare(a) === bare(b);
};
const inLatin = (text: string) => !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(text);

/** The ones called exactly what was asked for go first. Otherwise the catalog's own order stands. */
const exactFirst = (titles: FoundTitle[], words: string) => [
  ...titles.filter((found) => sameTitle(found.title, words)),
  ...titles.filter((found) => !sameTitle(found.title, words)),
];

const cut = (text: string) => text.trim().slice(0, 200).trim();

// ---------------------------------------------------------------------------
// Books
// ---------------------------------------------------------------------------

const book = z.object({
  key: z.string().regex(/^\/works\/OL\d{1,12}W$/),
  title: z.string().trim().min(1),
  author_name: z.array(z.string()).nullish(),
  author_key: z.array(z.string()).nullish(),
  first_publish_year: z.number().int().min(-3000).max(3000).nullish(),
  cover_i: z.number().int().positive().nullish(),
  editions: z.object({ docs: z.array(z.object({ title: z.string().nullish(), cover_i: z.number().int().positive().nullish() })) }).nullish(),
});
type Book = z.infer<typeof book>;
const books = z.object({ docs: z.array(z.unknown()) });
const author = z.object({ personal_name: z.string().trim().min(1) });

const BOOK_FIELDS = "key,title,author_name,author_key,first_publish_year,cover_i,editions,editions.title,editions.cover_i";

/**
 * What to call a book. It is kept under the title it was first written with, so
 * "One Hundred Years of Solitude" is "Cien años de soledad", and its English
 * name is only on an edition. Of all its names, the nearest to what was asked.
 */
function titleOf(found: Book, asked: string): { title: string; ofEdition: boolean } {
  const edition = found.editions?.docs[0]?.title?.trim();
  // Two languages on one cover: "El Principito / The Little Prince".
  const names = [found.title, ...(edition ? [...edition.split(" / "), edition] : [])];
  const readable = inLatin(asked) ? names.filter(inLatin) : names;
  const wanted = new Set(wordsOf(asked));
  const hits = (name: string) => new Set(wordsOf(name).filter((word) => wanted.has(word))).size;
  const [first = found.title, ...others] = readable;
  const title = others.reduce((best, name) => (hits(name) > hits(best) ? name : best), first);
  return { title: cut(title), ofEdition: title !== found.title };
}

/** "Chekhov, Anton Pavlovich" and "Homer." the way a name is said. */
function said(name: string): string {
  const [last, first, ...rest] = name.replace(/\.$/, "").split(",").map((part) => part.trim());
  return last && first && rest.length === 0 ? `${first} ${last}` : name.replace(/\.$/, "");
}

export function openLibrary(at: { search: string; covers: string }, pauseMs: number): TitleCatalog {
  const ask = asker("Open Library", pauseMs);
  /** Names of authors that had to be asked for one by one. They do not change. */
  const names = new Map<string, string>();

  async function search(question: string): Promise<Book[]> {
    // The edition that comes along is an English one if there is one.
    const answer = books.safeParse(await ask(`${at.search}/search.json?${new URLSearchParams({ q: question, fields: BOOK_FIELDS, limit: "10", lang: "en" })}`));
    if (!answer.success) throw new LookupProblem(502, "Open Library answered in a way Clio does not understand.");
    return answer.data.docs.flatMap((doc) => {
      const read = book.safeParse(doc);
      return read.success ? [read.data] : [];
    });
  }

  /** An author is kept under the name in their own alphabet. Their record often has it in ours. */
  async function readable(name: string, key: string | undefined): Promise<string> {
    const [, bracketed] = /\(([^()]+)\)\s*$/.exec(name) ?? [];
    if (bracketed && inLatin(bracketed)) return bracketed.trim();
    if (!key || !/^OL\d{1,12}A$/.test(key)) return name;
    const before = names.get(key);
    if (before) return before;
    const record = author.safeParse(await ask(`${at.search}/authors/${key}.json`).catch(() => null));
    if (!record.success || !inLatin(record.data.personal_name)) return name;
    names.set(key, said(record.data.personal_name));
    return said(record.data.personal_name);
  }

  return {
    source: "openlibrary",
    medium: "book",
    pictureHosts: /(^|\.)(openlibrary|archive)\.org$/,
    picture: (number, size) => `${at.covers}/b/id/${number}-${size === "small" ? "M" : "L"}.jpg?default=false`,

    async find(asked) {
      // Without the signs that mean something to its search. In small letters, AND and OR are words like any other.
      const words = asked.toLowerCase().replace(/[^\p{L}\p{M}\p{N}'’]+/gu, " ").replace(/(^| )['’]+|['’]+( |$)/g, " ").trim();
      if (words === "") return [];
      const describe = (found: Book): FoundTitle => {
        const { title, ofEdition } = titleOf(found, words);
        const [own, edition] = [found.cover_i, found.editions?.docs[0]?.cover_i];
        const cover = ofEdition ? (edition ?? own) : (own ?? edition);
        return {
          catalog: { source: "openlibrary", id: found.key.slice("/works/".length) },
          title,
          medium: "book",
          creators: (found.author_name ?? []).map(cut).filter(Boolean).slice(0, 3),
          year: found.first_publish_year ?? null,
          cover: cover ? `openlibrary:${cover}` : null,
          note: null,
        };
      };

      // Among titles in any language first. It is quick, and does not give up on "The Road" the way the search in everything does.
      const byTitle = await search(`alternative_title:(${words})`);
      let found = byTitle;
      if (!byTitle.some((one) => sameTitle(describe(one).title, words))) {
        // Nothing is called that. It may be half a title, or a title with its author, and that takes the search in everything.
        const anywhere = await search(words).catch((error: unknown) => {
          if (byTitle.length === 0) throw error;
          return [];
        });
        found = [...anywhere, ...byTitle];
      }

      const seen = new Set<string>();
      const shown = exactFirst(found.map(describe), words).filter(({ catalog, title, creators }) => {
        // The catalog has some books twice. They cannot be told apart in a list, so the first one stands for both.
        const keys = [catalog.id, `${wordsOf(title).join(" ")}|${plain(creators[0] ?? "")}`];
        const again = keys.some((key) => seen.has(key));
        for (const key of keys) seen.add(key);
        return !again;
      });
      const keyOf = new Map(found.flatMap((one) => (one.author_name ?? []).map((name, index) => [cut(name), one.author_key?.[index]] as const)));
      const result: FoundTitle[] = [];
      for (const one of shown.slice(0, SHOWN)) {
        const creators: string[] = [];
        for (const name of one.creators) creators.push(inLatin(words) && !inLatin(name) ? await readable(name, keyOf.get(name)) : name);
        result.push({ ...one, creators });
      }
      return result;
    },
  };
}

// ---------------------------------------------------------------------------
// Shows
// ---------------------------------------------------------------------------

const channel = z.object({ name: z.string() }).nullish();
const show = z.object({
  id: z.number().int().positive(),
  name: z.string().trim().min(1),
  premiered: z.string().nullish(),
  network: channel,
  webChannel: channel,
  image: z.object({ medium: z.string().nullish() }).nullish(),
});
const shows = z.array(z.object({ show: z.unknown() }));

export function tvMaze(at: { search: string; pictures: string }, pauseMs: number): TitleCatalog {
  const ask = asker("TVmaze", pauseMs);
  return {
    source: "tvmaze",
    medium: "tv",
    pictureHosts: /(^|\.)tvmaze\.com$/,
    // It has them this small or as large as they were sent in, which can be several megabytes.
    picture: (number) => `${at.pictures}/uploads/images/medium_portrait/${number.replace("-", "/")}.jpg`,

    async find(asked) {
      const answer = shows.safeParse(await ask(`${at.search}/search/shows?${new URLSearchParams({ q: asked })}`));
      if (!answer.success) throw new LookupProblem(502, "TVmaze answered in a way Clio does not understand.");
      const found = answer.data.flatMap((one): FoundTitle[] => {
        const read = show.safeParse(one.show);
        if (!read.success) return [];
        const { id, name, premiered, network, webChannel, image } = read.data;
        const picture = /\/medium_portrait\/(\d{1,9})\/(\d{1,12})\.jpg$/.exec(image?.medium ?? "");
        return [
          {
            catalog: { source: "tvmaze", id: String(id) },
            title: cut(name),
            medium: "tv",
            creators: [],
            year: /^\d{4}/.test(premiered ?? "") ? Number(premiered?.slice(0, 4)) : null,
            cover: picture ? `tvmaze:${picture[1]}-${picture[2]}` : null,
            note: network?.name ?? webChannel?.name ?? null,
          },
        ];
      });
      return exactFirst(found, asked).slice(0, SHOWN);
    },
  };
}
