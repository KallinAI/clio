import type { ListSuggests } from "./lists.ts";
import type { LinkRole } from "./links.ts";
import type { NoteEntry } from "./oldNotes.ts";
import type { PastedItem, PastedList, PastedSort } from "./pasted.ts";
import type { ThingKind, WorkMedium } from "./things.ts";

/**
 * What was read out of a pasted note, once it is put right, as a file in the
 * import format: its lists, and its days as entries. So everything an import can
 * do goes for them too: a look first, questions about names you have already,
 * knowing a line again, and undo.
 */

/** Where the records say they are from. */
export const PASTED_SOURCE = "notes";

const lower = (text: string) => text.trim().toLowerCase();
/** Without what says nothing: null, "", [] and {}. */
const clean = <T extends object>(record: T): T =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null && value !== undefined && value !== "" && !(typeof value === "object" && Object.keys(value).length === 0))) as T;

const LISTENED = { role: "listened", did: "Listened to", undated: "Listened to, date unknown" } as const;
const BY_MEDIUM: Record<WorkMedium, { role: LinkRole; did: string; undated: string }> = {
  book: { role: "read", did: "Read", undated: "Read, date unknown" },
  movie: { role: "watched", did: "Watched", undated: "Watched, date unknown" },
  tv: { role: "watched", did: "Watched", undated: "Watched, date unknown" },
  album: LISTENED,
  song: LISTENED,
  podcast: LISTENED,
  game: { role: "played", did: "Played", undated: "Played, date unknown" },
  other: { role: "mentioned", did: "Finished", undated: "Finished, date unknown" },
};
/** What having done something of this sort is called. The same names as an import from Goodreads gives its lists. */
export function deedOf(sort: PastedSort): { role: LinkRole; did: string; undated: string } | null {
  if (sort.kind === "work") return BY_MEDIUM[sort.medium ?? "other"];
  if (sort.kind === "place") return { role: "at", did: "Went to", undated: "Been to, date unknown" };
  return sort.kind === "dish" ? { role: "ate", did: "Had", undated: "Eaten, date unknown" } : null;
}

/** Whether a line becomes something you did, with its date or without. */
export const isDeed = (list: PastedList, item: PastedItem) => list.use === "did" || (list.use === "todo" && item.done);

interface Thing {
  type: "thing";
  id: string;
  kind: ThingKind;
  name: string;
  data: Record<string, unknown>;
  tags: string[];
}

export function pastedFile(lists: readonly PastedList[], notes: readonly NoteEntry[] = []): string {
  const things = new Map<string, Thing>();
  const entries = new Map<string, object>();
  const made = new Map<string, { type: "list"; id: string; name: string; ranked?: true; ticksOff?: true; suggests?: ListSuggests; items: Map<string, object> }>();

  /** One record for each thing, however often it comes up. Two books of one name by different people stay two. */
  function put(kind: ThingKind, name: string, about: { sort?: PastedSort; by?: string[]; data?: Record<string, unknown>; at?: string; tags?: string[] } = {}): string {
    const by = (about.by ?? []).map(lower).join(", ");
    let id = `${about.sort?.medium ?? kind}:${lower(name)}${about.at ? ` @ ${lower(about.at)}` : ""}`.slice(0, 150);
    const same = things.get(id);
    if (same && by && Array.isArray(same.data.creators) && same.data.creators.length > 0 && !same.data.creators.some((one) => by.includes(lower(String(one))))) id = `${id} | ${by}`.slice(0, 200);
    const known = things.get(id);
    const data = clean({ ...about.data, ...(kind === "work" ? { medium: about.sort?.medium ?? "other", creators: about.by } : {}) });
    things.set(id, {
      type: "thing",
      id,
      kind,
      name: known?.name ?? name,
      // What was said about it first stays, and what is said later fills the gaps.
      data: { ...data, ...known?.data },
      tags: [...new Set([...(known?.tags ?? []), ...(about.tags ?? [])])],
    });
    return id;
  }

  function putItem(list: { id: string; name: string; ranked?: true; ticksOff?: true; suggests?: ListSuggests }, thing: string, item: PastedItem, reaction: PastedItem["reaction"]) {
    const its = made.get(list.id) ?? { type: "list" as const, ...list, items: new Map<string, object>() };
    made.set(list.id, its);
    // On it once, however often it is written down.
    if (its.items.has(thing)) return;
    const from = item.from && put("person", item.from.charAt(0).toUpperCase() + item.from.slice(1));
    its.items.set(thing, clean({ thing, note: item.note?.slice(0, 2000), suggestedBy: from, reaction }));
  }

  for (const list of lists) {
    if (!list.sort) continue;
    for (const item of list.items) {
      if (item.out || !item.name) continue;
      const sort = item.sort ?? list.sort;
      const { kind, tag } = sort;
      const data: Record<string, unknown> =
        kind === "work" ? { year: item.year } : kind === "place" ? { category: sort.category, city: item.where } : kind === "person" ? { birthday: item.birthday, notes: list.use === "log" ? item.note : null } : { place: item.where && put("place", item.where) };
      const thing = put(kind, item.name, { sort, by: item.by, data, tags: [...(tag ? [tag] : []), ...item.tags], ...(kind === "dish" && item.where ? { at: item.where } : {}) });
      if (list.use === "log") continue;

      const suggests = clean({ kind, medium: sort.medium, category: sort.category });
      const deed = isDeed(list, item) ? deedOf(sort) : null;
      const date = item.on ?? list.when;
      if (deed && date?.match(/^\d{4}/)) {
        const id = `did:${thing}:${date}`.slice(0, 200);
        const progress = sort.medium === "book" ? "finished" : null;
        entries.set(id, clean({ type: "entry", id, date, title: `${deed.did} ${item.name}`, body: item.note, links: [clean({ thing, role: deed.role, detail: clean({ progress, reaction: item.reaction }) })] }));
      } else if (deed) {
        // An entry has to say when, so what has no date goes on a list of its own.
        putItem({ id: `undated:${deed.role}`, name: deed.undated, suggests }, thing, item, item.reaction);
      } else {
        const its = list.sort;
        putItem(
          {
            id: `list:${lower(list.heading || list.name)}`.slice(0, 200),
            name: list.name.trim().slice(0, 100),
            ...(list.use === "best" ? { ranked: true } : {}),
            ...(list.use === "todo" ? { ticksOff: true } : {}),
            suggests: clean({ kind: its.kind, medium: its.medium, category: its.category, tag: its.tag }),
          },
          thing,
          item,
          item.reaction,
        );
      }
    }
  }

  for (const { id, date, title, body, tags, links } of notes) {
    // A dish is its name together with its place, the same as when it is written by hand.
    const where = links.find(({ role }) => role === "at")?.name;
    const place = where && put("place", where);
    const its = links.map(({ role, kind, name, medium, detail }) => {
      const about = kind === "work" ? { sort: { kind, medium: medium ?? "other" } } : kind === "dish" && where ? { at: where, data: { place } } : {};
      // How you were with someone always has to be said, if only that nobody knows.
      return clean({ thing: put(kind, name, about), role, detail: role === "with" ? { ...detail, medium: detail.medium ?? "unknown" } : detail });
    });
    entries.set(id, clean({ type: "entry", id, date, title, body, tags, links: its }));
  }

  const records = [
    { type: "header", format: 1, source: PASTED_SOURCE },
    ...[...things.values()].map((thing) => clean({ ...thing, data: clean(thing.data) })),
    ...entries.values(),
    ...[...made.values()].map(({ items, ...list }) => ({ ...list, items: [...items.values()] })),
  ];
  return records.map((record) => JSON.stringify(record)).join("\n");
}
