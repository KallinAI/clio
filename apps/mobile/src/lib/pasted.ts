import { deedOf, isDeed, type ListDTO, type PastedItem, type PastedList, type PastedSort, type PastedUse, sameSuggests, type WorkMedium } from "@forget-me-not/schema";
import { norm } from "./draftThing";
import { formatBirthday, formatDate, listed, PLACE_WORDS, plural, REACTION_WORDS, WORK_MEDIUM_WORDS } from "./format";

/** Putting what was read out of a pasted note into words. */

/** A pasted list as you look it over. */
export interface ReviewedList extends PastedList {
  /** It is not to come in. */
  skip: boolean;
}

const work = (medium: WorkMedium): PastedSort => ({ kind: "work", medium });
/** What can be on a list, the most likely first. */
export const SORTS: { label: string; sort: PastedSort }[] = [
  { label: "Books", sort: work("book") },
  { label: "Films", sort: work("movie") },
  { label: "Shows", sort: work("tv") },
  { label: "Restaurants", sort: { kind: "place", category: "restaurant" } },
  { label: "Bars", sort: { kind: "place", category: "bar" } },
  { label: "Cafes", sort: { kind: "place", category: "cafe" } },
  { label: "Places", sort: { kind: "place" } },
  { label: "Dishes", sort: { kind: "dish" } },
  { label: "Albums", sort: work("album") },
  { label: "Songs", sort: work("song") },
  { label: "Podcasts", sort: work("podcast") },
  { label: "Games", sort: work("game") },
  { label: "People", sort: { kind: "person" } },
];

export const sameSort = (a: PastedSort | null, b: PastedSort | null) => a?.kind === b?.kind && a?.medium === b?.medium && a?.category === b?.category;

/** "Books", or for a sort that is not offered, what one of it is called: "Museum". */
export function sortLabel(sort: PastedSort): string {
  const label = SORTS.find((one) => sameSort(one.sort, sort))?.label ?? (sort.category ? PLACE_WORDS[sort.category] : sort.medium ? WORK_MEDIUM_WORDS[sort.medium] : "Something else");
  return sort.tag ? `${label}, #${sort.tag}` : label;
}

const DONE_ALREADY: Record<string, string> = { read: "Read already", watched: "Seen already", listened: "Heard already", played: "Played already", at: "Been there", ate: "Had already", mentioned: "Done already" };

/** What a list can be for, given what is on it. */
export function usesOf(sort: PastedSort): { use: PastedUse; label: string }[] {
  const deed = deedOf(sort);
  return [
    { use: "todo", label: "Still to do" },
    { use: "best", label: "Best first" },
    { use: "list", label: "Just a list" },
    deed ? { use: "did", label: DONE_ALREADY[deed.role] ?? "Done already" } : { use: "log", label: "Not a list" },
  ];
}

/** What a list is called when the note gives it no name. */
export function usualName(sort: PastedSort | null, use: PastedUse): string {
  if (!sort) return "";
  const what = sort.tag ?? sortLabel(sort).toLowerCase();
  if (use === "best") return `Favorite ${what}`;
  if (use !== "todo") return `${what.charAt(0).toUpperCase()}${what.slice(1)}`;
  const { medium } = sort;
  if (medium === "movie" || medium === "tv") return "To watch";
  if (medium === "book") return "To read";
  if (medium === "game") return "To play";
  if (medium) return "To listen to";
  return `${what.charAt(0).toUpperCase()}${what.slice(1)} ${sort.category ? "to try" : "to go to"}`;
}

const asList = ({ sort, use }: PastedList) => ({ suggests: sort && { kind: sort.kind, medium: sort.medium, category: sort.category }, ticksOff: use === "todo", ranked: use === "best" });
const UNDER_WAY = /\b(now|current(ly)?)\b/i;

/** The lists you have that something like this could go on. */
export function fittingLists(list: PastedList, mine: readonly ListDTO[]): ListDTO[] {
  const { suggests, ticksOff, ranked } = asList(list);
  return mine.filter((one) => one.ticksOff === ticksOff && one.ranked === ranked && one.suggests !== null && sameSuggests(one.suggests, suggests));
}

/** A list the first time you see it. What is still to do goes on the list you have for that, when there is just one. */
export function firstLook(list: PastedList, mine: readonly ListDTO[]): ReviewedList {
  const named = mine.some((one) => norm(one.name) === norm(list.name));
  const fitting = list.use === "todo" && !named ? fittingLists(list, mine).filter(({ name }) => !UNDER_WAY.test(name)) : [];
  return { ...list, name: (fitting.length === 1 ? fitting[0]?.name : undefined) ?? (list.name || usualName(list.sort, list.use)), skip: false };
}

/** What a line says besides the name, in a few words: "by Frank Herbert · 1965 · suggested by Sam". */
export function aboutLine(item: PastedItem, list: PastedList): string {
  const sort = item.sort ?? list.sort;
  return [
    item.sort ? sortLabel(item.sort).replace(/s$/, "") : null,
    item.by.length > 0 ? `by ${listed(item.by)}` : null,
    item.year,
    item.where ? (sort?.kind === "dish" ? `at ${item.where}` : `in ${item.where}`) : null,
    item.birthday ? `born ${formatBirthday(item.birthday)}` : null,
    ...item.tags.map((tag) => `#${tag}`),
    item.from ? `suggested by ${item.from}` : null,
    item.reaction ? REACTION_WORDS[item.reaction] : null,
    isDeed(list, item) ? (item.on ? formatDate(item.on) : list.use === "todo" ? "ticked off" : null) : null,
    item.note?.replaceAll("\n", " "),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What becomes of a list, in a sentence or two. */
export function whatBecomes(list: PastedList): string {
  const taken = list.items.filter(({ out }) => !out);
  const deed = list.sort && deedOf(list.sort);
  if (list.use === "log") return "They go in your log as people, with their birthdays.";
  if (list.use === "best") return "Numbered, in this order.";
  if (!deed || list.use === "list") return "";
  const deeds = taken.filter((item) => isDeed(list, item));
  const undated = deeds.filter((item) => !(item.on ?? list.when)).length;
  const without = undated < deeds.length ? `${plural(undated, "has", "have")} no date` : undated === 1 ? "It has no date" : "None has a date";
  const entry = `“${deed.did} ${(deeds.find((item) => item.on ?? list.when) ?? deeds[0])?.name ?? ""}”`;
  const become = deeds.length === 1 ? `It becomes an entry in your log, ${entry}.` : `${deeds.length === taken.length ? "Each becomes an entry" : "They become entries"} in your log, like ${entry}.`;
  const parts = [
    ...(list.use === "todo" && deeds.length > 0 ? [`${plural(deeds.length, "is", "are")} ticked off already.`] : []),
    ...(deeds.length > 0 ? [become] : []),
    ...(undated > 0 ? [`${without}, so your log won't say when.`] : []),
  ];
  return parts.join(" ");
}

/** What the import is called where they are listed: "Books to read, Favorite restaurants and 14 days". */
export function pastedName(lists: readonly ReviewedList[], days: string | null = null): string {
  const names = [...lists.filter(({ skip }) => !skip).map(({ heading, name }) => heading || name), ...(days ? [days] : [])];
  return names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : listed(names);
}
