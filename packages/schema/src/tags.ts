import { z } from "zod";
import type { ThingSummary } from "./api.ts";
import type { EntryPrecision } from "./dates.ts";
import { MOST_PICKED, type ThingHit } from "./log.ts";
import { THING_KINDS } from "./things.ts";

/** What a detail of a tag holds: words, or someone or something from the log. */
export const DETAIL_KINDS = ["words", ...THING_KINDS] as const;
export type DetailKind = (typeof DETAIL_KINDS)[number];

/**
 * Tags are words of your own on an entry, to find all of one kind later. The
 * assistant puts them on by itself, from what a note says: the ones you use,
 * and these to begin with. One of these is only made when something is first
 * tagged with it.
 */
export interface TagStarter {
  name: string;
  /** What it is for, as the model is told. */
  about: string;
  /** The details it comes with, and what the model is told of each. From then on they are yours to change, like those of any other tag. */
  details?: readonly { name: string; kind: DetailKind; about: string }[];
}

export const TAG_STARTERS: readonly TagStarter[] = [
  {
    name: "gift",
    about: "a present that was given, received, made or bought for someone",
    details: [
      { name: "What it is", kind: "words", about: "the present itself" },
      { name: "From", kind: "person", about: "who gave it, made it or bought it" },
      { name: "To", kind: "person", about: "who got it, or will get it" },
      { name: "Occasion", kind: "words", about: "what it was for, such as a birthday or Christmas" },
    ],
  },
  { name: "work", about: "the writer's job: what was done there, meetings, coworkers, the boss, an interview, a new job, a raise" },
  { name: "health", about: "a doctor or a dentist, being sick, pain, an injury, medicine" },
  { name: "exercise", about: "a run, the gym, a swim, a hike or a sport that the writer did" },
  { name: "travel", about: "a trip away from home, a flight, a hotel, or booking one" },
  { name: "home", about: "the writer's house or apartment: repairs, cleaning, furniture, the building, moving" },
  {
    name: "car",
    about: "the writer's car: repairs, tires, gas, insurance",
    details: [
      { name: "What was done", kind: "words", about: "the repair, the service or the part that was replaced" },
      { name: "Cost", kind: "words", about: "the amount of money" },
    ],
  },
  { name: "money", about: "bills, taxes, the bank, a loan, savings" },
  { name: "pet", about: "the writer's dog, cat or other animal" },
  { name: "cooking", about: "something the writer cooked or baked" },
  {
    name: "concert",
    about: "live music the writer went to",
    details: [
      { name: "Who played", kind: "words", about: "the band or the musicians" },
      { name: "Seats", kind: "words", about: "the section, the row or the seat numbers" },
    ],
  },
  { name: "sports", about: "a game or match the writer watched" },
  { name: "party", about: "a party, a wedding, a birthday or another celebration" },
  { name: "holiday", about: "Christmas, Thanksgiving, New Year's Eve and other holidays, and getting ready for them" },
  { name: "news", about: "big news in somebody's life: an engagement, a baby, a death, a new job, a move" },
];

/** A tag that does not belong on an entry. */
export const tagOff = z.object({ tag: z.string().trim().min(1).max(200) });

const id = z.uuid().toLowerCase();

/** One thing a tag can say more about: who a gift is from. Chosen once for the tag, filled in on each entry that has it. */
export interface TagDetailDTO {
  id: string;
  name: string;
  kind: DetailKind;
}

/** Entries to put a tag on, or to take it off. */
export const tagMany = z.strictObject({ entries: z.array(id).min(1).max(MOST_PICKED), on: z.boolean() });
export type TagMany = z.input<typeof tagMany>;

export interface TagManyDTO {
  /** What it is called, which can be in other capitals than it was typed. */
  name: string;
  /** The entries that did not have it, or that did when it came off. The same the other way round takes it back. */
  changed: string[];
}

/** What a tag is called. A comma parts tags where several are typed. */
export const tagName = z.string().trim().min(1).max(60).regex(/^[^#,][^,]*$/, "A tag has no comma in it, and no # in front");

export const detailName = z.string().trim().min(1).max(40);

/**
 * A tag as it should be after saving. What is left out stays as it is. The
 * details are all there will be, in their order. The app makes up the id of a
 * new one, and one that is not among them goes, with what entries say there.
 */
export const tagSave = z
  .strictObject({
    /** Another name for it. */
    name: tagName.optional(),
    /** What it is for, in your own words, which the assistant goes by. Null for nothing. */
    about: z.string().trim().max(200).nullable().optional(),
    /** Whether the assistant leaves it to you. Otherwise it puts the tag on what fits by itself. */
    byHand: z.boolean().optional(),
    details: z.array(z.strictObject({ id, name: detailName, kind: z.enum(DETAIL_KINDS) })).max(12).optional(),
  })
  .superRefine(({ details = [] }, ctx) => {
    details.forEach(({ id: its, name }, at) => {
      if (details.findIndex((one) => one.id === its) !== at) ctx.addIssue({ code: "custom", path: ["details", at, "id"], message: "Used twice" });
      if (details.findIndex((one) => one.name.toLowerCase() === name.toLowerCase()) !== at) ctx.addIssue({ code: "custom", path: ["details", at, "name"], message: `Two details are called "${name}"` });
    });
  });
export type TagSave = z.input<typeof tagSave>;

/**
 * What an entry says for a detail of one of its tags: someone or something from
 * the log, or words, such as "me". The detail goes by its name, because one of a
 * tag that is only made with this save has no id yet.
 *
 * An entry can tell of several things with the same tag: a scarf from Mom and a
 * record from Theo. What has the same `set` goes together. An app that does not
 * know of those leaves it out, and then what was there stays in the set it is in.
 */
export const tagValueSave = z
  .strictObject({
    tag: z.string().trim().min(1).max(60),
    detail: detailName,
    thingId: id.optional(),
    words: z.string().trim().min(1).max(300).optional(),
    set: z.number().int().min(0).max(99).optional(),
  })
  .refine(({ thingId, words }) => (thingId === undefined) !== (words === undefined), { message: "Either something in the log or words" });
export type TagValueSave = z.input<typeof tagValueSave>;

export interface TagValueDTO {
  /** The tag it is about. */
  tag: string;
  detailId: string;
  /** What the detail is called: "From". */
  name: string;
  kind: DetailKind;
  /** Exactly one of these two is there. */
  thing: ThingSummary | null;
  words: string | null;
  /** Which of several things with this tag it is said of, counted from 0. */
  set: number;
}

export interface TagDTO {
  name: string;
  /** What it is for, in your own words. */
  about: string | null;
  /** Only you put it on. The assistant never does by itself. */
  byHand: boolean;
  details: TagDetailDTO[];
  /** How many entries have it. */
  entries: number;
  /** How many people, places, dishes and works have it. */
  others: number;
  /** How many entries from before it the assistant takes it to fit, that you have not said yes or no to yet. */
  older: number;
}

/** An entry from before a tag was there, that the assistant takes it to fit. */
export interface OlderEntryDTO {
  id: string;
  date: string;
  precision: EntryPrecision;
  /** What it was held against: the beginning of its words, or else what was read, eaten and so on. */
  says: string;
  /** What would go with the tag, for its details. */
  details: { name: string; words: string; set: number }[];
}

/** How far the assistant is with looking through older entries for ones that a tag fits, and what it found. */
export interface TagLookDTO {
  /** Whether it can look at all. Not for a tag that is left to you, nor for one with a year in its name that says nothing of what it is for. */
  can: boolean;
  /** How many entries the last look is about, and how many of them it is through with. It is over when these are the same. */
  of: number;
  seen: number;
  /** When that was over. Null while it is going on, and when the assistant never looked. */
  lookedAt: string | null;
  /** What it found, newest first, without what you said yes or no to. */
  found: OlderEntryDTO[];
  /** How many more there are than these. */
  more: number;
}

/** What you say about older entries that a tag may fit: the ones to put it on, and the ones it does not belong on. Or some of those to have back as they were. */
export const olderAnswer = z.union([
  z.strictObject({ put: z.array(id).max(MOST_PICKED), leave: z.array(id).max(MOST_PICKED) }).refine(({ put, leave }) => put.length + leave.length > 0, { message: "Say it of at least one entry" }),
  z.strictObject({ back: z.array(id).min(1).max(2 * MOST_PICKED) }),
]);
export type OlderAnswer = z.input<typeof olderAnswer>;

/** An entry in a list of all that have a tag. */
export interface TaggedDTO {
  id: string;
  date: string;
  precision: EntryPrecision;
  title: string | null;
  /** The beginning of its text. */
  body: string | null;
  /** What it says for the details of this tag, in their order. */
  values: TagValueDTO[];
}

/** Everything with a tag. */
export interface TagPageDTO extends TagDTO {
  /** Newest first. */
  items: TaggedDTO[];
  /** People, places and the rest that have the tag themselves. */
  things: ThingHit[];
  /** The lists that fill themselves from it. */
  lists: { id: string; name: string }[];
}

/** What is said for a detail of a tag, in an entry or in one that is being written. */
interface SaidValue {
  tag: string;
  thing: { name: string } | null;
  words: string | null;
  set: number;
}

/** What is said for a detail: "Mom", "Wool blanket". */
export const valueText = ({ thing, words }: Pick<SaidValue, "thing" | "words">): string => thing?.name ?? words ?? "";

/** What is said of each of several things with one tag, apart: who gave the scarf, and who the record. */
export function bySet<T extends { set: number }>(values: readonly T[]): T[][] {
  const sets = [...new Set(values.map(({ set }) => set))].sort((a, b) => a - b);
  return sets.map((set) => values.filter((value) => value.set === set));
}

/** An entry that tells of several things with a tag is as many lines of a list. */
export const linesOf = <T extends Pick<TaggedDTO, "values">>(entry: T): T[] => (entry.values.length > 0 ? bySet(entry.values).map((values) => ({ ...entry, values })) : [entry]);

const plainWords = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [];
const isWithin = (inner: readonly string[], outer: readonly string[]) => inner.length > 0 && outer.some((_, at) => inner.every((word, step) => outer[at + step] === word));

/** "Blanket" may well be the "wool blanket", and "Sam" Sam Okafor. */
function saysTheSame(one: SaidValue, other: SaidValue): boolean {
  const [a, b] = [plainWords(valueText(one)), plainWords(valueText(other))];
  return isWithin(a, b) || isWithin(b, a);
}

/**
 * What another entry says for the details of its tags, with the sets that it
 * belongs in here once the two are one. What does not speak against each other
 * is the same thing: "gave Mom a blanket" and "the wool blanket was from us
 * both". Anything else stays a thing of its own, or who gave the scarf would
 * have given the record too.
 */
export function setsBeside<T extends SaidValue>(mine: readonly T[], theirs: readonly T[], detailOf: (value: T) => string): T[] {
  const called = (value: T) => detailOf(value).toLowerCase();
  const of = (all: readonly T[], tag: string) => all.filter((value) => value.tag.toLowerCase() === tag);
  /** For every detail that both say something for, some of it is the same. */
  const mayBeOne = (one: readonly T[], other: readonly T[]) =>
    one.filter((value) => other.some((its) => called(its) === called(value))).every((value) => one.some((also) => called(also) === called(value) && other.some((its) => called(its) === called(value) && saysTheSame(also, its))));
  return [...new Set(theirs.map((value) => value.tag.toLowerCase()))].flatMap((tag) => {
    const here = bySet(of(mine, tag));
    let next = Math.max(-1, ...here.flatMap((its) => its.map(({ set }) => set))) + 1;
    return bySet(of(theirs, tag)).flatMap((its) => {
      const at = here.findIndex((one) => mayBeOne(one, its));
      // Two of theirs are two here as well.
      const set = at < 0 ? next++ : (here.splice(at, 1)[0]?.[0]?.set ?? 0);
      return its.map((value) => ({ ...value, set }));
    });
  });
}

/** What is said for each detail, several of one together. */
export function byDetail<T extends { name: string }>(values: readonly T[]): { name: string; values: T[] }[] {
  const found = new Map<string, T[]>();
  for (const value of values) found.set(value.name, [...(found.get(value.name) ?? []), value]);
  return [...found].map(([name, its]) => ({ name, values: its }));
}

/** An entry as one line of a list. It goes by what it says for the first detail of the tag, or else by its own words. */
export function taggedLine({ title, body, values }: TaggedDTO, details: readonly TagDetailDTO[]): { name: string; rest: string[] } {
  const [first] = details;
  const naming = values.filter(({ detailId }) => detailId === first?.id);
  const said = naming.map(valueText).join(", ");
  return {
    name: said ? `${said[0]?.toUpperCase() ?? ""}${said.slice(1)}` : (title ?? body ?? "An entry without words"),
    rest: byDetail(values.filter((value) => !naming.includes(value))).map(({ name, values: its }) => `${name}: ${its.map(valueText).join(", ")}`),
  };
}

/** The tags a model finds a note to be about, each with the words of the note that say so. */
export const notedTags = z.object({ tags: z.array(z.object({ words: z.string(), tag: z.string() })) });
export type NotedTag = z.infer<typeof notedTags>["tags"][number];

/** What a note says for each detail of a tag, copied from it. Nothing, where it does not say. */
export const saidDetails = z.object({ details: z.array(z.object({ detail: z.string(), said: z.array(z.string()) })) });

/** What a note says for the other details of each of several things with the same tag, by their numbers: who gave the scarf, and who the cookbook. */
export const saidOfEach = z.object({ each: z.array(z.object({ number: z.number().int(), words: z.string(), details: saidDetails.shape.details })) });

/** What a note is about: what happened, and the numbers of what fits that among the things it was given to pick from. */
export const noteAbout = z.object({ happened: z.string(), about: z.array(z.number().int()) });

/** What a question about something tagged is after: which of the things it was given it is about, what it says for the details, and the one that is the answer. */
export const askedOfTag = z.object({
  asks: z.string(),
  about: z.number().int(),
  known: z.array(z.object({ detail: z.string(), said: z.string() })),
  wanted: z.string().nullable(),
});

/** Whether tags of somebody's own belong on a note, after saying what each is for and what the note tells of. */
export const fittingTags = z.object({ tags: z.array(z.object({ number: z.number().int(), for: z.string(), tells: z.string(), fits: z.boolean() })) });
