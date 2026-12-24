import { listedNames, type ReadLink, saidWho, type WhoItIs } from "@forget-me-not/schema";
import type { StoredExchange } from "../db/schema.ts";
import { type Named, namesOf } from "./fromPhotos.ts";
import { answerTo, eachOf, withTitle } from "./longNote.ts";
import { literally, norm, SMALL, words } from "./match.ts";
import { isCrowd, isPet, withCapitals } from "./oldNoteRules.ts";
import type { Assistant, AssistantRequest } from "./provider.ts";
import { asker } from "./read.ts";
import { isFamily, isTitle, relationSaid, withoutRelation } from "./relations.ts";

/**
 * Everybody a note names is on its entry, whether they were there or not:
 * whoever a present is for, somebody in a plan or a memory, the author of a
 * book. Who was there is worked out elsewhere (oldNote.ts). Whoever is left
 * after that is `mentioned`, which counts in no "when did I last see them".
 *
 * A model lists the names and says for each who that is, since "Claire" may be
 * a friend or somebody on a show. What it says is held against the note's own
 * words, and nobody is there who is not in them.
 */

const EVERYBODY = `Someone wrote a note about their day. List the name of every person in it, as the note writes it, in the order they come up. Family without a name counts too: "mom", "my brother". So does everyone famous: an author, an actor, a singer, an athlete. Go through the note from the first word to the last, so that nobody is left out. Leave out places, titles, and groups like "the kids".`;

const WHO = `Someone wrote a note about their day. After it come names from it, numbered. Say for each one who or what that is.

- words: the words of the note that tell of them, copied.
- is:
  - famous: a name that most people have heard, or that belongs on a cover, a stage or a screen: an author, actor, singer, composer, athlete, politician or somebody from history. The writer knows of them and has never met them, whatever the note says of them.
  - someone they know: anybody from the writer's own life: family, a friend, somebody at work or at school, a teacher, a neighbor, a doctor, and whoever those talk about.
  - a character: made up, somebody in a film, a show, a book, a play or a game.
  - an animal: a dog, a cat or another pet.
  - no person: a shop, a restaurant, a company, a band, a place, a title or a group.`;

export const everybodyRequest = (told: string): AssistantRequest => ({ shape: "names", instructions: EVERYBODY, text: `<note>\n${told}\n</note>` });
export const whoRequest = (told: string, names: readonly string[]): AssistantRequest => ({
  shape: "who",
  instructions: WHO,
  text: `<note>\n${told}\n</note>\n<names>\n${names.map((name, at) => `${at + 1}. ${name}`).join("\n")}\n</names>`,
});

const PRONOUNS = new Set("i me my mine myself we us our you your he him his she her hers they them their it its who whom someone somebody anyone anybody everyone everybody nobody one ones".split(" "));
/** "Got falafel after n talked": a letter for somebody named already, or for "and". */
const IS_A_LETTER = /^\p{Ll}\.?$/u;
/** The words of a text, also without the "s" of a note that has no apostrophes: "hugos mom". */
const wordsIn = (text: string) => new Set(words(text).flatMap((word) => [word, word.replace(/s$/, "")]));

/** A line of a list without what only says who somebody is. */
const bareName = (name: string) => withoutRelation(name.trim().replace(/['’]s?$/u, "").replace(/[.,:;!?]+$/u, ""));

/** The names in one line of a list. "Hugo's mom" has Hugo's name in it and not hers, and "Dana's boyfriend Rob" has two. */
function namesFrom(listed: string): string[] {
  return listed
    .replace(/["“”()[\]]/g, " ")
    .split(/\s*(?:,|;|\/|&|\+|\band\b)\s*/iu)
    .flatMap((one) => {
      const [, owner, whose = ""] = /^(.+?)['’]s?\s+(.+)$/u.exec(one.trim()) ?? [];
      if (!owner) return [bareName(one)];
      // Somebody else's aunt Carol is not yours.
      const theirs = bareName(whose).replace(/^\p{Ll}\S*\s+(?=\p{Lu})/u, "");
      return [bareName(owner), isFamily(theirs) ? "" : theirs];
    });
}

/** Names whose last s is their own. */
const OWN_S = new Set(
  "agnes alexis amos anders andreas angus atlas atticus augustus bess carlos cass charles chris claus columbus cornelius cyrus darius demetrius dennis des dolores doris elias ellis enis frances francis giles gladys gus hans hayes hughes ignatius ines inês inés iris isis jacques james jens jess jesus joss jules julius kostas klaus lars les lewis lois louis lucas luis lukas mags marcos marcus maris markus marius mathias matias mattias matthias mavis miles mills moses moss nicholas nicolas niklas nikos nils octavius otis phyllis pius rex rhys ross rufus russ silas stavros tess thaddeus thomas titus tobias travis ulises ulysses wes willis yannis".split(" "),
);
/** What follows somebody's name when that is about something of theirs. */
const OF_THEIRS =
  "(?:(?:new|old|first|last|big|little|whole|baby|birthday|wedding|\\d+(?:st|nd|rd|th))\\s+){0,2}(?:place|house|home|flat|apartment|room|office|yard|garage|couch|car|truck|bike|birthday|bday|wedding|shower|party|funeral|graduation|recital|show|game|gig|concert|class|office|desk|dog|cat|baby|bf|gf|kid|kids|hand|hands|voice|face|hair|laugh|recipe|cooking|soup|pie|cake|present|gift|text|call|email|letter|turn|idea|fault|sake|name|surgery|appointment|mom|mum|dad|parents|brother|sister|son|daughter|husband|wife|partner|boyfriend|girlfriend|cousin|nephew|niece|uncle|aunt|grandma|grandpa|friend|friends|family|roommate|boss|job)";

/** "Tamika" for the "tamikas" of "tamikas recital", in a note that leaves out every apostrophe. */
function withoutTheirS(name: string, text: string, people: readonly Named[]): string {
  const bare = name.replace(/s$/i, "");
  const last = words(name).at(-1) ?? "";
  if (bare === name || last.length < 4 || last.endsWith("ss") || OWN_S.has(last) || /\p{L}['’]s(?!\p{L})/iu.test(text)) return name;
  const isMine = (one: string) => people.some((person) => namesOf(person).some((other) => norm(other) === norm(one)));
  if (isMine(name)) return name;
  const its = literally(name);
  const isTheirs = new RegExp(`(?<!\\p{L})${its}\\s+${OF_THEIRS}(?!\\p{L})|\\b(?:at|(?:went|go|goes|going|gone|headed|drove|walked|biked|over|back|round|around) to|(?:home|back) from)\\s+${its}(?=\\s*(?:[.,;:!?)]|$)|\\s+(?:for|after|before|until|till|til|last|this|tonight|today|again|n|and)\\b)`, "iu").test(text);
  return isMine(bare) || isTheirs || new RegExp(`(?<![\\p{L}'’])${literally(bare)}(?![\\p{L}'’])`, "iu").test(text) ? bare : name;
}

/** A name as the note has it, or nothing when it is nobody to look up later. */
function asNamed(name: string, text: string, people: readonly Named[]): string | null {
  if (name === "" || PRONOUNS.has(norm(name)) || IS_A_LETTER.test(name)) return null;
  const isMine = people.some((person) => namesOf(person).some((other) => norm(other) === norm(name)));
  if (!isMine && (isCrowd(name) || isPet(name, text))) return null;
  const there = wordsIn(text);
  const its = name.split(/\s+/);
  // The model finishes a name now and then: only what stands in the note is said.
  const said = its.filter((word) => words(word).every((one) => there.has(one)));
  const isNobody = said.length === 0 || said.every((word) => isTitle(word) || SMALL.has(norm(word)));
  if (isNobody && !isFamily(said.join(" "))) return null;
  return withCapitals(withTitle(withoutTheirS(said.join(" "), text, people), text)).replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}

const isPartOf = (short: string, long: string) => words(short).length > 0 && words(short).every((word) => words(long).includes(word));
/** Whether two names in one note are of one person: "Sam" and "Sam Okafor". */
export const isSameName = (one: string, other: string) => isPartOf(one, other) || isPartOf(other, one);

/** Everybody on a list, once and by the longest name they have in it. */
export function everybodyOn(listed: readonly string[], text: string, people: readonly Named[]): string[] {
  const names = [...new Map(listed.flatMap(namesFrom).flatMap((name) => asNamed(name, text, people) ?? []).map((name) => [words(name).join(" "), name])).values()];
  return names.filter((name) => names.filter((other) => other !== name && isPartOf(name, other)).length !== 1);
}

/** "Mags" for the "Mag" of "told mags about the leak", where an s was taken for the one in "hugos mom". */
function withItsS(name: string, named: readonly NamedPerson[], text: string): string {
  const there = new Set(words(text));
  const isIn = (one: string) => words(one).every((word) => there.has(word));
  return (!isIn(name) && named.find((one) => isIn(one.name) && words(one.name).map((word, at) => (words(name)[at] === word ? word : word.replace(/s$/, ""))).join(" ") === words(name).join(" "))?.name) || name;
}

/** Somebody a note names. */
export interface NamedPerson {
  name: string;
  /** Known to everybody, like the author of a book, and not to the writer. */
  isPublic: boolean;
  relationship: string | null;
}

/** Whether the log has somebody by exactly that name, and it is more than a first name that a character could have too. */
const isSettled = (name: string, people: readonly Named[]) => isFamily(name) || (words(name).length > 1 && people.some((person) => namesOf(person).some((other) => norm(other) === norm(name))));

/** Everybody a note names, apart from characters and animals. Fails with an AssistantProblem. */
export async function whoIsNamed(assistant: Assistant, text: string, people: readonly Named[], transcript: StoredExchange[] = []): Promise<NamedPerson[]> {
  if (text.trim() === "") return [];
  const listed = (await answerTo(assistant, everybodyRequest(text), listedNames, transcript))?.names ?? [];
  const names = everybodyOn(listed, text, people);
  const asked = names.filter((name) => !isSettled(name, people));
  const said = new Map<string, WhoItIs>((await eachOf(asked, async () => (await asker(assistant, transcript).ask(whoRequest(text, asked), saidWho)).reply.people)).map(([name, { is }]) => [name, is]));
  return names.flatMap((name) => {
    const relationship = relationSaid(name, text);
    const is = said.get(name) ?? (isSettled(name, people) || relationship !== null ? "someone they know" : null);
    return is === "famous" || is === "someone they know" ? [{ name, isPublic: is === "famous" && relationship === null, relationship }] : [];
  });
}

/** Whether some words name somebody. */
export const isNamedIn = (text: string, name: string): boolean => {
  const there = wordsIn(text);
  return words(name).length > 0 && words(name).every((word) => there.has(word));
};

/** Puts everybody a note names on the entries whose words name them, next to whoever was there. Fails with an AssistantProblem. */
export async function mentionParts(assistant: Assistant, text: string, parts: readonly { words: string; links: ReadLink[] }[], people: readonly Named[], transcript: StoredExchange[] = []): Promise<void> {
  if (parts.length === 0) return;
  const its = (part: (typeof parts)[number]) => part.links.filter(({ kind }) => kind === "person");
  // Entries that share a sentence do not say which of them it names somebody for.
  const isShared = parts.length > 1 && parts.some((part) => part.words === "");
  // "Madison to Minneapolis": you were there, and there is nobody called that unless the note says it once more.
  const towns = parts.flatMap(({ links }) => links.filter(({ isTown }) => isTown));
  const isTown = (name: string) => towns.some((town) => norm(town.name) === norm(name)) && (text.match(new RegExp(literally(name), "giu"))?.length ?? 0) < 2;
  const named = (await whoIsNamed(assistant, text, people, transcript)).filter(({ name }) => !isTown(name));
  for (const link of parts.flatMap(its)) {
    link.name = withItsS(withoutTheirS(link.name, text, people), named, text);
    const relationship = relationSaid(link.name, text) ?? named.find(({ name }) => isSameName(name, link.name))?.relationship;
    if (relationship) link.relationship = relationship;
  }
  for (const { name, isPublic, relationship } of named) {
    if (isShared && parts.some((part) => its(part).some((link) => isSameName(link.name, name)))) continue;
    const telling = parts.filter((part) => isNamedIn(part.words, name));
    for (const part of telling.length > 0 ? telling : isShared ? parts.slice(0, 1) : []) {
      if (its(part).some((link) => isSameName(link.name, name))) continue;
      part.links.push({ role: "mentioned", kind: "person", name, medium: null, detail: {}, ...(isPublic ? { isPublic } : {}), ...(relationship ? { relationship } : {}) });
    }
  }
}
