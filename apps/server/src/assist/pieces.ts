import type { ExtractedLink } from "@forget-me-not/schema";
import { norm, SMALL, words } from "./match.ts";
import { sentencesOf } from "./oldNoteRules.ts";
import { isNearly } from "./reply.ts";

/**
 * Cuts a long note into the things it tells of. A model says what those are and
 * which words of the note each begins with, and everything else is up to rules:
 * where those words stand, and where to cut so that no sentence is torn apart.
 * Somebody who talks into their phone says a whole day in one sentence, and then
 * it is cut where they went on with "and then".
 */

interface Token {
  word: string;
  start: number;
}

/** The words of a text with where each of them begins. */
function tokensOf(text: string): Token[] {
  return [...text.matchAll(/[\p{L}\p{N}]+(?:['’]\p{L}+)*/gu)].flatMap(({ 0: found, index }) => words(found).slice(0, 1).map((word) => ({ word, start: index })));
}

/**
 * Where in a text some words stand that were copied from it. A small model
 * leaves one out or changes one now and then, so the longest run of them counts.
 * Null when hardly any of them are there in a row.
 */
export function whereSaid(text: string, copied: string): number | null {
  const [its, wanted] = [tokensOf(text), tokensOf(copied).map(({ word }) => word)];
  let best = { count: 0, start: 0 };
  for (let from = 0; from < Math.max(1, wanted.length - 1); from++) {
    for (let at = 0; at < its.length; at++) {
      let count = 0;
      while (from + count < wanted.length && its[at + count]?.word === wanted[from + count]) count++;
      if (count > best.count) best = { count, start: its[at]?.start ?? 0 };
    }
  }
  return best.count >= Math.min(3, wanted.length) && best.count > 0 ? best.start : null;
}

/** Every place where a name stands in a text, or its last or first word where all of it stands nowhere. */
export function placesOf(text: string, name: string): number[] {
  const its = tokensOf(text);
  const runs = (wanted: readonly string[]) => (wanted.length === 0 ? [] : its.filter((_, at) => wanted.every((word, more) => its[at + more]?.word === word)).map(({ start }) => start));
  const all = words(name);
  for (const wanted of [all, all.slice(-1), all.slice(0, 1)]) {
    const found = runs(wanted);
    if (found.length > 0) return found;
  }
  return [];
}

/** Each sentence with where it begins and ends. */
export function sentencesIn(text: string): { start: number; end: number }[] {
  let from = 0;
  return sentencesOf(text).map((sentence) => {
    const start = text.indexOf(sentence, from);
    from = start + sentence.length;
    return { start, end: from };
  });
}

/** What leads up to the next thing somebody tells: "and then", "oh and", "so anyway". */
const LEADS_ON = /(?:(?<![\p{L}\p{N}'’])(?:and|then|so|oh|also|but|anyway|anyways|um|uh|okay|ok|well|yeah|now|plus|after(?:wards| that)?|later|today|tonight|this (?:morning|afternoon|evening)|in the (?:morning|afternoon|evening)|&)[,\s]+)+$/iu;
/** So much of a sentence may stand before the words that something begins with, and it is still one with them. */
const RUN_UP = 12;

/**
 * Where to cut a text so that each thing gets its own part, going by where the
 * first words of each stand. At the beginning of the sentence, or in the middle
 * of one that has two things in it or never ends.
 */
export function cutsFor(text: string, starts: readonly number[]): number[] {
  const sentences = sentencesIn(text);
  const sorted = [...new Set(starts)].sort((a, b) => a - b);
  return sorted.map((at, index) => {
    if (index === 0) return 0;
    const start = sentences.findLast((sentence) => sentence.start <= at)?.start ?? 0;
    const before = sorted[index - 1] ?? 0;
    if (start > before && tokensOf(text.slice(start, at)).length <= RUN_UP) return start;
    return at - (LEADS_ON.exec(text.slice(0, at))?.[0].length ?? 0);
  });
}

/** The parts of a text between the cuts. Put together again they are all of it. */
export const cutAt = (text: string, cuts: readonly number[]): string[] => cuts.map((cut, at) => text.slice(cut, cuts[at + 1] ?? text.length).trim());

/** Where the piece of a sentence begins that has this place in it: after the last comma or "and", and not too far back. */
function clauseAt(text: string, at: number): number {
  const start = sentencesIn(text).findLast((sentence) => sentence.start <= at)?.start ?? 0;
  const before = text.slice(start, at);
  const breaks = [...before.matchAll(/[,;:–—(]\s+|(?<![\p{L}\p{N}'’])(?:and|then|so|oh|but|because|while|when|anyway|also)\s+/giu)].map(({ 0: found, index }) => start + index + found.length);
  const last = breaks.at(-1) ?? start;
  return tokensOf(text.slice(last, at)).length <= RUN_UP ? last : at;
}

// ---------------------------------------------------------------------------
// Which piece everything belongs to
// ---------------------------------------------------------------------------

/** An entry of the reading, with what of it was that day. */
export interface ReadEntry {
  title: string;
  links: ExtractedLink[];
}

/** One of the main things of the day, with where its words stand. */
export interface Begun {
  title: string;
  start: number;
}

export interface Piece {
  title: string;
  words: string;
  links: ExtractedLink[];
  /** The entries of the reading that are in it, by where they stand among them, and those of them that are this very thing. */
  of: number[];
  same: number[];
}

/**
 * Pieces that turned out to be about one and the same thing, put together
 * again. `groups` say which, by where they stand, each piece in one at most.
 * They are called what the one with the lowest `rank` is, or else the first.
 */
export function joinPieces(pieces: readonly Piece[], groups: readonly (readonly number[])[], rank: (piece: Piece) => number): Piece[] {
  return pieces.flatMap((piece, at) => {
    const group = [...(groups.find((one) => one.includes(at)) ?? [at])].sort((a, b) => a - b);
    if (group[0] !== at) return [];
    if (group.length === 1) return [piece];
    const its = group.flatMap((one) => pieces[one] ?? []);
    const links = its.flatMap((one) => one.links);
    return [
      {
        title: its.reduce((best, one) => (rank(one) < rank(best) ? one : best), piece).title,
        // What stood between them is told elsewhere, so there they begin anew.
        words: group.reduce((text, one, index) => `${text}${index === 0 ? "" : group[index - 1] === one - 1 ? " " : "\n"}${pieces[one]?.words ?? ""}`, "").trim(),
        links: links.filter((link, index) => links.findIndex((other) => other.role === link.role && norm(other.name) === norm(link.name)) === index),
        of: its.flatMap((one) => one.of),
        same: its.flatMap((one) => one.same),
      },
    ];
  });
}

const sentenceAt = (text: string, at: number) => sentencesIn(text).findLast((sentence) => sentence.start <= at) ?? { start: 0, end: text.length };
const THEN = /\b(?:then|after(?:wards| that)|later)\b/i;
/** Two places in one short sentence: "Worked from home, with Joni Mitchell's Blue on repeat", and not "worked from home, and then listened to Blue in the bath". */
const isBeside = (text: string, one: number, other: number) => {
  const { start, end } = sentenceAt(text, one);
  return other >= start && other < end && tokensOf(text.slice(start, end)).length <= 25 && !THEN.test(text.slice(Math.min(one, other), Math.max(one, other)));
};

/** Words that say little about what something was. */
const LITTLE = new Set([...SMALL, "home", "work", "time", "new", "old", "long", "short", "first", "last", "good", "great", "little", "made", "got", "took", "did", "ate", "drank", "watched", "read", "listened", "played", "saw", "visited", "finished", "started", "all", "day", "today"]);
const telling = (text: string) => [...new Set(words(text))].filter((word) => word.length > 2 && !LITTLE.has(word));
/** "Hiked" and "hike", "painting" and "painted", "celebrated" and "celebration", with a slip of the pen. "Call" and "hall" are two words, and so are "car" and "Carol". */
const isSameWord = (one: string, other: string) => {
  const stem = (word: string) => word.replace(/(?:ies|ing|ed|ers?|es|[sey])$/, "").replace(/(\p{L})\1$/u, "$1");
  return one === other || (stem(one).length > 2 && stem(one) === stem(other)) || (one[0] === other[0] && Math.min(one.length, other.length) >= 5 && (one.slice(0, 5) === other.slice(0, 5) || isNearly(one, other)));
};
const share = (some: readonly string[], others: readonly string[]) => some.some((word) => others.some((other) => isSameWord(word, other)));

/** Whether two headings speak of the same thing: "Signed the lease" and "Celebrated the new lease". */
export const isSameHeading = (one: string, other: string) => share(telling(one), telling(other));
/** Which of some headings speaks of the same thing as this one, by how much they have in common. -1 when none does. */
export function headingOf(title: string, headings: readonly string[]): number {
  const common = headings.map((heading) => (norm(heading) === norm(title) ? Infinity : telling(title).filter((word) => share([word], telling(heading))).length));
  const most = Math.max(0, ...common);
  return most === 0 ? -1 : common.indexOf(most);
}

/** How many entries a note may come to. One of two hundred words can well tell of six things, one of fifty does not. */
const mostOf = (text: string) => Math.max(3, Math.min(8, Math.ceil(text.split(/\s+/).length / 40)));

/**
 * Puts together what a long note comes to: the main things of the day, whatever
 * the reading has that is none of them, and which words, people and dishes go
 * with each. Everything goes by where it stands in the note. `more` are links
 * that belong to no entry of the reading.
 */
export function arrange(text: string, things: readonly Begun[], entries: readonly ReadEntry[], more: readonly ExtractedLink[] = []): Piece[] {
  interface Anchor extends Begun {
    /** The entries that are in it, and those of them that are this very thing. */
    of: number[];
    same: number[];
  }
  let anchors: Anchor[] = [];
  for (const { title, start } of [...things].sort((a, b) => a.start - b.start)) {
    // "Signed the lease", "Celebrated the new lease".
    if (anchors.some((other) => other.start === start || share(telling(other.title), telling(title)))) continue;
    anchors.push({ title, start, of: [], same: [] });
  }
  const cuts = () => cutsFor(text, anchors.map(({ start }) => start));
  const within = (place: number) => Math.max(0, cuts().findLastIndex((cut) => cut <= place));
  const places = (link: ExtractedLink) => placesOf(text, link.name);

  const isCalledAfter = ({ title }: Begun, { name }: ExtractedLink) => telling(name).length > 0 && telling(name).every((word) => telling(title).includes(word));

  // Each entry of the reading is one of the main things, or stands by itself.
  const homes = new Map<number, Anchor>();
  const extra: Anchor[] = [];
  entries.forEach((entry, at) => {
    const found = entry.links.flatMap((link) => places(link).slice(0, 1)).sort((a, b) => a - b);
    const start = found[0] ?? whereSaid(text, entry.title);
    if (start === null || start === undefined) return;
    const its = telling([entry.title, ...entry.links.map(({ name }) => name)].join(" "));
    const around = anchors.length > 0 ? [...new Set(found.flatMap((place) => [within(place), within(sentenceAt(text, place).end - 1)]))].flatMap((one) => anchors[one] ?? []) : [];
    // "Read ninety pages of The Goldfinch. I stopped because …": called after the book, and begun one sentence too late.
    const called = anchors.find((anchor) => entry.links.some((link) => isCalledAfter(anchor, link)));
    const same = around.find((anchor) => share(its, telling(anchor.title))) ?? around.find((anchor) => isBeside(text, anchor.start, start)) ?? called;
    if (same) {
      same.of.push(at);
      same.same.push(at);
      homes.set(at, same);
      const from = same === called ? Math.min(...entry.links.filter((link) => isCalledAfter(same, link)).flatMap((link) => places(link).slice(0, 1))) : Infinity;
      if (from < same.start && !anchors.some((other) => other !== same && other.start >= from && other.start < same.start)) same.start = clauseAt(text, from);
      return;
    }
    const own: Anchor = { title: entry.title, start: clauseAt(text, start), of: [at], same: [at] };
    extra.push(own);
    homes.set(at, own);
  });
  anchors = [...anchors, ...extra].sort((a, b) => a.start - b.start);
  // Two that begin at the same words are one.
  anchors = anchors.filter((anchor, at) => {
    const twin = anchors.slice(0, at).find((other) => other.start === anchor.start);
    if (!twin) return true;
    twin.of.push(...anchor.of);
    twin.same.push(...anchor.same);
    for (const one of anchor.of) homes.set(one, twin);
    return false;
  });
  if (anchors.length === 0) return [{ title: "", words: text.trim(), links: [...entries.flatMap(({ links }) => links), ...more], of: entries.map((_, at) => at), same: [] }];

  const linksOf = () => {
    const all = anchors.map((): ExtractedLink[] => []);
    const put = (at: number, link: ExtractedLink) => {
      const its = all[at] ?? all[0];
      if (its && !its.some((other) => other.role === link.role && norm(other.name) === norm(link.name))) its.push(link);
    };
    entries.forEach((entry, at) => {
      const home = homes.get(at);
      const own = home ? anchors.indexOf(home) : -1;
      for (const link of entry.links) {
        const stands = [...new Set(places(link).map(within))];
        put(stands.length === 0 || stands.includes(own) ? Math.max(0, own) : (stands[0] ?? 0), link);
      }
    });
    for (const link of more) put(within(places(link)[0] ?? 0), link);
    return all;
  };

  // What nobody was at and little is said about goes with what was told before it.
  while (anchors.length > mostOf(text)) {
    const [all, parts] = [linksOf(), cutAt(text, cuts())];
    const least = anchors.map((_, at) => ({ at, weight: (all[at]?.length ?? 0) * 100 + (parts[at]?.length ?? 0) })).slice(1).sort((a, b) => a.weight - b.weight)[0];
    if (!least) break;
    const [gone] = anchors.splice(least.at, 1);
    const into = anchors[least.at - 1];
    for (const one of (into && gone?.of) ?? []) {
      into?.of.push(one);
      if (into) homes.set(one, into);
    }
  }

  const [all, parts] = [linksOf(), cutAt(text, cuts())];
  return anchors.map((anchor, at) => {
    const links = all[at] ?? [];
    // "Dinner at Centro with Rosemary" says more than "Dinner with a friend".
    const named = links.map(({ name }) => telling(name)).flat();
    const said = anchor.same.map((one) => entries[one]?.title ?? "").find((title) => share(telling(title), named));
    return { title: said || anchor.title, words: parts[at] ?? "", links, of: anchor.of, same: anchor.same };
  });
}
