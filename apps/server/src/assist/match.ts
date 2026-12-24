import { createHash } from "node:crypto";
import {
  type CheckedEntry,
  type CheckedLink,
  type ExtractedLink,
  type LinkDetail,
  type LinkRole,
  literally,
  type ProposalLinkDTO,
  type ThingKind,
  type WorkMedium,
} from "@forget-me-not/schema";
import { isSameTown } from "../connect/towns.ts";
import { type NamedThing, sameNameThings } from "../things.ts";
import { isShortName } from "./shortNames.ts";

/**
 * Matching the names a model wrote to the people, places, dishes and works in
 * the log. Nothing here is ever merged on its own: one clear match is put on
 * the suggestion for you to see, several produce a question, and none makes a
 * new thing, which only joins the log when you accept the suggestion.
 */

/** A thing in the log, with a few words that tell it apart from another of the same name. */
export interface KnownThing extends NamedThing {
  hint: string | null;
  /** The log knows where it is. Only ever true for a place. */
  located: boolean;
  /** Whether a work is a film, a book and so on, when the log says. */
  medium: WorkMedium | null;
  /** Whether a place is a whole town, when the log says what it is. */
  isTown?: boolean;
}

export { literally };

const WORK_ROLES: readonly LinkRole[] = ["watched", "read", "listened", "played"];

const LIKELY_MEDIUM: Partial<Record<LinkRole, WorkMedium>> = {
  watched: "movie",
  read: "book",
  listened: "album",
  played: "game",
};

const clean = (text: string) => text.replace(/\s+/g, " ").trim();
export const norm = (text: string) => clean(text).toLowerCase();
/** The words of a name, so that "Sam" fits "Sam Rivera" and "Joe's" fits "Joe's Diner", but "Sam" does not fit "Samantha". */
export function words(name: string): string[] {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/['’]s\b/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "" && word !== "the");
}

/** Words that do not tell one line about a day from another. */
export const SMALL = new Set([
  "a", "about", "after", "afterwards", "an", "and", "as", "at", "because", "before", "but", "by", "during", "for", "from", "had", "has", "have", "her",
  "him", "his", "i", "in", "into", "it", "its", "later", "me", "my", "of", "on", "or", "our", "out", "she", "he", "so", "some", "that", "their", "them",
  "then", "they", "this", "through", "to", "up", "us", "was", "we", "went", "were", "where", "which", "while", "who", "with",
  "morning", "afternoon", "evening", "night", "today", "tonight", "day",
]);

const within = (inner: string[], outer: string[]) => inner.length > 0 && inner.every((word) => outer.includes(word));

/** What is looked for by its name. */
export interface Wanted {
  kind: ThingKind;
  name: string;
  placeId: string | null;
  /** Whether the words around the name make them somebody everyone has heard of, or somebody the writer knows. Left out where nothing says. */
  isPublic?: boolean | undefined;
}

/** Whoever comes into question for a name that is only near theirs. An author goes by the last name: "Octavia" is somebody you know, and "Butler" may be either. */
function ofItsSort<T extends NamedThing>(near: T[], want: Wanted): T[] {
  if (want.kind !== "person") return near;
  const [famous, yours] = [near.filter(({ isPublic }) => isPublic), near.filter(({ isPublic }) => !isPublic)];
  if (want.isPublic) return famous;
  const wanted = words(want.name);
  return yours.length > 0 ? yours : famous.filter(({ name, aliases }) => [name, ...aliases].some((other) => wanted.includes(words(other).at(-1) ?? "")));
}

/**
 * Things that might be meant by a name without going by exactly that name: a
 * first name for a full one, a short name for a longer one, or the other way round.
 */
export function nearNames<T extends NamedThing>(mine: readonly T[], want: Wanted): T[] {
  const wanted = words(want.name);
  const near = mine.filter(
    (thing) =>
      thing.kind === want.kind &&
      (want.kind !== "dish" || thing.placeId === want.placeId) &&
      [thing.name, ...thing.aliases].some((name) => {
        const theirs = words(name);
        return within(wanted, theirs) || within(theirs, wanted);
      }),
  );
  return ofItsSort(near, want);
}

/** One letter more, less or other, or two in a long word: "Pria" for "Priya", "Severence" for "Severance". "Ben" is not "Bea". */
function isSlip(a: string, b: string): boolean {
  if (a === b || a[0] !== b[0]) return false;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < 3 || (short.length === 3 && long.length === 3)) return false;
  const allowed = short.length >= 6 ? 2 : 1;
  if (long.length - short.length > allowed) return false;
  let row = Array.from({ length: long.length + 1 }, (_, index) => index);
  for (let i = 1; i <= short.length; i++) {
    const next = [i];
    for (let j = 1; j <= long.length; j++) next.push(Math.min((row[j] ?? 0) + 1, (next[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + (short[i - 1] === long[j - 1] ? 0 : 1)));
    row = next;
  }
  return (row[long.length] ?? 9) <= allowed;
}

/** "Sam R." for "Sam Reyes": the first name, and how the last one begins. */
export function isShortFor(short: string, full: string): boolean {
  const [first, initial, more] = words(short);
  const theirs = words(full);
  return initial?.length === 1 && more === undefined && theirs.length > 1 && theirs[0] === first && theirs.at(-1)?.startsWith(initial) === true;
}

/** What a name that is not in the log may be a slip for, or short for. Someone may be called by the first name only. */
export function nearlyCalled<T extends NamedThing>(mine: readonly T[], want: Wanted): T[] {
  const said = words(want.name);
  if (said.length === 0) return [];
  const nearly = mine.filter(
    (thing) =>
      thing.kind === want.kind &&
      (want.kind !== "dish" || thing.placeId === want.placeId) &&
      [thing.name, ...thing.aliases].some((name) => {
        const theirs = words(name);
        if (want.kind === "person" ? said.length > theirs.length : said.length !== theirs.length) return false;
        return said.every((word, at) => word === theirs[at] || isSlip(word, theirs[at] ?? "") || (want.kind === "person" && at === 0 && isShortName(word, theirs[0] ?? "")));
      }),
  );
  // A slip in a first name is no author's either.
  return want.kind !== "person" ? nearly : nearly.filter(({ isPublic = false }) => isPublic === (want.isPublic ?? false) || (isPublic && !want.isPublic && said.length > 1));
}

export type Resolution<T extends NamedThing = KnownThing> =
  | { type: "known"; thing: T }
  /** Not in the log. `sameNameOk` is set when you said it is a different one from those of the same name. */
  | { type: "new"; sameNameOk: boolean }
  /** It could be any of these, so it has to be asked. */
  | { type: "unsure"; candidates: T[] };

/** The name a question about it is stored under. */
export function nameKey(want: Pick<Wanted, "kind" | "name" | "placeId">): string {
  return `${want.kind}|${norm(want.name)}|${want.placeId ?? ""}`;
}

/** `decided` is what you answered when this name was asked about: a thing's id, or "new". */
export function resolveName<T extends NamedThing>(
  mine: readonly T[],
  want: Wanted,
  decided: string | undefined,
): Resolution<T> {
  if (decided === "new") return { type: "new", sameNameOk: true };
  if (decided !== undefined) {
    const picked = mine.find((thing) => thing.id === decided && thing.kind === want.kind);
    if (picked) return { type: "known", thing: picked };
  }
  const called = sameNameThings(mine, want);
  // "Adele" on the radio is not your aunt Adele, unless you say so.
  const fitting = want.kind === "person" && want.isPublic !== undefined ? called.filter(({ isPublic = false }) => isPublic === want.isPublic) : called;
  const isOther = called.length > 0 && fitting.length === 0 && words(want.name).length < 2;
  const exact = fitting.length > 0 ? fitting : called;
  if (exact.length === 1 && exact[0] && !isOther) return { type: "known", thing: exact[0] };
  if (exact.length > 0) return { type: "unsure", candidates: exact };
  const near = nearNames(mine, want);
  if (near.length === 1 && near[0]) return { type: "known", thing: near[0] };
  if (near.length > 1) return { type: "unsure", candidates: near };
  return { type: "new", sameNameOk: false };
}

/**
 * The id a new thing will have. It is worked out from the run and the name, so
 * it is the same every time the day is read and for every suggestion in the run
 * that mentions it. Accepting two suggestions that name the same new person
 * makes that person once.
 */
export function freshId(sessionId: string, key: string): string {
  const hex = createHash("sha256").update(`${sessionId}\n${key}`).digest("hex");
  const variant = ((Number.parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** One link on a suggestion, with what is needed to ask about it. */
export interface BuiltLink {
  link: ProposalLinkDTO;
  /** Its position in the entry as the model wrote it. */
  position: number;
  /** The name it was found by, and the key of a question about it. */
  said: string;
  key: string;
  /** Set when the name fits several things in the log and no answer has settled it. */
  candidates: KnownThing[] | null;
  /** None of those has quite that name. */
  nearly?: true;
  /** Somebody everyone has heard of. */
  isPublic?: true;
  /** Who they are to the writer, where the words say so: "my cousin". */
  relationship?: string;
  /** Who it is on the entry is the assistant's best guess: who else it may be, whether the name was only nearly theirs, and whether they are somebody made for that name (guess.ts). */
  guess?: { others: KnownThing[]; nearly?: true; fresh?: true };
  /** A whole town, and no place where a dinner was. */
  isTown?: true;
}

function kindOf(link: ExtractedLink, name: string, mine: readonly KnownThing[]): ThingKind | null {
  if (link.role === "at") return "place";
  if (link.role === "with") return "person";
  if (link.role === "ate" || link.role === "drank") return "dish";
  if (WORK_ROLES.includes(link.role)) return "work";
  if (link.kind) return link.kind;
  // A mention with no kind given: only usable when exactly one thing in the log goes by that name.
  const named = mine.filter((thing) => [thing.name, ...thing.aliases].some((other) => norm(other) === norm(name)));
  return named.length === 1 && named[0] ? named[0].kind : null;
}

function detailOf(link: ExtractedLink, extra: Partial<LinkDetail> | undefined): LinkDetail {
  const detail: LinkDetail = {};
  if (link.role === "with" && link.medium) detail.medium = link.medium;
  if (link.role !== "with" && link.role !== "mentioned" && link.reaction) detail.reaction = link.reaction;
  if (WORK_ROLES.includes(link.role)) {
    if (link.progress) detail.progress = link.progress;
    if (link.season !== null && Number.isInteger(link.season) && link.season > 0) detail.season = link.season;
    const episodes = link.episodes ? clean(link.episodes) : "";
    if (episodes) detail.episodes = episodes.slice(0, 60);
  }
  return { ...detail, ...extra };
}

/**
 * Turns the links of one proposed entry into links to things: ones in the log
 * where the name settles it, new ones otherwise. `decided` holds the answers
 * to "which one did you mean", and `extras` the answers that go on a link
 * (how you were with someone, how something was), by the link's position.
 */
export function buildLinks(
  sessionId: string,
  entry: CheckedEntry,
  mine: readonly KnownThing[],
  decided: Record<string, string>,
  extras: ReadonlyMap<number, Partial<LinkDetail>> = new Map(),
): BuiltLink[] {
  const built: BuiltLink[] = [];
  const taken = new Set<string>();

  function add(link: CheckedLink, position: number, placeId: string | null): void {
    const name = clean(link.name).slice(0, 200);
    if (!name) return;
    const kind = kindOf(link, name, mine);
    if (!kind) return;
    const isPerson = kind === "person";
    const want: Wanted = { kind, name, placeId: kind === "dish" ? placeId : null, ...(isPerson && link.role === "mentioned" ? { isPublic: link.isPublic ?? false } : {}) };
    const key = nameKey(want);
    // Denver is not the Denver Biscuit Company, however near the names are.
    const called = resolveName(link.isTown ? sameNameThings(mine, want) : mine, want, decided[key]);
    // "Back in New York" is the NYC there is already.
    const town = link.isTown && called.type === "new" && !called.sameNameOk ? mine.find((thing) => thing.isTown && isSameTown(thing.name, name)) : undefined;
    const resolution: Resolution = town ? { type: "known", thing: town } : called;
    const isTown = resolution.type === "known" ? (resolution.thing.isTown ?? link.isTown ?? false) : (link.isTown ?? false);
    const aboutThem = { ...(link.relationship ? { relationship: link.relationship } : {}), ...(link.isPublic ? { public: true } : {}) };
    const thing: ProposalLinkDTO["thing"] =
      resolution.type === "known"
        ? { id: resolution.thing.id, kind, name: resolution.thing.name }
        : {
            id: freshId(sessionId, key),
            kind,
            name,
            fresh: {
              data: kind === "work" ? { medium: link.workMedium ?? LIKELY_MEDIUM[link.role] ?? "other" } : isTown ? { category: "city" } : isPerson ? aboutThem : {},
              allowSameName: resolution.type === "new" && resolution.sameNameOk,
            },
          };
    const same = `${link.role}:${thing.id}`;
    if (taken.has(same)) return;
    taken.add(same);
    const result: BuiltLink = {
      link: { role: link.role, detail: detailOf(link, extras.get(position)), thing, ...(link.fromPhotos ? { fromPhotos: true as const } : {}), ...(link.fromCalendar ? { fromCalendar: true as const } : {}) },
      position,
      said: name,
      key,
      candidates: resolution.type === "unsure" ? resolution.candidates : null,
      ...(isTown ? { isTown: true as const } : {}),
      ...(isPerson && link.isPublic ? { isPublic: true as const } : {}),
      ...(isPerson && link.relationship ? { relationship: link.relationship } : {}),
    };
    built.push(result);
  }

  // The places first: a dish is its name together with its place, so the dishes need to know it.
  const isPlace = (link: CheckedLink) => link.role === "at";
  entry.links.forEach((link, position) => {
    if (isPlace(link)) add(link, position, null);
  });
  const placeId = placeIn(built)?.link.thing.id ?? null;
  entry.links.forEach((link, position) => {
    if (!isPlace(link)) add(link, position, placeId);
  });
  return built.sort((a, b) => a.position - b.position);
}

/** Where a dinner was: a place, and not the town around it. */
export const placeIn = (links: readonly BuiltLink[]): BuiltLink | undefined => links.find(({ link, isTown }) => link.role === "at" && !isTown);
