import { createHash } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/**
 * A stand-in for the public catalogs titles are looked up in, Open Library and
 * TVmaze, with a few of their records cut down to what they really answered.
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

const words = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const hasAll = (text: string, wanted: string[]) => {
  const has = new Set(words(text));
  return wanted.every((word) => has.has(word));
};

export async function startFakeCatalogs(port = 0) {
  /** Every address asked for, in order. */
  const seen: { path: string; agent: string }[] = [];
  const state = {
    /** Open Library gives up on a search in everything. It really does, on the commonest words. */
    tired: false,
    down: false,
    garbled: false,
    /** Hands every picture on to this address. */
    picturesFrom: null as string | null,
    /** What pictures are, when not a JPEG. */
    pictures: null as Buffer | null,
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://catalogs");
    seen.push({ path: `${url.pathname}${url.search}`, agent: req.headers["user-agent"] ?? "" });
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    };
    if (state.down) return send(503, { detail: "Search is temporarily unavailable. Please try again shortly." });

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
