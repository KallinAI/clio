import { type DayNoteDTO, likelyWith, type ListDTO, type ListItemDTO, type ListSuggests, type PlaceData, type ThingKind, type WorkData } from "@clio/schema";
import { norm } from "./draftThing";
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
  return (data as { relationship?: string }).relationship ?? "Person";
}

/** What a note did to one of your lists. */
export interface ListChange {
  list: { id: string; name: string };
  /** There was no such list before. */
  made: boolean;
  /** What it put there, in the order that has on the list. */
  items: { id: string; name: string }[];
}

/** What a note did to your lists, one after the other. */
export function changesBy(note: DayNoteDTO): ListChange[] {
  const found = new Map<string, ListChange>();
  for (const { id, title, list, made, thing, item } of note.usedIn) {
    if (!list) continue;
    const change = found.get(id) ?? { list: { id, name: title ?? "a list" }, made: false, items: [] };
    found.set(id, { ...change, made: change.made || made === true, items: thing && item ? [...change.items, { id: item, name: thing.name }] : change.items });
  }
  return [...found.values()];
}

/** The names of a few things, and how many more there are: "“Milk”, “Eggs” and 3 more". */
export function namesOf(items: readonly { name: string }[], most = 3): string {
  const names = items.map(({ name }) => `“${name}”`);
  return listed(names.length > most ? [...names.slice(0, most - 1), `${names.length - most + 1} more`] : names);
}

/** One thing a list can be narrowed down by, such as only what is in Chicago. */
export interface Facet {
  /** What it is about: only one of each group can be picked. */
  group: string;
  value: string;
  label: string;
  count: number;
}

function facetsOf(item: ListItemDTO): Omit<Facet, "count">[] {
  const { line, thing, data } = item;
  const from = item.suggestedBy ? [{ group: "Suggested by", value: item.suggestedBy.id, label: item.suggestedBy.name }] : [];
  if (line !== null) return [{ group: "Kind", value: "line", label: "Just words" }, ...from];
  const { medium, creators, year } = data as Partial<WorkData>;
  const { category, city } = data as Partial<PlaceData>;
  const found: Omit<Facet, "count">[] = [{ group: "Kind", value: thing.kind, label: KIND_HEADINGS[thing.kind] }];
  if (thing.kind === "work" && medium) found.push({ group: "What", value: medium, label: WORK_MEDIUM_WORDS[medium] });
  if (thing.kind === "place" && category) found.push({ group: "What", value: category, label: PLACE_WORDS[category] });
  if (thing.kind === "place" && city) found.push({ group: "City", value: norm(city), label: city });
  if (thing.kind === "dish" && thing.place) found.push({ group: "Place", value: thing.place.id, label: thing.place.name });
  if (thing.kind === "work") for (const name of creators ?? []) found.push({ group: "By", value: norm(name), label: name });
  if (thing.kind === "work" && year !== undefined) found.push({ group: "From", value: `${Math.floor(year / 10)}`, label: `${Math.floor(year / 10)}0s` });
  for (const tag of item.tags) found.push({ group: "Tag", value: norm(tag), label: `#${tag}` });
  return [...found, ...from];
}

/** What a list can be narrowed down by, under the name of each group. What everything on it has in common is left out. */
export function facetGroups(items: ListItemDTO[]): { group: string; facets: Facet[] }[] {
  const groups = new Map<string, Map<string, Facet>>();
  for (const item of items) {
    for (const facet of facetsOf(item)) {
      const group = groups.get(facet.group) ?? new Map<string, Facet>();
      groups.set(facet.group, group);
      const known = group.get(facet.value);
      if (known) known.count++;
      else group.set(facet.value, { ...facet, count: 1 });
    }
  }
  return [...groups]
    .map(([group, facets]) => ({
      group,
      facets: [...facets.values()].filter(({ count }) => count < items.length).sort((a, b) => (group === "From" ? b.value.localeCompare(a.value) : b.count - a.count || a.label.localeCompare(b.label))),
    }))
    .filter(({ facets }) => facets.length > 0);
}

/** Whether something on a list has everything that was picked, and says every word that was typed. */
export function fitsIn(item: ListItemDTO, picked: Facet[], typed: string): boolean {
  const its = facetsOf(item);
  if (!picked.every((want) => its.some((facet) => facet.group === want.group && facet.value === want.value))) return false;
  const says = plainText([item.thing.name, item.thing.place?.name, item.note, item.suggestedBy?.name, item.line === null ? KIND_WORDS[item.thing.kind] : null, ...its.map(({ label }) => label)].filter(Boolean).join(" "));
  return plainText(typed)
    .split(/\s+/)
    .every((word) => says.includes(word));
}

/** Without accents and capitals, so "cafe" finds "Café". */
const plainText = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
