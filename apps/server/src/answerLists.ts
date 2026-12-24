import {
  type AnswerDTO,
  type FoundOnList,
  likelyWith,
  linesOf,
  type ListDTO,
  type ListItemDTO,
  type ListSuggests,
  type PlaceData,
  type TagDetailDTO,
  type TaggedDTO,
  taggedLine,
  type ThingHit,
  type ThingKind,
  type ThingSummary,
  UNKNOWN_DATE,
  type WorkData,
} from "@forget-me-not/schema";
import type { AskedLists } from "./assist/askedLists.ts";
import { words } from "./assist/match.ts";
import type { Asked } from "./assist/question.ts";
import type { Db } from "./db/client.ts";
import { getList, lineAsHit, listLists } from "./lists.ts";

/**
 * Answers a question about your lists, such as "what's on my reading list that
 * Sam recommended?". Which lists and what about them comes from
 * `assist/askedLists.ts`. This part looks it up, and no model is involved.
 */

/** How many to send along. The total says how many there are. */
const MOST_FOUND = 100;

const SHOWN = { person: "people", place: "places", dish: "dishes", work: "works" } as const;

/** A name in the question with whoever or whatever in the log goes by it. */
interface Named {
  name: string;
  kind: ThingKind;
  things: ThingSummary[];
}

interface Row extends FoundOnList {
  list: ListDTO;
  /** Set for an entry on a list that fills itself from a tag. */
  entry?: TaggedDTO;
}

/** One of the lines that an entry is on a list that fills itself. What it says for the details of the tag is its note. */
function asItem(entry: TaggedDTO, at: number, details: readonly TagDetailDTO[]): ListItemDTO {
  const { name, rest } = taggedLine(entry, details);
  const id = at === 0 ? entry.id : `${entry.id}/${at}`;
  return {
    id,
    line: name,
    thing: lineAsHit(id, name),
    data: {},
    tags: [],
    note: rest.join(" · ") || null,
    suggestedBy: null,
    // It is there since what it tells of happened. When that was not on a day that is known, nobody is told this.
    addedAt: new Date(entry.precision === "day" ? `${entry.date}T12:00:00Z` : 0).toISOString(),
    done: null,
    maybeDone: null,
    reaction: null,
    against: [],
  };
}

/** Whether it is the sort of thing they ask for. What nobody said the sort of counts as what its list is for. */
function isOfSort({ item: { thing, line, data }, list }: Row, sort: ListSuggests | null): boolean {
  if (!sort) return true;
  if (line !== null) {
    const { suggests } = list;
    return suggests?.kind === sort.kind && (!sort.medium || likelyWith(sort.medium).includes(suggests.medium ?? "other")) && (!sort.category || !suggests.category || suggests.category === sort.category);
  }
  if (sort.kind !== thing.kind) return false;
  if (sort.medium) {
    const { medium } = data as Partial<WorkData>;
    return medium ? medium === sort.medium : likelyWith(sort.medium).includes(list.suggests?.medium ?? "other");
  }
  const { category } = data as PlaceData;
  return !sort.category || !category || category === sort.category;
}

/** The words of everything a list says about something: its name, where it is, who made it, its tags and your note. */
function saying({ item: { thing, data, tags, note }, entry }: Row): string[] {
  const facts = Object.values(data).flat().filter((value) => typeof value === "string" || typeof value === "number");
  return words([thing.name, thing.place?.name, note, ...tags, ...facts, entry?.title, entry?.body].filter((part) => part !== null && part !== undefined).join(" "));
}

const says = (row: Row, wanted: readonly string[]) => {
  const said = saying(row);
  return wanted.every((word) => said.some((other) => other === word || (word.length > 3 && other.startsWith(word))));
};

/** Whether a date at whatever precision it is known lies in a span. */
export const isWithin = (date: string, from: string | null, to: string | null) => date !== UNKNOWN_DATE && (!from || date >= from.slice(0, date.length)) && (!to || date <= to.slice(0, date.length));

/** What the entries themselves can say better than a list of them: those with one of these tags, and with these words in them. */
export interface InTheLog {
  tags: string[];
  words: string[];
}

/** Null when the question may not have been about lists after all, and they have nothing that fits. */
export async function answerFromLists(db: Db, ownerId: string, asked: Asked, about: AskedLists, names: readonly Named[]): Promise<AnswerDTO | InTheLog | null> {
  const all = await listLists(db, ownerId);
  const meant = about.missing ? [] : all.filter((list) => (about.on.length === 0 || about.on.includes(list.name)) && (!about.done || list.ticksOff));
  // Nobody puts anything on a list that fills itself. When something was, and which restaurants were part of it, is in the entries.
  const tags = meant.flatMap(({ tag }) => tag ?? []);
  if (tags.length > 0 && tags.length === meant.length && (about.after === "when" || about.sort)) return { tags, words: about.words };
  const pages = await Promise.all(meant.map((list) => getList(db, ownerId, list.id)));
  const rows = pages.flatMap((page): Row[] => {
    if (!page) return [];
    const { items, tagged, ...list } = page;
    if (tagged) return tagged.items.flatMap((entry) => linesOf(entry).map((line, at) => ({ listId: list.id, list, item: asItem(line, at, tagged.details), entry: line, rank: null })));
    const ranked = items.filter((item) => !list.ticksOff || !item.done);
    return items.map((item) => ({ listId: list.id, list, item, rank: list.ranked && ranked.includes(item) ? ranked.indexOf(item) + 1 : null }));
  });

  // Whether, where, when and who are about the thing itself, done or not. So is what somebody suggested, unless it says otherwise.
  const wanted = about.done ?? (about.after === "what" && !about.by ? false : null);
  const isDone = ({ list, item }: Row) => list.ticksOff && item.done !== null;
  const timed = asked.from !== null || asked.to !== null ? about.done || about.added || meant.some(({ tag }) => tag !== null) : false;
  /** The date that a time in the question is about. Undefined when it has nothing to do with this list. */
  const when = ({ item, entry }: Row) => (entry ? entry.date : about.done ? (item.done?.date ?? "") : about.added ? item.addedAt.slice(0, 10) : undefined);
  const things = names.filter((name) => name.kind !== "person");
  const people = names.filter((name) => name.kind === "person");
  const among = (name: Named, ...its: (ThingSummary | null)[]) => its.some((one) => one !== null && name.things.some((thing) => thing.id === one.id));
  const inDetails = ({ entry }: Row) => (entry?.values ?? []).map(({ thing }) => thing);

  const fits = (looked: readonly string[]) =>
    rows.filter((row) => {
      const date = timed ? when(row) : undefined;
      return (
        (wanted === null || isDone(row) === wanted) &&
        (row.entry !== undefined || isOfSort(row, about.sort)) &&
        things.every((name) => among(name, row.item.thing, row.item.thing.place, ...inDetails(row))) &&
        says(row, looked) &&
        (date === undefined || isWithin(date, asked.from, asked.to))
      );
    });
  // A word that is said nowhere on the lists may be a way of speaking, so it is left out and that is said. A name counts always.
  const firm = about.words.filter((word) => about.unknown.some((name) => words(name).includes(word)));
  let looked = about.words;
  let fitting = fits(looked);
  if (fitting.length === 0 && about.sure && firm.length < looked.length) [looked, fitting] = [firm, fits(firm)];
  const from = (row: Row) => people.some((name) => among(name, row.item.suggestedBy, row.item.thing, ...inDetails(row)));
  // A name with no "recommended" can be who told you, someone the note speaks of, or whoever you want to go with, which no list knows.
  const theirs = people.length === 0 ? [] : fitting.filter((row) => from(row) || (!about.by && people.some((name) => says(row, words(name.name)))));
  const known = people.length > 0 && (about.by || theirs.length > 0);
  const suggested = about.by && about.after === "what" ? fitting.filter(({ item }) => item.suggestedBy !== null) : fitting;
  const fit = known ? theirs : suggested;
  if (fit.length === 0 && !about.sure) return null;

  // What was added or ticked off is asked about by time, the rest is in the order of the lists.
  const latest = ({ item }: Row) => (about.done ? (item.done?.date ?? "") : item.addedAt);
  const inOrder = about.done || about.added || about.after === "when" ? [...fit].sort((a, b) => latest(b).localeCompare(latest(a))) : fit;
  const { top } = about;
  const taken = top === null ? inOrder : meant.flatMap((list) => inOrder.filter((row) => row.listId === list.id).slice(0, top));
  const hits = [...new Map(taken.map(({ item }) => [item.thing.id, item.thing])).values()];
  const kinds = new Set<ThingKind>(hits.map(({ kind }) => kind));
  const [kind = about.sort?.kind ?? meant[0]?.suggests?.kind ?? "work"] = kinds;
  return {
    inShort: hits.length === 0 ? { type: "nothing" } : asked.want === "count" ? { type: "count", count: hits.length } : { type: "found" },
    asked: {
      want: asked.want === "count" ? "count" : "list",
      show: SHOWN[kind],
      did: "anything",
      workMedium: about.sort?.medium ?? null,
      reaction: null,
      progress: null,
      from: timed ? asked.from : null,
      to: timed ? asked.to : null,
      names: [
        ...[...things, ...(known ? people : [])].map(({ name, things: its }) => ({ name, things: its.map(({ id, kind, name }) => ({ id, kind, name })) })),
        ...about.unknown.map((name) => ({ name, things: [] })),
      ],
      words: looked.filter((word) => !firm.includes(word)),
      best: false,
    },
    entries: [],
    total: 0,
    things: hits.slice(0, MOST_FOUND) satisfies ThingHit[],
    thingTotal: hits.length,
    fromLists: {
      after: about.after,
      lists: meant,
      missing: about.missing,
      by: about.by,
      done: wanted,
      top,
      unsaid: fitting.length > 0 ? about.words.filter((word) => !looked.includes(word)) : [],
      found: taken.slice(0, MOST_FOUND).map(({ listId, rank, item }) => ({ listId, rank, item })),
      total: taken.length,
    },
  };
}
