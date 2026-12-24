import { type DayNoteDTO, type EntryDTO, likelyWith, type ListDTO, type ListItemDTO, type ListSuggests, type PersonData, type PlaceData, type ThingKind, type WorkData } from "@forget-me-not/schema";
import { norm } from "./draftThing";
import { type Facet, groupFacets, hasAll, saysAll, type Trait } from "./facets";
import { KIND_HEADINGS, KIND_WORDS, listed, PLACE_WORDS, plural, WORK_MEDIUM_WORDS, workWord } from "./format";

/** What a list can be mostly for, as choices. */
export const SUGGEST_CHOICES: { label: string; suggests: ListSuggests | null }[] = [
  { label: "Anything", suggests: null },
  { label: "Films and shows", suggests: { kind: "work", medium: "movie" } },
  { label: "Books", suggests: { kind: "work", medium: "book" } },
  { label: "Music", suggests: { kind: "work", medium: "album" } },
  { label: "Games", suggests: { kind: "work", medium: "game" } },
  { label: "Restaurants", suggests: { kind: "place", category: "restaurant" } },
  { label: "Places", suggests: { kind: "place" } },
  { label: "Dishes", suggests: { kind: "dish" } },
  { label: "People", suggests: { kind: "person" } },
];

/** How many things are on a list, in a few words: "12 left", "8 things". */
export function howMany(list: ListDTO): string {
  if (list.count + list.done === 0) return "Empty";
  if (!list.ticksOff) return plural(list.count, "thing", "things");
  return list.count === 0 ? "All done" : `${list.count} left`;
}

/** What a new thing is taken to be on a list that is mostly for something. */
export function pickerFor(suggests: ListSuggests | null): { first?: ThingKind; likely?: ReturnType<typeof likelyWith>; startWith?: { word: string; data: Record<string, unknown> } } {
  if (!suggests) return {};
  const { kind, medium, category } = suggests;
  return {
    first: kind,
    likely: likelyWith(medium),
    ...(category ? { startWith: { word: PLACE_WORDS[category].toLowerCase(), data: { category } } } : {}),
  };
}

/** On these a few questions can find out where something goes. With things still to do, there is nothing to compare yet. */
export const ranksByAsking = ({ ranked, ticksOff }: { ranked: boolean; ticksOff: boolean }): boolean => ranked && !ticksOff;

/** The few facts that tell something on a list apart: "Book, 1965 · Frank Herbert", "at Joe's Diner", "Restaurant · Chicago". Null for plain words. */
export function aboutItem({ line, thing, data }: ListItemDTO): string | null {
  if (line !== null) return null;
  if (thing.kind === "work") {
    const { medium, year, creators } = data as WorkData;
    const what = workWord(medium);
    return [[`${what[0]?.toUpperCase() ?? ""}${what.slice(1)}`, year].filter(Boolean).join(", "), creators?.join(", ")].filter(Boolean).join(" · ");
  }
  if (thing.kind === "place") {
    const { category, city } = data as PlaceData;
    return [category ? PLACE_WORDS[category] : null, city].filter(Boolean).join(" · ") || "Place";
  }
  if (thing.kind === "dish") return thing.place ? `at ${thing.place.name}` : "Dish";
  const { relationship, public: isFamous } = data as PersonData;
  return relationship ?? (isFamous ? "Someone famous" : "Person");
}

/** What a note did to one of your lists. */
export interface ListChange {
  list: { id: string; name: string };
  /** There was no such list before. */
  made: boolean;
  /** The tag it fills itself from. Null for one that things are put on. */
  tag: string | null;
  /** What it put there, in the order that has on the list. */
  items: { id: string; name: string }[];
}

/** What a note did to your lists, one after the other. */
export function changesBy(note: DayNoteDTO): ListChange[] {
  const found = new Map<string, ListChange>();
  for (const { id, title, list, made, tag, thing, item } of note.usedIn) {
    if (!list) continue;
    const change = found.get(id) ?? { list: { id, name: title ?? "a list" }, made: false, tag: null, items: [] };
    found.set(id, { ...change, made: change.made || made === true, tag: tag ?? change.tag, items: thing && item ? [...change.items, { id: item, name: thing.name }] : change.items });
  }
  return [...found.values()];
}

/** The entries of a note that are on lists which fill themselves, list by list. */
export function taggedBy(note: DayNoteDTO, entries: readonly EntryDTO[], lists: readonly ListDTO[]): ListChange[] {
  const its = entries.filter((entry) => note.usedIn.some((use) => !use.list && use.id === entry.id));
  return lists.flatMap(({ id, name, tag }) => {
    const items = tag === null ? [] : its.filter((entry) => entry.tags.some((one) => norm(one) === norm(tag))).map((entry) => ({ id: entry.id, name: entry.title ?? entry.body ?? "" }));
    return items.length > 0 ? [{ list: { id, name }, made: false, tag, items }] : [];
  });
}

/** The names of a few things, and how many more there are: "“Milk”, “Eggs” and 3 more". */
export function namesOf(items: readonly { name: string }[], most = 3): string {
  const names = items.map(({ name }) => `“${name}”`);
  return listed(names.length > most ? [...names.slice(0, most - 1), `${names.length - most + 1} more`] : names);
}

function traitsOf(item: ListItemDTO): Trait[] {
  const { line, thing, data } = item;
  const from = item.suggestedBy ? [{ group: "Suggested by", value: item.suggestedBy.id, label: item.suggestedBy.name }] : [];
  if (line !== null) return [{ group: "Kind", value: "line", label: "Just words" }, ...from];
  const { medium, creators, year } = data as Partial<WorkData>;
  const { category, city } = data as Partial<PlaceData>;
  const found: Trait[] = [{ group: "Kind", value: thing.kind, label: KIND_HEADINGS[thing.kind] }];
  if (thing.kind === "work" && medium) found.push({ group: "What", value: medium, label: WORK_MEDIUM_WORDS[medium] });
  if (thing.kind === "place" && category) found.push({ group: "What", value: category, label: PLACE_WORDS[category] });
  if (thing.kind === "place" && city) found.push({ group: "City", value: norm(city), label: city });
  if (thing.kind === "dish" && thing.place) found.push({ group: "Place", value: thing.place.id, label: thing.place.name });
  if (thing.kind === "work") for (const name of creators ?? []) found.push({ group: "By", value: norm(name), label: name });
  if (thing.kind === "work" && year !== undefined) found.push({ group: "From", value: `${Math.floor(year / 10)}`, label: `${Math.floor(year / 10)}0s`, latestFirst: true });
  for (const tag of item.tags) found.push({ group: "Tag", value: norm(tag), label: `#${tag}` });
  return [...found, ...from];
}

/** What a list can be narrowed down by. */
export const facetGroups = (items: ListItemDTO[]) => groupFacets(items.map(traitsOf));

/** Whether something on a list has everything that was picked, and says every word that was typed. */
export function fitsIn(item: ListItemDTO, picked: Facet[], typed: string): boolean {
  const its = traitsOf(item);
  const { line, thing, note, suggestedBy } = item;
  return hasAll(its, picked) && saysAll([thing.name, thing.place?.name, note, suggestedBy?.name, line === null ? KIND_WORDS[thing.kind] : null, ...its.map(({ label }) => label)], typed);
}
