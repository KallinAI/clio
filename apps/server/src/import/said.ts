import {
  type DetailKind,
  type ImportConflict,
  type ImportDay,
  type ImportEntry,
  type ImportItem,
  type ImportList,
  type ImportTag,
  type ImportThing,
  type LinkRole,
  type Reaction,
  UNKNOWN_DATE,
} from "@forget-me-not/schema";

/**
 * What a record of a file says, in words and point by point, so that two
 * versions of it can be put side by side.
 */

const ROLES: Record<LinkRole, string> = {
  at: "at",
  with: "with",
  ate: "ate",
  drank: "drank",
  watched: "watched",
  read: "read",
  listened: "listened to",
  played: "played",
  mentioned: "mentioned",
};
const REACTIONS: Record<Reaction, string> = { loved: "loved it", liked: "liked it", fine: "it was fine", disliked: "didn't like it" };
const DETAILS: Record<DetailKind, string> = { words: "words", person: "a person", place: "a place", dish: "a dish", work: "a title" };

const list = (values: readonly string[] | undefined) => (values && values.length > 0 ? values.join(", ") : undefined);
/** For what has no order of its own. */
const sorted = (values: readonly string[] | undefined) => values && [...values].sort();
/** "original_language" and "ticksOff" become words. */
const spaced = (key: string) => {
  const words = key.replaceAll("_", " ").replace(/(?<=[a-z])[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const plain = (value: unknown) => (Array.isArray(value) ? value.join(", ") : value === true ? "yes" : value === false ? "no" : String(value));

/** What an entry without a title is about: "Chicago, with Grandma and Sam". Null when it points at nothing. */
export function inShort(links: readonly { role: LinkRole; name: string }[]): string | null {
  const its = (role: LinkRole) => links.filter((link) => link.role === role).map(({ name }) => name);
  const together = (names: readonly string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
  const did = links.filter(({ role }) => role !== "at" && role !== "with").map(({ role, name }) => `${ROLES[role]} ${name}`);
  const said = [its("at").join(", "), its("with").length > 0 ? `with ${together(its("with"))}` : "", ...did].filter((part) => part !== "").join(", ");
  return said === "" ? null : said.charAt(0).toUpperCase() + said.slice(1);
}

export function saidIn(type: ImportConflict["type"], record: Record<string, unknown>, nameOf: (fileId: string) => string): Map<string, string> {
  const said: [string, string | undefined][] = [];
  if (type === "thing") {
    const { name, aliases, data = {}, ids = {}, tags } = record as unknown as ImportThing;
    said.push(["Name", name], ["Also called", list(aliases)]);
    for (const [key, value] of Object.entries(data)) said.push([key === "public" ? "Famous" : spaced(key), key === "place" ? nameOf(String(value)) : plain(value)]);
    for (const [key, value] of Object.entries(ids)) said.push([`Number in ${key}`, plain(value)]);
    said.push(["Tags", list(sorted(tags))]);
  } else if (type === "entry") {
    const { date, title, body, links = [], tags, tagDetails = [] } = record as unknown as ImportEntry;
    said.push(["Date", date === UNKNOWN_DATE ? undefined : date], ["Title", title], ["Text", body]);
    const words = links.map(({ role, thing, detail = {} }) => {
      const { reaction, ...rest } = detail;
      // The database keeps a record's parts in an order of its own, so both versions are put in the same one.
      const parts = Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1));
      const about = [...parts.map(([, value]) => plain(value).replaceAll("_", " ")), ...(reaction ? [REACTIONS[reaction]] : [])];
      return `${ROLES[role]} ${nameOf(thing)}${about.length > 0 ? ` (${about.join(", ")})` : ""}`;
    });
    said.push(["What", list(words)], ["Tags", list(sorted(tags))]);
    // Two presents in one entry are told apart: "1. From: Mom", "2. From: Theo".
    const isSeveral = (tag: string) => tagDetails.some((one) => one.tag === tag && (one.set ?? 0) > 0);
    said.push(["Details", list(sorted(tagDetails.map(({ tag, detail, thing, words = "", set = 0 }) => `${isSeveral(tag) ? `${set + 1}. ` : ""}${detail}: ${thing === undefined ? words : nameOf(thing)} (#${tag})`)))]);
  } else if (type === "tag") {
    const { name, about, byHand, details = [] } = record as unknown as ImportTag;
    said.push(["Name", name], ["What it is for", about], ["Only you put it on", plain(byHand ?? false)]);
    said.push(["Details", list(details.map((detail) => `${detail.name} (${DETAILS[detail.kind]})`))]);
  } else if (type === "list") {
    const { name, description, ranked, ticksOff, suggests, tag } = record as unknown as Omit<ImportList, "items">;
    said.push(["Name", name], ["Description", description], ["Ranked", plain(ranked ?? false)], ["Ticked off", plain(ticksOff ?? false)]);
    said.push(["Mostly for", suggests ? list(Object.values(suggests)) : undefined], ["Fills itself from", tag && `#${tag}`]);
  } else if (type === "day") {
    said.push(["What you told", (record as unknown as ImportDay).told]);
  } else {
    const { note, suggestedBy, done, reaction, added } = record as unknown as ImportItem;
    said.push(["Note", note], ["Suggested by", suggestedBy === undefined ? undefined : nameOf(suggestedBy)], ["Done", done]);
    said.push(["How you found it", reaction ? REACTIONS[reaction] : undefined], ["Put on the list", added]);
  }
  return new Map(said.flatMap(([what, words]) => (words === undefined ? [] : [[what, words] as const])));
}
