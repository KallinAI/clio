import { withoutEmpty as clean } from "./clean.ts";
import { UNKNOWN_DATE } from "./dates.ts";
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
const capital = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);

interface PastedDeed {
  role: LinkRole;
  did: string;
}
const LISTENED: PastedDeed = { role: "listened", did: "Listened to" };
const BY_MEDIUM: Record<WorkMedium, PastedDeed> = {
  book: { role: "read", did: "Read" },
  movie: { role: "watched", did: "Watched" },
  tv: { role: "watched", did: "Watched" },
  album: LISTENED,
  song: LISTENED,
  podcast: LISTENED,
  game: { role: "played", did: "Played" },
  other: { role: "mentioned", did: "Finished" },
};
/** What having done something of this sort is called. */
export function deedOf(sort: PastedSort): PastedDeed | null {
  if (sort.kind === "work") return BY_MEDIUM[sort.medium ?? "other"];
  if (sort.kind === "place") return { role: "at", did: "Went to" };
  return sort.kind === "dish" ? { role: "ate", did: "Had" } : null;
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
    const from = item.from && put("person", capital(item.from));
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

      const deed = isDeed(list, item) ? deedOf(sort) : null;
      if (deed) {
        const said = item.on ?? list.when;
        const date = said?.match(/^\d{4}/) ? said : null;
        const id = `did:${thing}${date ? `:${date}` : ""}`.slice(0, 200);
        // Written down twice without a date is still once.
        if (!date && entries.has(id)) continue;
        const progress = sort.medium === "book" ? "finished" : null;
        const body = [item.note, item.from ? `Suggested by ${capital(item.from)}.` : null].filter(Boolean).join("\n\n");
        entries.set(id, clean({ type: "entry", id, date: date ?? UNKNOWN_DATE, title: `${deed.did} ${item.name}`, body, links: [clean({ thing, role: deed.role, detail: clean({ progress, reaction: item.reaction }) })] }));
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

  for (const { id, date, title, body, tags, details, links } of notes) {
    // A dish is its name together with its place, the same as when it is written by hand. A whole town is no such place.
    const where = links.find(({ role, isTown }) => role === "at" && !isTown)?.name;
    const place = where && put("place", where);
    const all = links.map(({ role, kind, name, medium, detail, isTown, isPublic, relationship }) => {
      const about =
        kind === "work" ? { sort: { kind, medium: medium ?? "other" } }
        : kind === "person" ? { data: { relationship, public: isPublic } }
        : kind === "dish" && where ? { at: where, data: { place } }
        : isTown ? { data: { category: "city" } }
        : {};
      // How you were with someone always has to be said, if only that nobody knows.
      return { thing: put(kind, name, about), role, detail: role === "with" ? { ...detail, medium: detail.medium ?? "unknown" } : detail };
    });
    // Whoever was there is not mentioned as well, when two names turned out to be one.
    const its = all.filter(({ role, thing }) => role !== "mentioned" || !all.some((other) => other.role !== role && other.thing === thing)).map(clean);
    // Who a name in there is, the import finds out. Nobody new is made for it.
    const tagDetails = details.map(({ tag, detail, words, set }) => ({ tag, detail, words, ...(set ? { set } : {}) }));
    entries.set(id, clean({ type: "entry", id, date, title, body, tags, tagDetails, links: its }));
  }

  const records = [
    { type: "header", format: 1, source: PASTED_SOURCE },
    ...[...things.values()].map((thing) => clean({ ...thing, data: clean(thing.data) })),
    ...entries.values(),
    ...[...made.values()].map(({ items, ...list }) => ({ ...list, items: [...items.values()] })),
  ];
  return records.map((record) => JSON.stringify(record)).join("\n");
}
