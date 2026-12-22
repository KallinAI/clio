import type { ImportBatchDTO, ImportCounts, ImportReport, ThingKind, WorkMedium } from "@clio/schema";
import { WORKS } from "./answerText";
import { formatDate, listed, plural } from "./format";

/** Putting an import into words. */

const KINDS: Record<Exclude<ThingKind, "work">, [one: string, many: string]> = {
  person: ["person", "people"],
  place: ["place", "places"],
  dish: ["dish", "dishes"],
};
const SOURCES: Record<string, string> = { goodreads: "Goodreads", notes: "Your notes" };

/** What a file is called after where it comes from. With `within`, inside a sentence. */
export function sourceName(source: string | null, within = false): string {
  const name = source ? (SOURCES[source] ?? source) : "The file";
  return within ? name.replace(/^(?:Your|The) /, (word) => word.toLowerCase()) : name;
}

const ofKind = (count: number, kind: ThingKind, medium: WorkMedium | null) => plural(count, ...(kind === "work" ? WORKS[medium ?? "other"] : KINDS[kind]));

/** "312 books", "3 people, 2 places and 1 dish". */
export const newThings = ({ kinds }: ImportReport) => listed(kinds.map(({ count, kind, medium }) => ofKind(count, kind, medium)));

/** What comes in, a line for each. Empty when there is nothing new. */
export function comesIn(report: ImportReport): string[] {
  const { inserted, entries, lists } = report;
  const days = entries && (entries.first === entries.last ? `, ${formatDate(entries.first)}` : `, from ${formatDate(entries.first)} to ${formatDate(entries.last)}`);
  return [
    ...(report.kinds.length > 0 ? [newThings(report)] : []),
    ...(inserted.entries > 0 ? [`${plural(inserted.entries, "entry", "entries")}${days ?? ""}`] : []),
    ...lists.flatMap(({ name, made, added }) => (added > 0 ? [`${added} on ${made ? "a new list" : "your list"}, “${name}”`] : made ? [`An empty list, “${name}”`] : [])),
  ];
}

/** What stays as it is, a line for each. */
export function staysPut({ matched, skipped, lists }: ImportReport): string[] {
  const before = [...(skipped.things > 0 ? [plural(skipped.things, "thing", "things")] : []), ...(skipped.entries > 0 ? [plural(skipped.entries, "entry", "entries")] : [])];
  return [
    ...(matched.things > 0 ? [`${matched.things === 1 ? "One is something" : `${matched.things} are things`} you have already. Nothing about ${matched.things === 1 ? "it" : "them"} changes.`] : []),
    ...(before.length > 0 ? [`${listed(before)} came in before, or you wrote ${skipped.things + skipped.entries === 1 ? "it" : "them"} down yourself. They stay as they are.`] : []),
    ...lists.flatMap(({ name, gone }) => (gone > 0 ? [`${gone} on your list “${name}” ${gone === 1 ? "is" : "are"} no longer on it in the file. ${gone === 1 ? "It stays" : "They stay"} on yours.`] : [])),
  ];
}

/** What an import brought in or took away, in one go: "312 things, 240 entries and 75 on lists". */
export function counts({ things, entries, items }: ImportCounts): string {
  const parts = [
    ...(things > 0 ? [plural(things, "thing", "things")] : []),
    ...(entries > 0 ? [plural(entries, "entry", "entries")] : []),
    ...(items > 0 ? [`${items} on lists`] : []),
  ];
  return parts.length > 0 ? listed(parts) : "nothing";
}

/** What an import is called where they are listed. */
export const importName = ({ source, filename }: ImportBatchDTO) => (filename ? `${sourceName(source)}, ${filename}` : sourceName(source));

/** Enough of a long text to know it by. */
export const cut = (text: string, most = 160) => (text.length > most ? `${text.slice(0, most).trimEnd()}…` : text);
