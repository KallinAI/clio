import { checkImport, type ImportLineError, type ParsedImport, parsePartialDate, type Reaction } from "@clio/schema";
import { readCsv } from "./csv.ts";

/**
 * Turns a Goodreads library export into records. Each book becomes a book, each
 * date you finished one an entry, and the shelves become lists and tags. A book
 * you read without a date goes on a list, because an entry has to say when.
 */

/** Without these it is another file. */
const NEEDED = ["Book Id", "Title", "Author", "Exclusive Shelf"] as const;

/** Goodreads says itself what its stars mean: "did not like it", "it was ok", "liked it", "really liked it", "it was amazing". */
const STARS: Record<number, Reaction> = { 1: "disliked", 2: "fine", 3: "liked", 4: "liked", 5: "loved" };

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

/** What was written on a web page, as plain text. */
const plain = (html: string) =>
  html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[a-z/][^>]*>/gi, "")
    .replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (whole, decimal?: string, hex?: string, name?: string) => {
      const code = decimal ? Number(decimal) : hex ? Number.parseInt(hex, 16) : null;
      if (code !== null) return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
      return ENTITIES[name?.toLowerCase() ?? ""] ?? whole;
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim();

const oneSpace = (text: string) => text.replace(/\s+/g, " ").trim();

/** "Dune (Dune, #1)" is Dune, the first of a series. */
const SERIES = /\s*\((?=[^()]*#)[^()]*\)$/;

/** How a book was read, from how it was bound. */
function formatOf(binding: string): string | undefined {
  if (/audio|audible|\bcd\b|\bmp3\b/i.test(binding)) return "audiobook";
  if (/kindle|ebook|e-book|nook|epub|digital/i.test(binding)) return "ebook";
  if (/hardcover|paperback|hardback|softcover|bound|leather|board book/i.test(binding)) return "print";
  return undefined;
}

/** "2019/05/14" as it is written here. Null when there is none, or nothing that is a date. */
function dateOf(text: string): string | null {
  const date = text.trim().replaceAll("/", "-");
  return parsePartialDate(date) ? date : null;
}

/** "did-not-finish" as the name of a list. */
const named = (shelf: string) => {
  const words = shelf.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const GAVE_UP = /^(dnf|did-?not-?finish(ed)?|abandoned|gave-?up|quit|unfinished)$/i;
const FAVORITES = /^(all-?time-?)?favou?rites?(-?books)?$/i;

const BOOKS = { kind: "work", medium: "book" };
/** The shelves everyone has. Whatever else someone made up to say where they are with a book becomes a list by its name. */
const LISTS: Record<string, { name: string; ticksOff?: true; ranked?: true }> = {
  "to-read": { name: "To read", ticksOff: true },
  "currently-reading": { name: "Reading now", ticksOff: true },
  /** Only the ones with no date to make an entry of. */
  read: { name: "Read, date unknown" },
  favorites: { name: "Favorite books", ranked: true },
};

interface OnShelf {
  item: Record<string, unknown>;
  /** Its place on the shelf, when the file says. */
  at: number | null;
  added: string;
}

/**
 * The order of a shelf, as it is there. A shelf nobody sorted has the oldest
 * first, and unless the order says what is best the newest goes on top here.
 */
function inOrder(shelf: OnShelf[], ranked: boolean): unknown[] {
  const newestFirst = shelf.toSorted((a, b) => (a.added < b.added ? 1 : a.added > b.added ? -1 : 0));
  const placed = shelf.every(({ at }) => at !== null) ? shelf.toSorted((a, b) => (a.at ?? 0) - (b.at ?? 0)) : null;
  const byHand = placed?.some(({ added }, index) => index > 0 && added < (placed[index - 1]?.added ?? ""));
  const sorted = placed ? (ranked || byHand ? placed : placed.toReversed()) : newestFirst;
  return sorted.map(({ item }) => item);
}

export function readGoodreads(text: string): ParsedImport {
  const [head, ...table] = readCsv(text);
  const columns = new Map((head?.values ?? []).map((name, index) => [name.trim(), index]));
  const missing = NEEDED.filter((name) => !columns.has(name));
  if (missing.length > 0) {
    return checkImport([{ line: 1, json: { type: "header", format: 1, source: "goodreads" } }], [{ line: 1, message: `This is not a Goodreads library export. It has no column called "${missing[0]}".` }]);
  }

  const errors: ImportLineError[] = [];
  const rows = table.flatMap(({ line, values }) => {
    const value = (column: string) => values[columns.get(column) ?? -1]?.trim() ?? "";
    const [id, title] = [value("Book Id"), oneSpace(value("Title"))];
    if (!id || !title) {
      errors.push({ line, message: "This row has no book in it" });
      return [];
    }
    const name = title.replace(SERIES, "") || title;
    return [{ line, value, id, title, name }];
  });

  // "Sapiens: A Brief History of Humankind" is what people call Sapiens. Several books that start alike are a series.
  const short = (name: string) => /^(.+?)\s*:\s/.exec(name)?.[1];
  const starts = Map.groupBy(rows, ({ name }) => short(name)?.toLowerCase());

  const out: { line: number; json: unknown }[] = [{ line: 1, json: { type: "header", format: 1, source: "goodreads" } }];
  const shelves = new Map<string, OnShelf[]>();
  const put = (shelf: string, book: OnShelf) => shelves.set(shelf, [...(shelves.get(shelf) ?? []), book]);

  for (const { line, value, id, title, name } of rows) {
    const thing = `book:${id}`;
    const main = short(name);
    const aliases = [...(main && starts.get(main.toLowerCase())?.length === 1 ? [main] : []), ...(title === name ? [] : [title])];
    const creators = [value("Author"), ...value("Additional Authors").split(",")].map(oneSpace).filter(Boolean).slice(0, 4);
    const year = Number(value("Original Publication Year") || value("Year Published"));
    const isbn13 = /\d{13}/.exec(value("ISBN13"))?.[0];

    const exclusive = value("Exclusive Shelf") || "read";
    // "to-read (#12), favorites (#3)"
    const places = new Map(value("Bookshelves with positions").split(",").flatMap((shelf) => {
      const [, its, at] = /^\s*(.+?)\s*\(#(\d+)\)\s*$/.exec(shelf) ?? [];
      return its && at ? [[its, Number(at)] as const] : [];
    }));
    const others = [...new Set(value("Bookshelves").split(",").map((shelf) => shelf.trim()).filter((shelf) => shelf && shelf !== exclusive && shelf !== "read"))];
    const favorites = others.filter((shelf) => FAVORITES.test(shelf));
    const tags = [...others.filter((shelf) => !FAVORITES.test(shelf)), ...(Number(value("Owned Copies")) > 0 && !others.includes("owned") ? ["owned"] : [])];

    out.push({
      line,
      json: {
        type: "thing",
        id: thing,
        kind: "work",
        name,
        ...(aliases.length > 0 ? { aliases } : {}),
        data: { medium: "book", ...(creators.length > 0 ? { creators } : {}), ...(Number.isInteger(year) && year !== 0 ? { year } : {}) },
        ids: { goodreads: id, ...(isbn13 ? { isbn13 } : {}) },
        ...(tags.length > 0 ? { tags } : {}),
      },
    });

    const stars = Number(value("My Rating"));
    const reaction = STARS[stars];
    const times = Number(value("Read Count"));
    const written = [plain(value("My Review")), plain(value("Private Notes"))];
    const added = dateOf(value("Date Added"));
    const at = (shelf: string) => ({ at: places.get(shelf) ?? null, added: added ?? "" });
    const item = { thing, ...(added?.length === 10 ? { added } : {}) };

    const finished = dateOf(value("Date Read"));
    if (finished) {
      const gaveUp = GAVE_UP.test(exclusive);
      const body = [reaction ? `${stars} of 5 stars.` : "", ...written, times > 1 ? `Read ${times} times by then.` : ""].filter(Boolean).join("\n\n");
      const format = formatOf(value("Binding"));
      out.push({
        line,
        json: {
          type: "entry",
          // With the date, so that reading it again is another entry the next time.
          id: `read:${id}:${finished}`,
          date: finished,
          title: `${gaveUp ? "Stopped reading" : "Read"} ${name}`,
          ...(body ? { body } : {}),
          links: [{ thing, role: "read", detail: { progress: gaveUp ? "abandoned" : "finished", ...(reaction ? { reaction } : {}), ...(format ? { format } : {}) } }],
        },
      });
    }
    // What you thought of a book that has no entry stays with it on the list.
    const thoughts = finished ? "" : [reaction ? `${stars} of 5 stars.` : "", ...written].filter(Boolean).join("\n\n");
    const told = { ...item, ...(thoughts ? { note: thoughts.slice(0, 2000).trim() } : {}), ...(reaction && !finished ? { reaction } : {}) };
    if (exclusive !== "read") put(exclusive, { item: told, ...at(exclusive) });
    else if (!finished) put("read", { item: told, ...at("read") });
    for (const shelf of favorites) put("favorites", { item: { ...item, ...(reaction ? { reaction } : {}) }, ...at(shelf) });
  }

  for (const [shelf, books] of shelves) {
    const list = LISTS[shelf] ?? { name: named(shelf) };
    out.push({ line: 1, json: { type: "list", id: `shelf:${shelf}`, ...list, suggests: BOOKS, items: inOrder(books, list.ranked ?? false) } });
  }
  return checkImport(out, errors);
}
