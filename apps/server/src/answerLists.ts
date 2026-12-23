import {
  type AnswerDTO,
  type FoundOnList,
  likelyWith,
  type ListDTO,
  type ListItemDTO,
  type ListSuggests,
  type PlaceData,
  type ThingHit,
  type ThingKind,
  type ThingSummary,
  type WorkData,
} from "@clio/schema";
import type { AskedLists } from "./assist/askedLists.ts";
import { words } from "./assist/match.ts";
import type { Asked } from "./assist/question.ts";
import type { Db } from "./db/client.ts";
import { getList, listLists } from "./lists.ts";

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
function saying({ thing, data, tags, note }: ListItemDTO): string[] {
  const facts = Object.values(data).flat().filter((value) => typeof value === "string" || typeof value === "number");
  return words([thing.name, thing.place?.name, note, ...tags, ...facts].filter((part) => part !== null && part !== undefined).join(" "));
}

const says = (item: ListItemDTO, wanted: readonly string[]) => {
  const said = saying(item);
  return wanted.every((word) => said.some((other) => other === word || (word.length > 3 && other.startsWith(word))));
};

/** Whether a date at whatever precision it is known lies in a span. */
const isWithin = (date: string, from: string | null, to: string | null) => (!from || date >= from.slice(0, date.length)) && (!to || date <= to.slice(0, date.length));

/** Null when the question may not have been about lists after all, and they have nothing that fits. */
export async function answerFromLists(db: Db, ownerId: string, asked: Asked, about: AskedLists, names: readonly Named[]): Promise<AnswerDTO | null> {
  const all = await listLists(db, ownerId);
  const meant = about.missing ? [] : all.filter((list) => (about.on.length === 0 || about.on.includes(list.name)) && (!about.done || list.ticksOff));
  const pages = await Promise.all(meant.map((list) => getList(db, ownerId, list.id)));
  const rows = pages.flatMap((page): Row[] => {
    if (!page) return [];
    const { items, ...list } = page;
    const ranked = items.filter((item) => !list.ticksOff || !item.done);
    return items.map((item) => ({ listId: list.id, list, item, rank: list.ranked && ranked.includes(item) ? ranked.indexOf(item) + 1 : null }));
  });

  // Whether, where, when and who are about the thing itself, done or not. So is what somebody suggested, unless it says otherwise.
  const wanted = about.done ?? (about.after === "what" && !about.by ? false : null);
  const isDone = ({ list, item }: Row) => list.ticksOff && item.done !== null;
  const when = asked.from || asked.to ? (about.done ? ({ item }: Row) => item.done?.date : about.added ? ({ item }: Row) => item.addedAt.slice(0, 10) : null) : null;
  const things = names.filter((name) => name.kind !== "person");
  const people = names.filter((name) => name.kind === "person");
  const among = (name: Named, ...its: (ThingSummary | null)[]) => its.some((one) => one !== null && name.things.some((thing) => thing.id === one.id));

  const fits = (looked: readonly string[]) =>
    rows.filter(
      (row) =>
        (wanted === null || isDone(row) === wanted) &&
        isOfSort(row, about.sort) &&
        things.every((name) => among(name, row.item.thing, row.item.thing.place)) &&
        says(row.item, looked) &&
        (!when || isWithin(when(row) ?? "", asked.from, asked.to)),
    );
  // A word that is said nowhere on the lists may be a way of speaking, so it is left out and that is said. A name counts always.
  const firm = about.words.filter((word) => about.unknown.some((name) => words(name).includes(word)));
  let looked = about.words;
  let fitting = fits(looked);
  if (fitting.length === 0 && about.sure && firm.length < looked.length) [looked, fitting] = [firm, fits(firm)];
  const from = ({ item }: Row) => people.some((name) => among(name, item.suggestedBy, item.thing));
  // A name with no "recommended" can be who told you, someone the note speaks of, or whoever you want to go with, which no list knows.
  const theirs = people.length === 0 ? [] : fitting.filter((row) => from(row) || (!about.by && people.some((name) => says(row.item, words(name.name)))));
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
      from: when ? asked.from : null,
      to: when ? asked.to : null,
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
