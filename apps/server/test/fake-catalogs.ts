import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { isDeepStrictEqual } from "node:util";

/**
 * A stand-in for the public catalogs titles are looked up in, Open Library,
 * TVmaze, Wikipedia and Wikidata, with a few of their records cut down to what
 * they really answered.
 *
 * The tests start it from code. On its own:
 *   npx tsx apps/server/test/fake-catalogs.ts 8798
 */
interface FakeBook {
  id: string;
  title: string;
  /** Its title in English, which only an edition has. */
  english?: { title: string; cover?: number };
  authors: [name: string, key: string][];
  year?: number;
  cover?: number;
}

const BOOKS: FakeBook[] = [
  { id: "OL14976409W", title: "Medium Raw", english: { title: "Medium Raw", cover: 6422093 }, authors: [["Anthony Bourdain", "OL29303A"]], year: 2010, cover: 6298208 },
  { id: "OL20439803W", title: "Medium Raw", authors: [["Anthony Bourdain", "OL29303A"]], year: 2010, cover: 9105766 },
  { id: "OL29958411W", title: "Medium Raw", authors: [["Braden Pickering", "OL11235813A"]], year: 2019 },
  { id: "OL28615289W", title: "Medium Raw and other stories", authors: [], year: 2011 },
  { id: "OL893461W", title: "Dune Messiah", authors: [["Frank Herbert", "OL79034A"]], year: 1969, cover: 980253 },
  { id: "OL893414W", title: "Dune", authors: [["Frank Herbert", "OL79034A"]], year: 1965, cover: 11481354 },
  { id: "OL274505W", title: "Cien años de soledad", english: { title: "One Hundred Years of Solitude", cover: 10454740 }, authors: [["Gabriel García Márquez", "OL4586796A"]], year: 1967, cover: 12627383 },
  { id: "OL10263W", title: "Le petit prince", english: { title: "El Principito / The Little Prince", cover: 14994367 }, authors: [["Antoine de Saint-Exupéry", "OL31901A"]], year: 1943, cover: 10708272 },
  { id: "OL166894W", title: "Преступление и наказание", english: { title: "Crime and Punishment", cover: 12622046 }, authors: [["Фёдор Достоевский", "OL22242A"]], year: 1866, cover: 9411873 },
  { id: "OL2625457W", title: "ノルウェイの森 (Noruwei no Mori)", english: { title: "Norwegian Wood", cover: 6391163 }, authors: [["村上春樹", "OL382524A"]], year: 1987, cover: 2237620 },
  { id: "OL16026W", title: "The Art of War", authors: [["孙武 (Sun Tzu)", "OL30553A"]], year: 1900 },
  { id: "OL45804W", title: "Stoner", authors: [["John Williams", "OL34184A"]], year: 1965, cover: 8302853 },
  { id: "OL19823123W", title: "John Williams' Stoner", authors: [["Steve Almond", "OL26320A"]], year: 2019 },
];

const AUTHORS: Record<string, unknown> = {
  OL22242A: { name: "Фёдор Достоевский", personal_name: "Fyodor Mikhaylovich Dostoyevsky" },
  OL382524A: { name: "村上春樹", personal_name: "Murakami, Haruki" },
};

const portrait = (number: string) => ({ medium: `https://static.tvmaze.com/uploads/images/medium_portrait/${number}.jpg`, original: `https://static.tvmaze.com/uploads/images/original_untouched/${number}.jpg` });
const SHOWS = [
  { id: 54198, name: "The Bear", premiered: "2022-06-23", network: null, webChannel: { name: "Hulu" }, image: portrait("629/1574642") },
  { id: 5755, name: "The Yogi Bear Show", premiered: "1958-09-29", network: { name: "Syndication" }, webChannel: null, image: null },
  { id: 526, name: "The Office", premiered: "2005-03-24", network: { name: "NBC" }, webChannel: null, image: portrait("481/1204342") },
  { id: 1292, name: "The Office", premiered: "2001-07-09", network: { name: "BBC Two" }, webChannel: null, image: portrait("2/6078") },
  { id: 99, name: "The Office Cat", premiered: null, network: null, webChannel: null, image: null },
];

interface FakeArticle {
  id: string;
  title: string;
  about?: string;
  /** Its infobox: about a film, or about something on television. */
  box?: "film" | "television";
  /** Words that are in the article and not in its title. */
  alsoBy?: string;
  /** Other names that lead to it. */
  names?: string[];
  /** What people type by mistake and still get there with. */
  slips?: string[];
  /** So many articles have these words that the search by words never gets to it. */
  buried?: true;
  /** The best known of that name, so the search by title has it first. */
  famous?: true;
  /** What Wikidata says of it as a film. Left out for what is none. */
  film?: { year?: number; directors: string[] };
}

/** In the order Wikipedia lists them in. */
const ARTICLES: FakeArticle[] = [
  { id: "Q60834962", title: "Dune (2021 film)", about: "Film by Denis Villeneuve", box: "film", film: { year: 2021, directors: ["Denis Villeneuve"] } },
  { id: "Q109228991", title: "Dune: Part Two", about: "Film by Denis Villeneuve", box: "film", film: { year: 2024, directors: ["Denis Villeneuve"] } },
  { id: "Q114819", title: "Dune (1984 film)", about: "American space opera by David Lynch", box: "film", film: { year: 1984, directors: ["David Lynch"] } },
  { id: "Q15052318", title: "Jodorowsky's Dune", about: "2013 documentary by Frank Pavich", box: "film", film: { year: 2013, directors: ["Frank Pavich"] } },
  { id: "Q20972530", title: "The Dune (film)", about: "2013 French film", box: "film", film: { year: 2013, directors: ["Yossi Aviram"] } },
  { id: "Q1207936", title: "Woman in the Dunes", about: "1964 drama film by Hiroshi Teshigahara", box: "film", alsoBy: "dune", film: { year: 1964, directors: ["Hiroshi Teshigahara"] } },
  { id: "Q18011127", title: "Dune (cancelled film)", about: "Cancelled film by Alejandro Jodorowsky", box: "film" },
  { id: "Q174811", title: "Up (2009 film)", about: "2009 animated film directed by Pete Docter", box: "film", film: { year: 2009, directors: ["Bob Peterson", "Pete Docter"] } },
  { id: "Q81044", title: "Step Up Revolution", about: "2012 American film", box: "film", film: { year: 2012, directors: ["Scott Speer"] } },
  { id: "Q21527875", title: "Moonlight (2016 film)", about: "American drama film by Barry Jenkins", box: "film", film: { year: 2016, directors: ["Barry Jenkins"] } },
  { id: "Q190908", title: "Seven (1995 film)", about: "1995 film by David Fincher", box: "film", names: ["Se7en (1995 film)"], film: { year: 1995, directors: ["David Fincher"] } },
  { id: "Q13750840", title: "Solace (2015 film)", about: "Film by Afonso Poyart", box: "film", alsoBy: "se7en", film: { year: 2015, directors: ["Afonso Poyart"] } },
  { id: "Q175540", title: "Seven Below", about: "2012 American film", box: "film", alsoBy: "se7en", film: { year: 2012, directors: ["Kevin Carraway"] } },
  { id: "Q2035143", title: "WΔZ", about: "2007 British film", box: "film", alsoBy: "se7en", film: { year: 2007, directors: ["Tom Shankland"] } },
  // Wikidata takes this one for a film.
  { id: "Q3225260", title: "The Godfather (film series)", about: "1972–1990 film series directed by Francis Ford Coppola", box: "film", film: { year: 1972, directors: ["Francis Ford Coppola"] } },
  { id: "Q47703", title: "The Godfather", about: "1972 film by Francis Ford Coppola", box: "film", film: { year: 1972, directors: ["Francis Ford Coppola"] } },
  { id: "Q5359853", title: "Elf Bowling", about: "1998 bowling video game", box: "film" },
  { id: "Q949879", title: "Elf (film)", about: "2003 film by Jon Favreau", box: "film", film: { year: 2003, directors: ["Jon Favreau"] } },
  { id: "Q58814632", title: "Free Solo", about: "2018 film by Jimmy Chin and Elizabeth Chai Vasarhelyi", box: "film", film: { year: 2018, directors: ["Elizabeth Chai Vasarhelyi", "Jimmy Chin"] } },
  { id: "Q155653", title: "Spirited Away", about: "2001 film by Hayao Miyazaki", box: "film", film: { year: 2001, directors: ["Hayao Miyazaki"] } },
  { id: "Q1968656", title: "Casper: A Spirited Beginning", about: "1997 American film", box: "film", alsoBy: "away", film: { year: 1997, directors: ["Sean McNamara"] } },
  { id: "Q1428920", title: "Her", about: "Topics referred to by the same term" },
  { id: "Q105581367", title: "Her (score)", about: "2021 film score by Arcade Fire and Owen Pallett" },
  { id: "Q788822", title: "Her (2013 film)", about: "2013 film by Spike Jonze", box: "film", buried: true, film: { year: 2013, directors: ["Spike Jonze"] } },
  { id: "Q478780", title: "Talk to Her", about: "2002 film by Pedro Almodóvar", box: "film", film: { year: 2002, directors: ["Pedro Almodóvar"] } },
  { id: "Q482652", title: "Away from Her", about: "2006 film by Sarah Polley", box: "film", film: { year: 2006, directors: ["Sarah Polley"] } },
  { id: "Q115676286", title: "Knives Out (film series)", about: "Mystery film series", box: "film" },
  { id: "Q57982486", title: "Knives Out", about: "2019 film by Rian Johnson", box: "film", alsoBy: "2", slips: ["knives out 2"], film: { year: 2019, directors: ["Rian Johnson"] } },
  { id: "Q84712797", title: "Glass Onion: A Knives Out Mystery", about: "2022 film by Rian Johnson", box: "film", alsoBy: "2", names: ["Knives Out 2"], film: { year: 2022, directors: ["Rian Johnson"] } },
  { id: "Q13417189", title: "Interstellar (film)", about: "2014 film by Christopher Nolan", box: "film", slips: ["interstelar"], film: { year: 2014, directors: ["Christopher Nolan"] } },
  { id: "Q909749", title: "The Thing (2011 film)", about: "Film by Matthijs van Heijningen Jr.", box: "film", film: { year: 2011, directors: ["Matthijs van Heijningen Jr."] } },
  { id: "Q210756", title: "The Thing (1982 film)", about: "1982 film directed by John Carpenter", box: "film", famous: true, film: { year: 1982, directors: ["John Carpenter"] } },
  { id: "Q18577489", title: 'The "Teddy" Bears', about: "1907 American film", box: "film", film: { year: 1907, directors: ["Edwin S. Porter"] } },
  { id: "Q23733", title: "Seinfeld", about: "American television sitcom (1989–1998)", box: "television" },
  { id: "Q62721520", title: "1917 (2019 film)", about: "British war film directed by Sam Mendes", box: "film", film: { year: 2019, directors: ["Sam Mendes"] } },
  { id: "Q1753597", title: "Cleopatra (1917 film)", about: "1917 film by J. Gordon Edwards", box: "film", film: { year: 1917, directors: ["J. Gordon Edwards"] } },
  { id: "Q1393337", title: "A Charlie Brown Christmas", about: "1965 Peanuts animated television special", box: "television", names: ["Charlie Brown Christmas"], film: { year: 1965, directors: ["Bill Melendez"] } },
  { id: "Q5084596", title: "Charlie Brown's All Stars!", about: "1966 Peanuts animated television special", box: "television", alsoBy: "a brown christmas", film: { year: 1966, directors: ["Bill Melendez"] } },
  { id: "Q53115", title: "High School Musical 3: Senior Year", about: "2008 American film", box: "film", film: { year: 2008, directors: ["Kenny Ortega"] } },
  { id: "Q53110", title: "High School Musical", about: "2006 American musical TV movie", box: "television", film: { year: 2006, directors: ["Kenny Ortega"] } },
  { id: "Q61816815", title: "High School Musical: The Musical: The Series", about: "2019 American mockumentary television series", box: "television" },
  { id: "Q5935931", title: "Hull High", box: "television", alsoBy: "school musical" },
];

/** Both of Wikipedia's searches at once, besides what is looked for. */
const ASKED_THIS_WAY = {
  action: "query",
  format: "json",
  formatversion: "2",
  generator: "prefixsearch",
  gpslimit: "50",
  gpsnamespace: "0",
  redirects: "1",
  prop: "pageprops|description|templates",
  ppprop: "wikibase_item",
  tltemplates: "Template:Infobox film|Template:Infobox television",
  tllimit: "max",
  list: "search",
  srlimit: "10",
  srnamespace: "0",
  srprop: "",
  srinfo: "",
};

const words = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const hasAll = (text: string, wanted: string[]) => {
  const has = new Set(words(text));
  return wanted.every((word) => has.has(word));
};

export async function startFakeCatalogs(port = 0) {
  /** Every address asked for, in order. */
  const seen: { path: string; agent: string; at: number }[] = [];
  const state = {
    /** Open Library gives up on a search in everything. It really does, on the commonest words. */
    tired: false,
    down: false,
    garbled: false,
    /** Wikidata has nothing to say. */
    withoutFacts: false,
    /** Asks everybody for a break of so many seconds. */
    busyFor: null as number | null,
    /** What Wikipedia has against a question. It says so with a status that means all is well. */
    refuses: null as string | null,
    /** Hands every picture on to this address. */
    picturesFrom: null as string | null,
    /** What pictures are, when not a JPEG. */
    pictures: null as Buffer | null,
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://catalogs");
    seen.push({ path: `${url.pathname}${url.search}`, agent: req.headers["user-agent"] ?? "", at: Date.now() });
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    };
    if (state.down) return send(503, { detail: "Search is temporarily unavailable. Please try again shortly." });
    if (state.busyFor !== null) return res.writeHead(429, { "content-type": "application/json", "retry-after": String(state.busyFor) }).end("{}");

    if (url.pathname === "/search.json") {
      if (state.garbled) return send(200, { surprise: true });
      const question = url.searchParams.get("q") ?? "";
      const byTitle = /^alternative_title:\(([^()":*?~^[\]{}\\/+-]+)\)$/.exec(question)?.[1];
      // Its real search reads signs as commands and refuses what makes no sense.
      if (!byTitle && /[()":*?~^[\]{}\\/]|\b(AND|OR|NOT)\b/.test(question)) return send(422, { detail: "bad query" });
      if (!byTitle && state.tired) return send(503, { detail: "Search is temporarily unavailable. Please try again shortly." });
      const wanted = words(byTitle ?? question);
      const found = BOOKS.filter((book) => hasAll([book.title, book.english?.title ?? "", ...(byTitle ? [] : book.authors.map(([name]) => name))].join(" "), wanted));
      return send(200, {
        numFound: found.length,
        docs: found.map((book) => ({
          key: `/works/${book.id}`,
          title: book.title,
          ...(book.authors.length > 0 ? { author_name: book.authors.map(([name]) => name), author_key: book.authors.map(([, key]) => key) } : {}),
          ...(book.year ? { first_publish_year: book.year } : {}),
          ...(book.cover ? { cover_i: book.cover } : {}),
          editions: { numFound: 1, docs: [{ title: book.english?.title ?? book.title, ...(book.english?.cover ? { cover_i: book.english.cover } : {}) }] },
        })),
      });
    }
    const author = /^\/authors\/(OL\d+A)\.json$/.exec(url.pathname)?.[1];
    if (author) return AUTHORS[author] ? send(200, AUTHORS[author]) : send(404, { error: "notfound" });

    if (url.pathname === "/search/shows") {
      if (state.garbled) return send(200, { surprise: true });
      const wanted = words(url.searchParams.get("q") ?? "");
      return send(200, SHOWS.filter((show) => hasAll(show.name, wanted)).map((show, index) => ({ score: 1 - index / 10, show })));
    }

    if (url.pathname === "/w/api.php") {
      if (state.garbled) return send(200, { surprise: true });
      if (state.refuses) return res.writeHead(200, { "content-type": "application/json", "mediawiki-api-error": state.refuses }).end(JSON.stringify({ error: { code: state.refuses } }));
      const { gpssearch = "", srsearch = "", ...rest } = Object.fromEntries(url.searchParams);
      const [, start = ""] = /^(.+) \($/.exec(gpssearch) ?? [];
      const [, question = ""] = /^(.+) hastemplate:"Infobox film"$/.exec(srsearch) ?? [];
      // It answers in other shapes when it is asked in other ways, and takes signs for commands.
      if (!isDeepStrictEqual(rest, ASKED_THIS_WAY) || start !== question || !/^[\p{L}\p{M}\p{N}'’ ]+$/u.test(question)) return send(200, { error: { code: "badvalue" } });

      // By title: what is called that with something in brackets, then whatever else begins with it.
      const wanted = words(start).join(" ");
      const leads = (one: FakeArticle) => [one.title, ...(one.names ?? [])].map((name) => ({ name, bare: words(name.replace(/ \([^()]*\)$/, "")).join(" ") }));
      const brackets = (one: FakeArticle) => leads(one).some(({ name, bare }) => bare === wanted && name.endsWith(")")) || one.slips?.includes(wanted);
      const begins = (one: FakeArticle) => leads(one).some(({ bare }) => bare.startsWith(wanted));
      const known = ARTICLES.toSorted((a, b) => Number(b.famous ?? false) - Number(a.famous ?? false));
      const titled = [...known.filter(brackets), ...known.filter((one) => !brackets(one) && begins(one))];
      const redirects = titled.flatMap((one) => leads(one).slice(1).flatMap(({ name, bare }) => (bare.startsWith(wanted) ? [{ index: titled.indexOf(one) + 1, from: name, to: one.title }] : [])));
      const pages = titled.map((one, rank) => ({
        pageid: 1000 + rank,
        ns: 0,
        title: one.title,
        index: rank + 1,
        pageprops: { wikibase_item: one.id },
        ...(one.about ? { description: one.about, descriptionsource: "local" } : {}),
        ...(one.box ? { templates: [{ ns: 10, title: `Template:Infobox ${one.box}` }] } : {}),
      }));
      const spoken = ARTICLES.filter((one) => one.box === "film" && !one.buried && hasAll(`${one.title} ${one.about ?? ""} ${one.alsoBy ?? ""}`, words(question))).slice(0, 10);
      // The pages come by their number, and not by how well they fit.
      return send(200, {
        batchcomplete: true,
        query: { ...(redirects.length > 0 ? { redirects } : {}), ...(pages.length > 0 ? { pages: pages.reverse() } : {}), search: spoken.map(({ title }, rank) => ({ ns: 0, title, pageid: 2000 + rank })) },
      });
    }
    if (url.pathname === "/sparql") {
      if (state.withoutFacts) return send(500, { error: "Query timeout limit reached" });
      const query = url.searchParams.get("query") ?? "";
      const ids = /VALUES \?film \{ ((?:wd:Q\d+ )+)\}/.exec(query)?.[1]?.trim().split(" ").map((id) => id.slice("wd:".length)) ?? [];
      const titles = [.../VALUES \?title \{ ((?:"(?:[^"\\]|\\.)*"@en )+)\}/.exec(query)?.[1]?.matchAll(/("(?:[^"\\]|\\.)*")@en/g) ?? []].map(([, title = ""]) => JSON.parse(title) as string);
      if (ids.length + titles.length === 0 || url.searchParams.get("format") !== "json" || !query.includes("?film wdt:P31/wdt:P279* ?kind")) return send(400, { error: "malformed query" });
      const bindings = ARTICLES.filter(({ id, title }) => ids.includes(id) || titles.includes(title)).flatMap(({ id, title, about, film }) =>
        (film ? (film.directors.length > 0 ? film.directors : [null]) : []).map((name) => ({
          film: { type: "uri", value: `http://www.wikidata.org/entity/${id}` },
          ...(titles.includes(title) ? { title: { type: "literal", "xml:lang": "en", value: title } } : {}),
          ...(about ? { line: { type: "literal", "xml:lang": "en", value: about } } : {}),
          ...(film?.year ? { year: { type: "literal", datatype: "http://www.w3.org/2001/XMLSchema#integer", value: String(film.year) } } : {}),
          ...(name === null ? {} : { name: { type: "literal", value: name } }),
        })),
      );
      return send(200, { head: { vars: ["film", "title", "line", "year", "name"] }, results: { bindings } });
    }

    const cover = /^\/b\/id\/(\d+)-([SML])\.jpg$/.exec(url.pathname) ?? /^\/uploads\/images\/(medium_portrait)\/(\d+\/\d+)\.jpg$/.exec(url.pathname);
    if (cover) {
      if (state.picturesFrom) return res.writeHead(302, { location: state.picturesFrom }).end();
      const known = JSON.stringify([BOOKS, SHOWS]);
      if (!known.includes(cover[1] === "medium_portrait" ? `${cover[2]}` : `${cover[1]}`)) return send(404, {});
      res.writeHead(200, { "content-type": "image/jpeg" }).end(state.pictures ?? picture(url.pathname));
      return;
    }
    send(404, { error: "notfound" });
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    seen,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export type FakeCatalogs = Awaited<ReturnType<typeof startFakeCatalogs>>;

/** A plain cover, 96 by 144, in a colour of its own, so that two can be told apart on screen. */
export function picture(seed: string): Buffer {
  const [across, down] = [12, 18];
  const segment = (marker: number, body: number[]) => [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body];
  // Nothing but flat squares, so each is one number: how far its brightness or tint is from the middle.
  const levels = [...createHash("sha256").update(seed).digest().subarray(0, 3)].map((byte) => Math.round((byte - 128) * 0.7));
  let bits = "";
  const add = (value: number) => {
    const length = value === 0 ? 0 : Math.floor(Math.log2(Math.abs(value))) + 1;
    bits += length.toString(2).padStart(4, "0");
    if (length > 0) bits += (value > 0 ? value : value + 2 ** length - 1).toString(2).padStart(length, "0");
    bits += "0";
  };
  // Only the first square says its number. Every other is the same as the one before it.
  for (const level of levels) add(level);
  for (let square = 1; square < across * down; square++) for (let part = 0; part < 3; part++) add(0);
  bits = bits.padEnd(Math.ceil(bits.length / 8) * 8, "1");
  const data = (bits.match(/.{8}/g) ?? []).flatMap((byte) => (byte === "11111111" ? [0xff, 0] : [Number.parseInt(byte, 2)]));
  return Buffer.from([
    0xff, 0xd8,
    ...segment(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...segment(0xdb, [0, ...Array.from({ length: 64 }, () => 8)]),
    ...segment(0xc0, [8, 0, down * 8, 0, across * 8, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0]),
    ...segment(0xc4, [0, 0, 0, 0, 12, ...Array.from({ length: 12 }, () => 0), ...Array.from({ length: 12 }, (_, length) => length)]),
    ...segment(0xc4, [0x10, 1, ...Array.from({ length: 15 }, () => 0), 0]),
    ...segment(0xda, [3, 1, 0, 2, 0, 3, 0, 0, 63, 0]),
    ...data,
    0xff, 0xd9,
  ]);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const catalogs = await startFakeCatalogs(Number(process.argv[2] ?? 8798));
  console.log(`stand-in catalogs on ${catalogs.url}`);
}
