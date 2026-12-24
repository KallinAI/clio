import { type AnswerDTO, type InShort, linesOf, type TaggedDTO, type TagValueDTO, type ThingKind, type ThingSummary, UNKNOWN_DATE, valueText } from "@forget-me-not/schema";
import { and, eq, sql } from "drizzle-orm";
import { isWithin } from "./answerLists.ts";
import { type AskedOfTag, IS_ME, saysAll, type TagToAsk } from "./assist/askedTags.ts";
import { words } from "./assist/match.ts";
import type { Asked } from "./assist/question.ts";
import type { Db } from "./db/client.ts";
import { entries, entryLinks } from "./db/schema.ts";
import { hydrateEntries, isOneOf } from "./queries.ts";
import { entriesSaying, lookFor } from "./search.ts";
import { getTag } from "./tags.ts";

/**
 * Answers a question about what a tag says more about, such as "Who gave me the
 * teapot?". What it is after comes from `assist/askedTags.ts`. This part looks
 * it up among the entries that have the tag, and no model is involved. An entry
 * that tells of several things with the tag is looked at thing by thing, or who
 * gave the scarf would have given the record as well.
 */

/** How many to send along. The total says how many there are. */
const MOST_FOUND = 100;
/** An app that does not know such answers shows the entries instead. */
const ENTRIES = 30;

/** Your tags with details that entries have, the most used first, each with what those entries say. Who is in them is left out: a name alone is about anything. */
export async function tagsToAsk(db: Db, ownerId: string): Promise<TagToAsk[]> {
  const rows = await db.execute<{ name: string; about: string | null; details: TagToAsk["details"]; said: TagToAsk["said"] }>(sql`
    select t.name, t.about,
      (select json_agg(json_build_object('name', d.name, 'kind', d.kind) order by d.position, d.id) from tag_details as d where d.tag_id = t.id) as details,
      coalesce((
        select json_agg(distinct jsonb_build_object('detail', d.name, 'words', coalesce(v.words, thing.name)))
        from tagging_values as v join tag_details as d on d.id = v.detail_id left join things as thing on thing.id = v.thing_id
        where v.tag_id = t.id and v.target_type = 'entry' and thing.kind is distinct from 'person'
      ), '[]') as said
    from tags as t join taggings as g on g.tag_id = t.id and g.target_type = 'entry'
    where t.owner_id = ${ownerId} and exists (select 1 from tag_details as d where d.tag_id = t.id)
    group by t.id
    order by count(*) desc, t.name`);
  return rows.rows;
}

/** Whoever and whatever in the log goes by a name. */
type Called = (kind: ThingKind, name: string) => ThingSummary[];

/**
 * Null when nothing that has the tag fits. In `missing` is what the question
 * calls the thing itself and no entry with the tag says, such as "the lamp". The
 * rest of the log may know of it.
 */
export async function answerFromTag(db: Db, ownerId: string, about: AskedOfTag, reading: Asked, called: Called, today: string): Promise<{ answer: AnswerDTO; missing: string[] } | null> {
  const page = await getTag(db, ownerId, about.tag);
  if (!page) return null;
  const { details } = page;
  const [first] = details;
  const kindOf = (detail: string) => details.find(({ name }) => name === detail)?.kind ?? "words";
  const known = about.known.map((one) => {
    const kind = kindOf(one.detail);
    return { ...one, kind, things: kind === "words" || IS_ME.test(one.words) ? [] : called(kind, one.words) };
  });

  /** By its full name where only one goes by it. */
  const inFull = (said: string, things: readonly ThingSummary[]) => (things.length === 1 && things[0] ? things[0].name : said);

  const isIt = ({ thing, words: own }: TagValueDTO, { words: said, things }: (typeof known)[number]) =>
    thing ? things.some(({ id }) => id === thing.id) || saysAll(thing.name, said) : own !== null && saysAll(own, said);
  const says = (item: TaggedDTO, one: (typeof known)[number]) => {
    const its = item.values.filter(({ name }) => name === one.detail);
    // Where it is left open who that was, it may well have been you.
    if (IS_ME.test(one.words)) return its.length === 0 || its.some(({ words: own }) => own !== null && IS_ME.test(own));
    // Nothing is filled in there, and its text may say it.
    if (its.length === 0 && one.kind === "words") return saysAll([item.title, item.body].filter(Boolean).join(" "), one.words);
    return its.some((value) => isIt(value, one));
  };

  // What it names besides is in the entry some other way: where that was, or a word in its text.
  const ids = page.items.map(({ id }) => id);
  const linked = async (name: string, things: readonly ThingSummary[]) => {
    const rows = things.length > 0 ? await db.selectDistinct({ id: entryLinks.entryId }).from(entryLinks).where(and(isOneOf(entryLinks.entryId, ids), isOneOf(entryLinks.thingId, things.map(({ id }) => id)))) : [];
    const having = new Set(rows.map(({ id }) => id));
    return (item: TaggedDTO) => having.has(item.id) || item.values.some((value) => saysAll(valueText(value), name));
  };
  const besides = await Promise.all(about.besides.map(({ kind, name }) => linked(name, called(kind, name))));
  const look = lookFor(about.words.join(" "), { typing: false });
  const having = look && (await db.select({ id: entries.id }).from(entries).where(and(eq(entries.ownerId, ownerId), isOneOf(entries.id, ids), entriesSaying(db, ownerId, look))));
  // The search goes by whole words, and a cookbook is a book as well.
  const inItself = (item: TaggedDTO) => saysAll([item.title, item.body, ...item.values.map(({ words: own }) => own)].filter(Boolean).join(" "), about.words.join(" "));
  const saying = having && new Set([...having, ...page.items.filter(inItself)].map(({ id }) => id));
  // Where one of several things is called that, it is about no other one of them.
  const isCalled = (item: TaggedDTO) => saysAll(item.values.map(valueText).join(" "), about.words.join(" "));
  const hasWords = (item: TaggedDTO, lines: readonly TaggedDTO[]) => !saying || (saying.has(item.id) && (isCalled(item) || !lines.some(isCalled)));

  const until = about.to !== null && about.to < today ? about.to : null;
  const inTime = page.items.filter((item) => (about.from === null && until === null) || isWithin(item.date, about.from, until));
  /** The entries that fit, each with what it says of the things in it that do. */
  const fits = (looked: readonly (typeof known)[number][], withWords: boolean) =>
    inTime.flatMap((item): TaggedDTO[] => {
      const lines = linesOf(item);
      const its = lines.filter((line) => looked.every((one) => says(line, one)) && besides.every((has) => has(line)) && (!withWords || hasWords(line, lines)));
      return its.length > 0 ? [{ ...item, values: its.flatMap(({ values }) => values) }] : [];
    });

  // A word that no entry says may only be a way of speaking, or what it was for was never written down. It is left out then, and that is said.
  // Without anything to tell these entries from the others by, that would be all of them.
  const isTold = (looked: typeof known) => about.from !== null || besides.length > 0 || looked.some(({ words: said }) => !IS_ME.test(said));
  const lessAndLess = [known, known.filter(({ kind, detail }) => kind !== "words" || detail === first?.name), known.filter(({ kind }) => kind !== "words")];
  const attempts = [{ looked: known, withWords: true }, ...lessAndLess.filter(isTold).map((looked) => ({ looked, withWords: false }))];
  let fitting: TaggedDTO[] = [];
  let used = attempts[0] ?? { looked: known, withWords: true };
  for (const attempt of attempts) {
    used = attempt;
    fitting = fits(attempt.looked, attempt.withWords);
    if (fitting.length > 0) break;
  }
  if (fitting.length === 0) return null;
  const dropped = known.filter((one) => !used.looked.includes(one));
  const loose = saying && !used.withWords ? about.words : [];
  const unsaid = [...dropped.map(({ words: said }) => said), ...loose];
  const missing = [...dropped.filter(({ detail }) => detail === first?.name).map(({ words: said }) => said), ...loose];
  const inTheirOrder = details.flatMap(({ name }) => used.looked.filter(({ detail }) => detail === name));

  // Newest first, and what has no date after everything else. Neither the last nor the first time is one of those, if there is any other.
  const dated = fitting.filter(({ date }) => date !== UNKNOWN_DATE);
  const one = about.only === "first" ? dated.at(-1) : about.only === "last" ? dated[0] : undefined;
  const found = one ? [one] : fitting;
  const rows = await db.select().from(entries).where(isOneOf(entries.id, found.slice(0, ENTRIES).map(({ id }) => id)));
  const inOrder = found.flatMap(({ id }) => rows.find((row) => row.id === id) ?? []);
  const answer: AnswerDTO = {
    inShort: inShort(about, found, unsaid),
    asked: {
      want: about.after === "count" ? "count" : about.after === "when" ? (about.only === "first" ? "first" : "last") : "list",
      show: "entries",
      did: "anything",
      workMedium: null,
      reaction: null,
      progress: null,
      from: about.from,
      to: about.to,
      names: [
        ...known.filter(({ things }) => things.length > 0).map(({ words: name, things }) => ({ name, things })),
        ...about.besides.map(({ kind, name }) => ({ name, things: called(kind, name) })),
      ].map(({ name, things }) => ({ name, things: things.map(({ id, kind, name: its }) => ({ id, kind, name: its })) })),
      words: [page.name, ...known.filter((its) => its.things.length === 0 && !IS_ME.test(its.words) && used.looked.includes(its)).flatMap(({ words: said }) => words(said)), ...(used.withWords ? about.words : [])],
      best: reading.best,
    },
    entries: await hydrateEntries(db, ownerId, inOrder),
    total: found.length,
    things: [],
    thingTotal: 0,
    fromTag: {
      tag: page.name,
      after: about.after,
      wanted: about.wanted,
      only: about.only,
      details,
      known: inTheirOrder.map(({ detail, words: said, things }) => ({ detail, said: inFull(said, things) })),
      besides: [...about.besides.map(({ kind, name }) => inFull(name, called(kind, name))), ...(saying && used.withWords ? about.words : [])],
      unsaid,
      found: found.slice(0, MOST_FOUND),
      total: found.length,
      lines: found.flatMap(linesOf).length,
    },
  };
  return { answer, missing };
}

function inShort({ after }: AskedOfTag, found: readonly TaggedDTO[], unsaid: readonly string[]): InShort {
  if (unsaid.length > 0) return { type: "found" };
  if (after === "count") return { type: "count", count: found.flatMap(linesOf).length };
  const [latest] = found;
  return after === "when" && latest && latest.date !== UNKNOWN_DATE ? { type: "when", date: latest.date } : { type: "found" };
}
