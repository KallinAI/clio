import { type ReadDetail, saidDetails, saidOfEach, TAG_STARTERS, type TagValueSave } from "@forget-me-not/schema";
import type { StoredExchange } from "../db/schema.ts";
import { sameNameThings } from "../things.ts";
import { checkEach, eachRequest, FROM_US, TO_US } from "./eachThing.ts";
import { overlookedPresents } from "./given.ts";
import { aboutOf, endOf, EVERYBODY, fullest, heldAgainst, I_WAS_GIVEN, IS_SOMEBODYS, isLeftOut, KIND_OF_ANSWER, onlyAfter, type TagWithDetails } from "./held.ts";
import { type BuiltLink, type KnownThing, literally, nameKey, norm, resolveName, words } from "./match.ts";
import type { Assistant, AssistantProblem, AssistantRequest } from "./provider.ts";
import { asker } from "./read.ts";

/**
 * What a note says for the details of a tag it has: "Got Mom a blanket for
 * Christmas" is a gift, from me, to Mom. The model copies the words of the note
 * for each detail, and rules hold them against the note. No database, and
 * nothing here knows one tag from another, except by what is said of its details.
 */

const INSTRUCTIONS = `Someone writes short notes about their day and tags them. Each tag has a few details. Fill in what a note says for each detail of its tag.

- Copy the words from the note, and only the few that answer it.
- "me" is the one who wrote the note. When they gave, did or got it themselves, the answer is "me".
- When there are several, list each one by itself.
- Leave the list of a detail empty when the note does not say it. Never guess.

Example: a note with the tag "gift": "Got Tom a red scarf for his birthday, he wore it all evening. Lena laughed."
{"details":[{"detail":"What it is","said":["red scarf"]},{"detail":"From","said":["me"]},{"detail":"To","said":["Tom"]},{"detail":"Occasion","said":["birthday"]}]}

Example: a note with the tag "gift": "Tom's mother sent us two jars of honey."
{"details":[{"detail":"What it is","said":["two jars of honey"]},{"detail":"From","said":["Tom's mother"]},{"detail":"To","said":["me"]},{"detail":"Occasion","said":[]}]}

Example: a note with the tag "gift": "Xmas: Tom - red gloves, Lena - a ring"
{"details":[{"detail":"What it is","said":["red gloves","a ring"]},{"detail":"From","said":["me"]},{"detail":"To","said":["Tom","Lena"]},{"detail":"Occasion","said":["Xmas"]}]}

Example: a note with the tag "sailing": "Two hours out on the water with Lena, hardly any wind."
{"details":[{"detail":"Boat","said":[]},{"detail":"With","said":["Lena"]},{"detail":"How long","said":["Two hours"]}]}`;

export const detailRequest = (text: string, { name, details }: TagWithDetails): AssistantRequest => ({
  shape: "details",
  instructions: INSTRUCTIONS,
  text: `<note tag="${name}">\n${text}\n</note>\n<details>\n${details.map((one) => `- ${one.name}: ${aboutOf(name, one.name) ?? KIND_OF_ANSWER[one.kind]}`).join("\n")}\n</details>`,
});

/** More than this for one detail is not an answer. */
const MOST_SAID = 8;

/** "Last fall" and "May" say when it was, and that is no answer to anything else. */
const ONLY_WHEN = /^(?:(?:last|this|next|every|each) (?:night|week|weekend|month|year|spring|summer|fall|autumn|winter)|(?:(?:last|this|next|every|each) )?(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may|june|july|august|september|october|november|december)|yesterday|today|tonight|tomorrow)$/iu;
const ASKS_WHEN = /\b(?:when|date|day|time|year|season|month|since|until|by|back|due|start(?:ed)?|end(?:ed)?|often)\b/i;
/** Dinner is no occasion for a present, and neither is "opened presents". A "goodbye present" is for a goodbye. */
const ASKS_OCCASION = /\boccasion\b/i;
const NO_OCCASION = /^(?:breakfast|brunch|lunch|dinner|supper|coffee|drinks|(?:(?:open|unwrap|wrap|trad|swap|exchang|bring|buy|mail|send)\p{L}*\s+|(?:got|gave|bought|brought|sent)\s+)?(?:gifts?|presents?)(?:\s.+)?)$/iu;
/** "Because she's always cold" says how somebody is. "It's Christmas" says what day it is. */
const HOW_THEY_ARE = "(?:i|you|he|she|we|they)(?:['’](?:m|s|re)| (?:am|is|are|was|were)) ";
const ITS_PRESENT = /\s+(?:gifts?|presents?)$/i;
/** Nor does "at the lake house", unless a place is asked for. */
const ONLY_WHERE = /^at (?:the|my|our|his|her|their|\p{Lu}\p{L}*['’]s)(?!\p{L})/iu;
const ASKS_WHERE = /\b(?:where|seats?|spot|place|location|room|table|section|side|position|area)\b/i;
const ASKS_SOURCE = /\b(?:where|from|shop|store|source|origin|brand|maker|seller|bought|got)\b/i;
/** Whether it answers something else than what is asked. "From the village fair" says where it came from. */
const isBeside = (said: string, detail: string, text: string) =>
  (ONLY_WHEN.test(said) && !ASKS_WHEN.test(detail)) || (ONLY_WHERE.test(said) && !ASKS_WHERE.test(detail)) || (!ASKS_SOURCE.test(detail) && onlyAfter("from (?:the |an? )", said, text));
/** Next to another answer, "with Tessa" is who came along, and "the one with the gold lid" or "mine are green" says which one it is. */
const isWithIt = (said: string, text: string) => (/^\p{Lu}/u.test(said) && onlyAfter("with ", said, text)) || onlyAfter("one with (?:the |an? )?", said, text) || onlyAfter("(?:mine|ours|his|hers|theirs|they|it) (?:is|are|was|were) ", said, text);

/** "Two wine glasses and a corkscrew" are two things, "mac and cheese" is one. */
const apart = (said: string) => said.split(/,?\s+and\s+(?=(?:a|an|the|some|two|three|four|five|six|my|his|her|their)\s)/i);

/** "Got her a kettle, the red one" tells of one thing. In small letters: Air Force Ones are shoes. */
const POINTS_BACK = /^ones?(?=$|\s+(?:with|that|which|who|from|in|on|at|for|by|I|we|he|she|they|you|\p{Lu}\p{L}*)(?!\p{L}))|(?<!\p{L})ones?$/u;

const BEFORE_NAMES = /^(?:my|our|and|n|aunt|auntie|uncle|cousin|mr|mrs|ms|miss|dr)$/;
/** "Aunt Carol's birthday" is a birthday, once it is said that the gift is for her, and so is "omars bday". "Her grandmother's jam" is a jam all the same. */
function withoutWhose(said: string, named: readonly string[]): string {
  const [whole = "", whose = ""] = /^(.{1,60}?)['’]?s\s+(?=\S)/u.exec(said) ?? [];
  const theirs = words(whose).filter((word) => !BEFORE_NAMES.test(word));
  const all = named.flatMap(words);
  return theirs.length > 0 && theirs.every((word) => all.includes(word) || all.includes(`${word}s`)) ? said.slice(whole.length) : said;
}

const THEIR_DAY = "(?:\\d+\\p{L}* )?(?:birthday|b-?day|anniversary|graduation|wedding|(?:baby |bridal )?shower|retirement|housewarming|\\d+(?:st|nd|rd|th))";
/** "She gave me a candle too": then it went the other way after all. */
const GAVE_BACK = /\b(?:gave|got|gotten|brought|sent|made|handed|bought|from) (?:me|us|her|him|them)\b/i;

/** "Aunt Carol's birthday, a ceramic bird" is for her. A small model has it from her. */
function whoseDay(said: ReadDetail[], text: string, { details }: TagWithDetails): ReadDetail[] {
  const [from, to] = ["From", "To"].map((name) => details.find((one) => one.kind === "person" && norm(one.name) === norm(name))?.name);
  const at = (detail: string | undefined) => said.filter((one) => one.detail === detail);
  if (!from || !to || GAVE_BACK.test(text) || at(to).some((one) => one.words !== "me" && one.words !== "us")) return said;
  const isTheirs = ({ words: name }: ReadDetail) => new RegExp(`(?<!\\p{L})${literally(name)}['’]s ${THEIR_DAY}(?!\\p{L})`, "iu").test(text) && endOf(text, name, []) !== "from";
  if (at(from).length === 0 || !at(from).every(isTheirs)) return said;
  const turned = said.map((one) => (one.detail === from ? { ...one, detail: to } : one.detail === to ? { ...one, detail: from } : one));
  return details.flatMap(({ name }) => turned.filter(({ detail }) => detail === name));
}

const I_GAVE = /(?<!\p{L})(?:I(?:['’](?:ve|d)| have| had)? (?:(?:also|just|finally|\p{Ll}+ly) )?(?:g(?:av|iv)en?|got|bought|brought|made|built|sent|knit(?:ted)?|found|ordered|chose|picked)|from me)(?!\p{L})/u;
const TO_ME = /\b(?:for|to|g(?:av|va)e|got|gets?|sent|mailed|left|brought|bought|made|knit(?:ted)?|handed|slipped) me(?!\p{L})/iu;
/** "The neighbors left us a tin of toffees": the model has it for me. Of several things `checkEach` says so for each. */
function meOrUs(said: ReadDetail[], text: string): ReadDetail[] {
  const isUs = { from: FROM_US.test(text) && !I_GAVE.test(text), to: TO_US.test(text) && !TO_ME.test(text) };
  return said.map((one) => (one.kind === "person" && one.words === "me" && isUs[norm(one.detail) as "from" | "to"] ? { ...one, words: "us" } : one));
}

/** Holds what a model says against the note. */
export function checkDetails(found: readonly { detail: string; said: readonly string[] }[], text: string, tag: TagWithDetails): ReadDetail[] {
  const people = tag.details.filter(({ kind }) => kind === "person");
  const named = found.filter(({ detail }) => people.some(({ name }) => norm(name) === norm(detail))).flatMap(({ said }) => said);
  const all = tag.details.flatMap(({ name, kind }) => {
    const its = found.filter(({ detail }) => norm(detail) === norm(name)).flatMap(({ said }) => said);
    const held = its.flatMap(apart).flatMap((said) => heldAgainst(said, kind, text) ?? []);
    const isNamed = held.some((said) => !EVERYBODY.test(said) && said !== "me" && said !== "us");
    const isOccasion = kind === "words" && ASKS_OCCASION.test(name);
    // "My birthday present, a kite" is a kite, and by itself nobody knows what it was.
    const inWords = isOccasion ? held.filter((said) => !NO_OCCASION.test(said) && !onlyAfter(HOW_THEY_ARE, said, text)).map((said) => said.replace(ITS_PRESENT, "")) : held.filter((said) => !ITS_PRESENT.test(said));
    const kept = fullest(kind === "words" ? inWords.map((said) => withoutWhose(said, named)).filter((said) => !isBeside(said, name, text)) : held.filter((said) => kind !== "person" || !(isLeftOut(said, text) || (isNamed && EVERYBODY.test(said)))));
    const itself = kept.filter((said) => !(POINTS_BACK.test(said) || (kind === "words" && isWithIt(said, text))));
    return (itself.length > 0 ? itself : kept).slice(0, MOST_SAID).map((said) => ({ tag: tag.name, detail: name, kind, words: said }));
  });
  // Nobody is at both ends: "the necklace for our anniversary" is from me, and to somebody it does not name.
  const isOnlyMe = (name: string) => all.some(({ detail }) => detail === name) && all.every(({ detail, words: said }) => detail !== name || said === "me");
  const onlyMe = tag.details.filter(({ name }) => isOnlyMe(name)).map(({ name }) => name);
  const wrong = norm(onlyMe[0] ?? "") === "from" && onlyMe.length > 1 && I_WAS_GIVEN.test(text) ? onlyMe.slice(0, 1) : onlyMe.slice(1);
  return whoseDay(all.filter(({ detail }) => !wrong.includes(detail)), text, tag);
}

/** The details to fill in for a tag: the ones it has in this log, or those it will come with once it is there. */
export function withDetails(name: string, own: readonly { name: string; details?: TagWithDetails["details"] }[]): TagWithDetails | null {
  const called = (one: { name: string }) => norm(one.name) === norm(name);
  const details = own.find(called)?.details ?? TAG_STARTERS.find(called)?.details ?? [];
  return details.length > 0 ? { name, details } : null;
}

/**
 * What an entry is to say for the details of its tags. A name stands for
 * whoever goes by it among the links of that entry, or else in the log. One that
 * could be several, or nobody the log knows, stays a word: nobody is made for a detail.
 */
export function tieDetails(said: readonly ReadDetail[], linked: readonly BuiltLink[], mine: readonly KnownThing[], decided: Record<string, string>): TagValueSave[] {
  return said.map(({ tag, detail, kind, words: name, set = 0 }) => {
    const asWords = { tag, detail, words: name, set };
    if (kind === "words" || name === "me" || name === "us") return asWords;
    const want = { kind, name, placeId: null };
    const on = linked.find(({ link, key }) => key.startsWith(nameKey(want)) || (link.thing.kind === kind && norm(link.thing.name) === norm(name)));
    if (on) return { tag, detail, thingId: on.link.thing.id, set };
    // A dish belongs to its place, which is not known here.
    if (kind === "dish" || (kind === "person" && IS_SOMEBODYS.test(name))) return asWords;
    const found = resolveName(mine, want, decided[nameKey(want)]);
    // "Paddington 2" is not "Paddington".
    if (found.type !== "known" || (kind === "work" && sameNameThings([found.thing], want).length === 0)) return asWords;
    return { tag, detail, thingId: found.thing.id, set };
  });
}

/** With what a first answer read past (`added`), for a tag of what goes from somebody to somebody. */
function withOverlooked(flat: readonly ReadDetail[], text: string, tag: TagWithDetails): { all: ReadDetail[]; added: string[] } {
  const [first] = tag.details;
  const people = tag.details.filter(({ name, kind }) => kind === "person" && /^(?:from|to)$/i.test(name));
  if (first?.kind !== "words" || people.length < 2) return { all: [...flat], added: [] };
  const all = [...flat];
  const added: string[] = [];
  const isThing = ({ detail }: ReadDetail) => detail === first.name;
  const placeOf = (said: string) => text.toLowerCase().indexOf(said.toLowerCase());
  for (const { said, at } of overlookedPresents(text, all.filter(isThing).map((one) => one.words), flat.filter(({ kind }) => kind === "person").map((one) => one.words))) {
    if (all.filter(isThing).length >= MOST_SAID) break;
    const after = all.findIndex((one) => !isThing(one) || placeOf(one.words) > at);
    all.splice(after < 0 ? all.length : after, 0, { tag: tag.name, detail: first.name, kind: first.kind, words: said });
    added.push(said);
  }
  return { all, added };
}

/** A model that stops halfway is asked again, but not for ever. */
const MOST_ROUNDS = 3;

/** What a note says for the details of one of its tags. Nothing, when nothing can be made of the answer. */
export async function readDetails(assistant: Assistant, text: string, tag: TagWithDetails, transcript: StoredExchange[] = []): Promise<ReadDetail[]> {
  if (tag.details.length === 0) return [];
  const ask = asker(assistant, transcript).ask;
  const unlessInvalid = (problem: AssistantProblem) => {
    if (!problem.invalid) throw problem;
    return null;
  };
  const answer = await ask(detailRequest(text, tag), saidDetails).catch(unlessInvalid);
  if (!answer) return [];
  const flat = checkDetails(answer.reply.details, text, tag);
  const [first] = tag.details;
  const { all, added } = withOverlooked(flat, text, tag);
  const things = all.filter(({ detail }) => detail === first?.name).map(({ words: said }) => said);
  if (things.length < 2 || tag.details.length < 2) return meOrUs(flat, text);
  // Told all at once, who gave what to whom is lost. A small model may stop halfway through, and is asked about the others then.
  const told: Awaited<ReturnType<typeof askEach>> = [];
  const askEach = async (left: readonly { thing: string; number: number }[]) =>
    ((await ask(eachRequest(text, tag, left.map(({ thing }) => thing)), saidOfEach).catch(unlessInvalid))?.reply.each ?? []).flatMap((one) => {
      const its = left[one.number - 1];
      return its ? [{ ...one, number: its.number }] : [];
    });
  for (let round = 0; round < MOST_ROUNDS; round++) {
    const left = things.map((thing, at) => ({ thing, number: at + 1 })).filter(({ number }) => !told.some((one) => one.number === number));
    const found = left.length > 0 ? await askEach(left) : [];
    if (found.length === 0) break;
    told.push(...found);
  }
  return checkEach(told, all, text, tag, added) ?? meOrUs(flat, text);
}
