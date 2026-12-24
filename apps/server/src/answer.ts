import { type AnswerDTO, type AskRequest, type ContactMedium, type Deed, type EntryDTO, type InShort, type LinkRole, type ThingHit, type ThingKind, type ThingSummary, UNKNOWN_DATE, type WorkMedium } from "@forget-me-not/schema";
import { and, asc, countDistinct, eq, exists, inArray, or, type SQL, sql } from "drizzle-orm";
import { answerFromLists } from "./answerLists.ts";
import { answerFromTag, tagsToAsk } from "./answerTags.ts";
import { readAskedTag, saysAll } from "./assist/askedTags.ts";
import { words } from "./assist/match.ts";
import type { Assistant } from "./assist/provider.ts";
import { type Asked, type NamedInLog, readQuestion, within } from "./assist/question.ts";
import { alsoCalled } from "./connect/towns.ts";
import type { Db } from "./db/client.ts";
import { entries, entryLinks, things } from "./db/schema.ts";
import { listLists } from "./lists.ts";
import { hydrateEntries, isOneOf, newestFirst, thingHits } from "./queries.ts";
import { entriesSaying, entriesTagged, lookFor } from "./search.ts";

/**
 * Answers a question about the log. A model reads the question and says what to
 * look for (`assist/question.ts`). From there on it is fixed rules and the
 * database, over confirmed entries only, so an answer is always something the
 * log says. A question about lists is answered from those (`answerLists.ts`),
 * and one about what a tag says more about from its details (`answerTags.ts`).
 * A question is not kept anywhere.
 */

/** How many entries and names to send along. The totals say how many there are. */
const ENTRIES = 30;
const THINGS = 50;

const ROLES: Record<ThingKind, readonly LinkRole[]> = {
  person: ["with"],
  place: ["at"],
  dish: ["ate", "drank"],
  work: ["watched", "read", "listened", "played"],
};

/** What each deed leaves behind in an entry: what sort of thing it is linked to, and how. */
const LEAVES: Record<Deed, { kind: ThingKind; roles: readonly LinkRole[]; media?: readonly ContactMedium[] } | null> = {
  saw: { kind: "person", roles: ["with"], media: ["in_person"] },
  // "unknown" is having talked without saying how.
  talked: { kind: "person", roles: ["with"], media: ["in_person", "call", "video", "unknown"] },
  called: { kind: "person", roles: ["with"], media: ["call"] },
  video_called: { kind: "person", roles: ["with"], media: ["video"] },
  messaged: { kind: "person", roles: ["with"], media: ["message"] },
  had: { kind: "dish", roles: ["ate", "drank"] },
  ate: { kind: "dish", roles: ["ate"] },
  drank: { kind: "dish", roles: ["drank"] },
  watched: { kind: "work", roles: ["watched"] },
  read: { kind: "work", roles: ["read"] },
  listened: { kind: "work", roles: ["listened"] },
  played: { kind: "work", roles: ["played"] },
  went: { kind: "place", roles: ["at"] },
  anything: null,
};

const KIND_SHOWN = { entries: null, people: "person", places: "place", dishes: "dish", works: "work" } as const;

/** Not every dinner is called one, so a question about a meal is asked again without the word. */
const MEALS = new Set(["breakfast", "brunch", "lunch", "dinner", "supper", "snack", "dessert"]);

/** Something in the log with what it goes by. A place also goes by where it is, but that is not its name. */
interface LogName extends NamedInLog {
  id: string;
  called: string[];
}

async function namesInLog(db: Db, ownerId: string): Promise<LogName[]> {
  const rows = await db
    .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, data: things.data })
    .from(things)
    .where(eq(things.ownerId, ownerId))
    .orderBy(asc(things.name), asc(things.id));
  return rows.map(({ data, ...thing }) => {
    const where = thing.kind === "place" ? [data.city, data.region, data.country].filter((part) => typeof part === "string") : [];
    if (data.category === "city") where.push(...alsoCalled(thing.name));
    const work = thing.kind === "work" ? { medium: data.medium as WorkMedium | undefined, by: Array.isArray(data.creators) ? data.creators.map(String) : [] } : {};
    return { ...thing, ...work, called: [thing.name, ...thing.aliases], aliases: [...thing.aliases, ...where] };
  });
}

interface Name {
  name: string;
  kind: ThingKind;
  things: LogName[];
}

/** A question for the log, asked of all of it or only of what has one of these tags. */
type InLog = Asked & { tags?: readonly string[] };

/** How an entry has to be linked to a thing of this kind for what was asked: seen, eaten, watched. */
function howLinked(kind: ThingKind, did: Deed): SQL {
  const leaves = LEAVES[did];
  const roles = inArray(entryLinks.role, [...(leaves?.kind === kind ? leaves.roles : ROLES[kind])]);
  // Eating or going somewhere with someone is not done over the phone.
  const media: readonly ContactMedium[] | undefined = leaves?.media ?? (did === "anything" ? undefined : ["in_person", "unknown"]);
  if (kind !== "person" || !media) return roles;
  return sql`(${roles} and ${inArray(sql`${entryLinks.detail} ->> 'medium'`, [...media])})`;
}

/** The kind of thing that what you thought of it, how far you got or what sort of work it is belongs to. Null for a reaction to anything at all. */
function kindJudged({ workMedium, progress, names, show, did }: Asked): ThingKind | null {
  if (workMedium || progress) return "work";
  const named = names.map((name) => name.kind);
  const about = named.includes("dish") ? "dish" : named.includes("work") ? "work" : (KIND_SHOWN[show] ?? LEAVES[did]?.kind ?? null);
  return about === "person" ? null : about;
}

/** A link with the reaction and progress asked for. Undefined when neither was. */
function judged({ reaction, progress, want, did }: Asked): SQL | undefined {
  return and(
    // What you loved you also liked.
    reaction ? inArray(sql`${entryLinks.detail} ->> 'reaction'`, reaction === "liked" ? ["liked", "loved"] : [reaction]) : undefined,
    progress ? sql`${entryLinks.detail} ->> 'progress' = ${progress}` : undefined,
    // A book you are in the middle of, or gave up on, is not one more that you have read.
    !progress && want === "count" && did === "read" ? sql`coalesce(${entryLinks.detail} ->> 'progress', 'finished') = 'finished'` : undefined,
  );
}

/** A work of the sort asked for: a film, a book. Undefined when any will do. */
const ofSort = ({ workMedium }: Asked): SQL | undefined => (workMedium ? sql`${things.data} ->> 'medium' = ${workMedium}` : undefined);

/**
 * Whether an entry has to show that the thing was done, when the question names
 * nothing it was done with. "What did I eat with Dana" wants the entries that
 * have something eaten in them.
 */
function mustShowDeed({ did, show, words: looked }: Asked, names: readonly Name[]): boolean {
  const kind = LEAVES[did]?.kind;
  if (!kind || names.some((name) => name.kind === kind)) return false;
  const atPlace = names.some((name) => name.kind === "place");
  // "Went hiking" says nothing about a place.
  if (did === "went") return looked.length === 0;
  // A dinner counts as eating there, whether or not the dish was written down.
  if (kind === "dish" && atPlace && show === "entries") return false;
  // "When did I last see the lighthouse" is not about company.
  return !(did === "saw" && atPlace && show !== "people");
}

/** The condition an entry has to meet to be part of the answer. */
function fits(db: Db, ownerId: string, asked: InLog, names: readonly Name[], today: string, withDeed: boolean): SQL | undefined {
  const linked = (kind: ThingKind | null, ...how: (SQL | undefined)[]) =>
    exists(
      db
        .select({ id: entryLinks.id })
        .from(entryLinks)
        .innerJoin(things, eq(things.id, entryLinks.thingId))
        .where(and(eq(entryLinks.entryId, entries.id), kind ? and(eq(things.kind, kind), howLinked(kind, asked.did)) : undefined, ...how)),
    );
  const judgement = and(judged(asked), ofSort(asked));
  const about = judgement ? kindJudged(asked) : null;
  const deed = withDeed && mustShowDeed(asked, names) ? (LEAVES[asked.did]?.kind ?? null) : null;
  const look = lookFor(asked.words.join(" "), { typing: false });
  // The log goes up to today, so a span that does has no end. Otherwise "this year" would leave out what is only known to be from this year.
  const until = asked.to !== null && asked.to < today ? asked.to : null;
  return and(
    eq(entries.ownerId, ownerId),
    eq(entries.status, "confirmed"),
    ...names.map((name) => linked(name.kind, isOneOf(things.id, name.things.map((thing) => thing.id)), name.kind === about ? judgement : undefined)),
    judgement && !names.some((name) => name.kind === about) ? linked(about, judgement) : undefined,
    deed && deed !== about ? linked(deed) : undefined,
    look ? entriesSaying(db, ownerId, look) : undefined,
    asked.tags ? or(...asked.tags.map((tag) => entriesTagged(ownerId, tag))) : undefined,
    // What has no date is in no span of time.
    asked.from ? sql`${entries.day} >= ${asked.from}` : undefined,
    // A month or a year counts when all of it lies inside the span.
    until
      ? sql`${entries.day} + case ${entries.datePrecision} when 'day' then interval '0 days' when 'month' then interval '1 month -1 day' else interval '1 year -1 day' end <= ${until}::date`
      : undefined,
  );
}

/** The ways to ask, the closest to the question first. The next is only tried when nothing was found. */
function attempts(asked: InLog, names: readonly Name[]): { asked: InLog; withDeed: boolean }[] {
  const firm = asked.words.filter((word) => !MEALS.has(word));
  const readings = firm.length < asked.words.length ? [asked, { ...asked, words: firm }] : [asked];
  return readings.flatMap((reading) => [
    { asked: reading, withDeed: true },
    // Without anything else to go by, that would be every entry there is.
    ...(mustShowDeed(reading, names) && (names.length > 0 || reading.words.length > 0) ? [{ asked: reading, withDeed: false }] : []),
  ]);
}

const summary = ({ id, kind, name }: ThingSummary): ThingSummary => ({ id, kind, name });

/** Fails with an AssistantProblem when the question cannot be read. */
export async function answerAsked(db: Db, assistant: Assistant, ownerId: string, { question, today }: AskRequest): Promise<AnswerDTO> {
  const [log, lists, tags] = await Promise.all([namesInLog(db, ownerId), listLists(db, ownerId), tagsToAsk(db, ownerId)]);
  const reading = await readQuestion(assistant, { question, today, log, lists });
  const about = await readAskedTag(assistant, question, tags, reading);
  const tagged = about && (await answerFromTag(db, ownerId, about, reading, (kind, name) => goingBy(log, { kind, name }), today));
  if (tagged && tagged.missing.length === 0) return tagged.answer;
  const usual = await answerReading(db, ownerId, reading, log, today);
  // Nothing that has the tag says "lamp". An entry without it may, and then that is the one.
  const isElsewhere = usual.total > 0 && tagged?.missing.every((said) => saysAll(usual.asked.words.join(" "), said));
  return tagged && !isElsewhere ? tagged.answer : usual;
}

/** Whoever or whatever in the log goes by a name in a question. */
function goingBy(log: readonly LogName[], asked: { name: string; kind: ThingKind }): LogName[] {
  const own = words(asked.name);
  const goBy = (fits: (other: string[]) => boolean) => log.filter((thing) => thing.kind === asked.kind && [thing.name, ...thing.aliases].some((other) => fits(words(other))));
  // "The Road" is not also "On the Road", and home is not also the Home Depot. A first name can be anyone who has it.
  const exactly = asked.kind === "work" || asked.kind === "place" ? goBy((other) => within(own, other) && within(other, own)) : [];
  return exactly.length > 0 ? exactly : goBy((other) => within(own, other));
}

/** The part without a model: the same reading always gets the same answer. */
export async function answerReading(db: Db, ownerId: string, reading: Asked, log: readonly LogName[], today: string): Promise<AnswerDTO> {
  const names: Name[] = reading.names.map((asked) => ({ ...asked, things: goingBy(log, asked) }));
  const onLists = reading.lists && (await answerFromLists(db, ownerId, reading, reading.lists, names));
  if (onLists && "inShort" in onLists) return onLists;
  // You start a book once, so when you started it is the first time you read it, whether or not you said so then.
  const startOf = reading.progress === "started" && names.some((name) => name.kind === "work") && reading.show === "entries" && reading.want !== "count";
  const question: InLog = { ...reading, ...(startOf ? { want: "first" as const, progress: null } : {}), ...onLists };
  const earliest = question.want === "first";
  // Without a date it is neither the first nor the last time, so that goes to the end either way.
  const order = earliest ? [sql`${entries.day} asc nulls last`, ...newestFirst.slice(1, 3), asc(entries.createdAt), asc(entries.id)] : newestFirst;

  let asked: InLog = question;
  let withDeed = true;
  let ids: string[] = [];
  for (const attempt of attempts(question, names)) {
    ({ asked, withDeed } = attempt);
    const rows = await db.select({ id: entries.id }).from(entries).where(fits(db, ownerId, asked, names, today, withDeed)).orderBy(...order);
    ids = rows.map((row) => row.id);
    if (ids.length > 0) break;
  }

  const shown = ids.slice(0, ENTRIES);
  const rows = await db.select().from(entries).where(isOneOf(entries.id, shown)).orderBy(...order);
  const [found, about] = await Promise.all([hydrateEntries(db, ownerId, rows), ids.length > 0 ? thingsAsked(db, ownerId, asked, names, ids) : { hits: [], total: 0 }]);
  return {
    inShort: inShort(asked, found, ids.length, about),
    asked: {
      want: asked.want,
      show: asked.show,
      did: withDeed || !mustShowDeed(asked, names) ? asked.did : "anything",
      workMedium: asked.workMedium,
      reaction: asked.reaction,
      progress: asked.progress,
      from: asked.from,
      to: asked.to,
      names: [...names.map((name) => ({ name: name.name, things: name.things.map(summary) })), ...asked.unknown.map((name) => ({ name, things: [] }))],
      words: [...(asked.tags ?? []), ...asked.words.filter((word) => !asked.unknown.some((name) => words(name).includes(word)))],
      best: asked.best,
    },
    entries: found,
    total: ids.length,
    things: about.hits,
    thingTotal: about.total,
  };
}

/** The people, places, dishes or works that are the answer, or that it takes to tell several of one name apart. */
async function thingsAsked(db: Db, ownerId: string, asked: Asked, names: readonly Name[], entryIds: readonly string[]): Promise<{ hits: ThingHit[]; total: number }> {
  const howFor = (kind: ThingKind) => and(howLinked(kind, asked.did), kindJudged(asked) === kind ? judged(asked) : undefined);
  const sortFor = (kind: ThingKind) => and(eq(things.kind, kind), kind === "work" ? ofSort(asked) : undefined);
  const find = async (kind: ThingKind, ids: readonly string[], where?: SQL) => {
    const how = howFor(kind);
    const which = and(sortFor(kind), where);
    const hits = await thingHits(db, ownerId, { where: which, best: asked.best, limit: THINGS, among: { entryIds: ids, how } });
    if (hits.length < THINGS) return { hits, total: hits.length };
    const [all] = await db
      .select({ total: countDistinct(entryLinks.thingId) })
      .from(entryLinks)
      .innerJoin(things, eq(things.id, entryLinks.thingId))
      .where(and(eq(things.ownerId, ownerId), which, isOneOf(entryLinks.entryId, ids), how));
    return { hits, total: all?.total ?? hits.length };
  };
  const these = (list: readonly LogName[]) => isOneOf(things.id, list.map((thing) => thing.id));
  /** Those that go by the name itself, and not by the city they are in. */
  const byName = (name: Name) => name.things.filter((thing) => thing.called.some((other) => within(words(name.name), words(other))));

  // How it was: what you said about the dish, the film or the place.
  if (asked.how) {
    const it = (["dish", "work", "place"] as const).map((kind) => names.find((name) => name.kind === kind)).find((name) => name !== undefined);
    if (it) return find(it.kind, entryIds, these(it.things));
  }

  const kind = KIND_SHOWN[asked.show];
  if (kind) {
    // "Who was there with Dana" is after the others, unless she is the only one there is.
    const known = kind === "person" || kind === "place" ? names.filter((name) => name.kind === kind).flatMap(byName) : [];
    // For the first time only the entry it happened in counts, and that is the first one that has such a thing.
    let ids = entryIds;
    if (asked.want === "first") {
      const has = await db
        .selectDistinct({ id: entryLinks.entryId })
        .from(entryLinks)
        .innerJoin(things, eq(things.id, entryLinks.thingId))
        .where(and(isOneOf(entryLinks.entryId, entryIds), sortFor(kind), howFor(kind)));
      const having = new Set(has.map((row) => row.id));
      ids = entryIds.filter((id) => having.has(id)).slice(0, 1);
    }
    const others = known.length > 0 ? await find(kind, ids, sql`not ${these(known)}`) : null;
    return others && others.total > 0 ? others : find(kind, ids);
  }

  const several = await Promise.all(names.map((name) => ({ name, called: byName(name) })).filter(({ called }) => called.length > 1).map(({ name, called }) => find(name.kind, entryIds, these(called))));
  const shared = several.filter(({ total }) => total > 1);
  return { hits: shared.flatMap(({ hits }) => hits), total: shared.reduce((sum, { total }) => sum + total, 0) };
}

function inShort(asked: Asked, found: readonly EntryDTO[], total: number, about: { hits: ThingHit[]; total: number }): InShort {
  const [entry] = found;
  if (!entry) return { type: "nothing" };
  // The words of a name nobody goes by can turn up in an entry about something else, so that is for you to judge.
  if (asked.unknown.length > 0) return { type: "found" };
  if (asked.how) return about.hits.length === 1 && about.hits[0] ? { type: "how", reaction: about.hits[0].reaction } : { type: "found" };
  if (asked.want === "count") return { type: "count", count: asked.show === "entries" ? total : about.total };
  if (asked.want === "list") return { type: "found" };
  // You did it, and the log does not say when.
  if (asked.show === "entries") return entry.date === UNKNOWN_DATE ? { type: "found" } : { type: "when", date: entry.date };
  const last = about.hits[0]?.last;
  if (!last) return { type: "found" };
  return { type: "which", things: about.hits.filter((hit) => hit.last?.entryId === last.entryId).map(summary), date: last.date };
}
