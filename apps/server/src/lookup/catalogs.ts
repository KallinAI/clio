import { setTimeout as sleep } from "node:timers/promises";
import type { Catalog, LookupHit, WorkMedium } from "@forget-me-not/schema";
import { z } from "zod";

/**
 * Asking public catalogs about a title: Open Library for books, TVmaze for
 * shows, Wikipedia and Wikidata for films. They are sent the words that were
 * asked for and nothing else, and only when someone presses the button. What
 * was asked is never logged.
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
  /** The pictures of its covers. Null when it has none. */
  covers: {
    /** Where one is, by its number. */
    at(number: string, size: CoverSize): string;
    /** The websites they may come from. A redirect to anywhere else is not followed. */
    hosts: RegExp;
  } | null;
}

const ANSWER_WITHIN_MS = 12_000;
/** Longer than this nobody waits for their turn. */
const TURN_WITHIN_MS = 15_000;
/** A service that has its hands full just now is asked once more after this. */
const AGAIN_AFTER_MS = 1_000;
const SHOWN = 6;
/** Says what is asking without saying who. */
export const HEADERS = { "user-agent": "title-lookup/1.0" };

/** How often a service may be asked: a request every so often, and at first a few at once. */
export interface Pace {
  pauseMs: number;
  atOnce?: number;
}

/** Asks a service for JSON, no more often than it wants to be asked. */
function asker(service: string, { pauseMs, atOnce = 1 }: Pace, headers: Record<string, string> = HEADERS) {
  /** Up to when the requests so far would have lasted, evenly spaced. */
  let spent = 0;
  let restsUntil = 0;
  const tooMany = () => new LookupProblem(502, `That was a lot to look up at once for ${service}. Try again in a minute.`);
  return async function ask(address: string, again = true): Promise<unknown> {
    const now = Date.now();
    const wait = Math.max(spent, now) + pauseMs - now - atOnce * pauseMs;
    if (restsUntil > now || wait > TURN_WITHIN_MS) throw tooMany();
    spent = Math.max(spent, now) + pauseMs;
    if (wait > 0) await sleep(wait);
    let why = "no answer";
    try {
      const response = await fetch(address, { headers: { ...headers, accept: "application/json" }, signal: AbortSignal.timeout(ANSWER_WITHIN_MS) });
      // Wikipedia answers that all is well, and says up here that it is not.
      const refusal = response.headers.get("mediawiki-api-error");
      if (response.ok && !refusal) return (await response.json()) as unknown;
      why = refusal ?? `status ${response.status}`;
      await response.body?.cancel();
      if (response.status === 429 || refusal === "ratelimited") restsUntil = Date.now() + Math.min(Number(response.headers.get("retry-after")) || 60, 600) * 1000;
    } catch {
      // Too slow, unreachable, or not JSON. All of them mean the same to whoever asked.
    }
    if (again && why.includes("too-busy")) {
      await sleep(AGAIN_AFTER_MS);
      return ask(address, false);
    }
    console.error(`${service}: ${why}`);
    if (restsUntil > Date.now()) throw tooMany();
    throw new LookupProblem(502, `${service} did not answer. Try again in a moment.`);
  };
}

const NOT_UNDERSTOOD = (service: string) => new LookupProblem(502, `${service} answered in a way the app does not understand.`);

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

/** Without the signs that mean something to a search. In small letters, AND and OR are words like any other. */
const onlyWords = (asked: string) =>
  asked.toLowerCase().replace(/[^\p{L}\p{M}\p{N}'’]+/gu, " ").replace(/(^| )['’]+|['’]+( |$)/g, " ").trim();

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

export function openLibrary(at: { search: string; covers: string }, pace: Pace): TitleCatalog {
  const ask = asker("Open Library", pace);
  /** Names of authors that had to be asked for one by one. They do not change. */
  const names = new Map<string, string>();

  async function search(question: string): Promise<Book[]> {
    // The edition that comes along is an English one if there is one.
    const answer = books.safeParse(await ask(`${at.search}/search.json?${new URLSearchParams({ q: question, fields: BOOK_FIELDS, limit: "10", lang: "en" })}`));
    if (!answer.success) throw NOT_UNDERSTOOD("Open Library");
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
    covers: {
      hosts: /(^|\.)(openlibrary|archive)\.org$/,
      at: (number, size) => `${at.covers}/b/id/${number}-${size === "small" ? "M" : "L"}.jpg?default=false`,
    },

    async find(asked) {
      const words = onlyWords(asked);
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

export function tvMaze(at: { search: string; pictures: string }, pace: Pace): TitleCatalog {
  const ask = asker("TVmaze", pace);
  return {
    source: "tvmaze",
    medium: "tv",
    covers: {
      hosts: /(^|\.)tvmaze\.com$/,
      // It has them this small or as large as they were sent in, which can be several megabytes.
      at: (number) => `${at.pictures}/uploads/images/medium_portrait/${number.replace("-", "/")}.jpg`,
    },

    async find(asked) {
      const answer = shows.safeParse(await ask(`${at.search}/search/shows?${new URLSearchParams({ q: asked })}`));
      if (!answer.success) throw NOT_UNDERSTOOD("TVmaze");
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

// ---------------------------------------------------------------------------
// Films
// ---------------------------------------------------------------------------

const BOXES = ["Template:Infobox film", "Template:Infobox television"] as const;
/** An article with a box in it about a film, or about something that was on television. */
const article = z.object({
  index: z.number(),
  title: z.string().trim().min(1),
  /** A line about it, like "2016 film by Barry Jenkins". */
  description: z.string().nullish(),
  /** Its number in Wikidata. */
  pageprops: z.object({ wikibase_item: z.string().regex(/^Q[1-9]\d{0,11}$/) }),
  templates: z.array(z.object({ title: z.string() })).nonempty(),
});
/** Two searches in one answer. The second is there even when it found nothing. */
const searched = z.object({
  query: z.object({
    pages: z.array(z.unknown()).default([]),
    /** Other names that lead to these pages: "Knives Out 2" to "Glass Onion". */
    redirects: z.array(z.object({ from: z.string(), to: z.string() })).default([]),
    search: z.array(z.object({ title: z.string().trim().min(1) })),
  }),
});

const value = z.object({ value: z.string() });
const fact = z.object({ film: value, title: value.optional(), line: value.optional(), year: value.optional(), name: value.optional() });
const facts = z.object({ results: z.object({ bindings: z.array(fact) }) });

interface Facts {
  id: string;
  year: number | null;
  directors: string[];
  line: string;
}

/** An article may tell of a film and yet be about something else: "1998 video game", "film series". "Film in the James Bond series" is a film. */
const isNoFilm = (line: string) => /\bporn/i.test(line) || (/\b(?:series|program(?:me)?|video game)\b/i.test(line) && !/\b(?:film|movie)\b(?! series)/i.test(line));
/** "Moonlight (2016 film)", "Klaus (film)". */
const WHICH_FILM = / \([^()]*\b(?:film|movie|special)\)$/i;
/** When nothing is called that, so many that come first are shown even without all the words in their title. */
const NEARLY = 3;

/** What may be meant. Its number is only known when it was found by its title. */
interface Candidate {
  title: string;
  id: string | null;
  line: string;
  /** Goes by exactly these words. */
  called: boolean;
  /** Has all of them in its title. */
  saysAll: boolean;
}

/**
 * Films, from two places that belong together. Wikipedia finds them, since its
 * search knows which "Dune" people mean, and Wikidata knows who directed them
 * and when they came out. Neither has a poster that may be shown.
 */
export function wikipedia(at: { search: string; facts: string }, pace: Pace, contact?: string): TitleCatalog {
  // They ask whoever runs a program like this one to say how to reach them. That is up to the owner.
  const headers = contact ? { "user-agent": `${HEADERS["user-agent"]} (${contact})` } : HEADERS;
  const ask = asker("Wikipedia", pace, headers);
  const askFacts = asker("Wikidata", pace, headers);

  /**
   * What may be meant, the likeliest first, from two searches in one request.
   * One goes by the beginning of a title and knows other names, slips and
   * nicknames too. The other goes by the words in an article and finds what
   * half a title is about. A hundred films have "her" in their title, so only
   * the first finds the one that is called that.
   */
  async function search(words: string): Promise<Candidate[]> {
    const byTitle = {
      generator: "prefixsearch",
      // The bracket brings "Her (2013 film)" before everything else that begins with "her".
      gpssearch: `${words} (`,
      gpslimit: "50",
      gpsnamespace: "0",
      redirects: "1",
      prop: "pageprops|description|templates",
      ppprop: "wikibase_item",
      tltemplates: BOXES.join("|"),
      tllimit: "max",
    };
    const byWords = { list: "search", srsearch: `${words} hastemplate:"Infobox film"`, srlimit: "10", srnamespace: "0", srprop: "", srinfo: "" };
    const answer = searched.safeParse(await ask(`${at.search}/w/api.php?${new URLSearchParams({ action: "query", format: "json", formatversion: "2", ...byTitle, ...byWords })}`));
    if (!answer.success) throw NOT_UNDERSTOOD("Wikipedia");
    const { pages, redirects, search: spoken } = answer.data.query;

    const wanted = wordsOf(words);
    const candidate = (title: string, names: readonly string[], id: string | null, line: string): Candidate => {
      const said = new Set(wordsOf(title.replace(WHICH_FILM, "")));
      return { title, id, line, called: names.some((name) => sameTitle(name.replace(WHICH_FILM, ""), words)), saysAll: wanted.every((word) => said.has(word)) };
    };
    const likely = (one: Candidate, rank: number) => one.called || one.saysAll || rank < NEARLY;
    const titled = pages
      .flatMap((page) => {
        const read = article.safeParse(page);
        return read.success ? [read.data] : [];
      })
      .filter(({ description, templates }) => !isNoFilm(description ?? "") && (templates.some(({ title }) => title === BOXES[0]) || /\b(?:film|movie|special)\b/i.test(description ?? "")))
      .sort((a, b) => a.index - b.index)
      .map(({ title, pageprops, description }) => candidate(title, [title, ...redirects.filter(({ to }) => to === title).map(({ from }) => from)], pageprops.wikibase_item, description ?? ""));
    const worded = spoken.map(({ title }) => titled.find((one) => one.title === title) ?? candidate(title, [title], null, ""));
    return [...new Set([...titled.filter(({ called }) => called), ...worded.filter(likely), ...titled.filter(likely)])];
  }

  /** What Wikidata knows of these, by their number, or by the title of their article. Whatever is no film is left out. */
  async function factsOf(candidates: readonly Candidate[]): Promise<Map<string, Facts>> {
    const ids = candidates.flatMap(({ id }) => (id ? [`wd:${id}`] : []));
    const titles = candidates.flatMap(({ id, title }) => (id ? [] : [`${JSON.stringify(title)}@en`]));
    const which = [
      ...(ids.length > 0 ? [`{ VALUES ?film { ${ids.join(" ")} } }`] : []),
      ...(titles.length > 0 ? [`{ VALUES ?title { ${titles.join(" ")} } ?article schema:name ?title ; schema:isPartOf <https://en.wikipedia.org/> ; schema:about ?film . }`] : []),
    ];
    const query = `SELECT ?film ?title ?line (MIN(YEAR(?date)) AS ?year) ?name WHERE {
  ${which.join(" UNION ")}
  VALUES ?kind { wd:Q11424 wd:Q1261214 }
  ?film wdt:P31/wdt:P279* ?kind .
  OPTIONAL { ?film wdt:P577 ?date }
  OPTIONAL { ?film schema:description ?line FILTER(LANG(?line) = "en") }
  OPTIONAL {
    ?film wdt:P57 ?director .
    OPTIONAL { ?director rdfs:label ?en FILTER(LANG(?en) = "en") }
    OPTIONAL { ?director rdfs:label ?any FILTER(LANG(?any) = "mul") }
    BIND(STR(COALESCE(?en, ?any)) AS ?name)
  }
} GROUP BY ?film ?title ?line ?name`;
    const answer = facts.safeParse(await askFacts(`${at.facts}/sparql?${new URLSearchParams({ query, format: "json" })}`));
    if (!answer.success) throw NOT_UNDERSTOOD("Wikidata");
    const known = new Map<string, Facts>();
    for (const { film, title, line, year, name } of answer.data.results.bindings) {
      const id = film.value.replace(/^.*\//, "");
      const key = title?.value ?? id;
      const one = known.get(key) ?? { id, year: year ? Number(year.value) : null, directors: [], line: line?.value ?? "" };
      if (name && !one.directors.includes(name.value)) one.directors.push(name.value);
      known.set(key, one);
    }
    return known;
  }

  return {
    source: "wikidata",
    medium: "movie",
    covers: null,

    async find(asked) {
      const words = onlyWords(asked);
      if (words === "") return [];
      const candidates = await search(words);
      if (candidates.length === 0) return [];
      const known = await factsOf(candidates).catch((error: unknown) => {
        // Those that were found by their title have an article that says most of it.
        if (candidates.some(({ id }) => id)) return null;
        throw error;
      });

      const films = candidates.flatMap(({ title, called, saysAll, ...own }) => {
        const fact = known?.get(own.id ?? title);
        const id = own.id ?? fact?.id;
        const line = own.line || (fact?.line ?? "");
        if (!id || (known && !fact) || isNoFilm(line)) return [];
        const byLine = /\b(?:directed )?by (.+)$/.exec(line)?.[1]?.split(/,\s*(?:and\s+)?|\s+(?:and|&)\s+/) ?? [];
        const directors = fact?.directors.length ? [...fact.directors.filter((name) => line.includes(name)), ...fact.directors.filter((name) => !line.includes(name))] : byLine;
        const year = /\((\d{4})\b[^()]*\)$/.exec(title)?.[1] ?? /^(\d{4})\b/.exec(line)?.[1];
        const film: FoundTitle = {
          catalog: { source: "wikidata", id },
          title: cut(title.replace(WHICH_FILM, "")),
          medium: "movie",
          creators: directors.map(cut).filter(Boolean).slice(0, 3),
          year: year ? Number(year) : (fact?.year ?? null),
          cover: null,
          note: null,
        };
        return [{ film, called, saysAll }];
      });
      const exactly = films.filter(({ called }) => called);
      const others = films.filter(({ called, saysAll }) => !called && (saysAll || exactly.length === 0));
      return [...exactly, ...others].map(({ film }) => film).slice(0, SHOWN);
    },
  };
}
