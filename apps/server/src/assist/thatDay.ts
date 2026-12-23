import { type ExtractedLink, type SaidWhen, saidWhen } from "@clio/schema";
import type { StoredExchange } from "../db/schema.ts";
import { sentencesOf } from "./oldNoteRules.ts";
import type { Assistant, AssistantProblem, AssistantRequest } from "./provider.ts";
import { asker } from "./read.ts";

/**
 * A note speaks of other days too: tickets for a show in February, an old
 * photo, what someone did years ago. A small model finds the people in it and
 * forgets when that was, and then "When did I last see Dana?" is wrong. Asked
 * about nothing else, it knows. So everything found in a note that may be about
 * another day is held against the note once more.
 */

const INSTRUCTIONS = `Someone wrote a note about their day. After it come statements about the writer, numbered. Say for each one when it is true, going by the note:

- today: it happened on the day of the note.
- before: it happened at an earlier time, like in a memory, an old photo or a story from years ago.
- later: it is a plan, a ticket or an invitation for another day.
- never: the note does not say that the writer did this. The person or thing only comes up, or it is about somebody else.

First copy the few words of the note that say it, as "words".`;

/** Whoever writes about old photos looks back all the time and means that very day. What was on another one is "years later". */
export const LOOKING_BACK = `Someone looked at old photos of one day and wrote a few words about that day. After the words come statements, numbered. Say for each one when it is true, going by the words:

- today: it is true of the day of the photos. Most of it is, also when the words begin with "I remember" or "back when". Whoever is in a photo, took it, or did something that day was there.
- before: it was only true on an earlier day, like "the week before" or "he had left the year before".
- later: it was only true on a later day, like "two years later" or "ever since".
- never: it is not true of any of them. The person or thing only comes up.

First copy the few words that say it, as "words".`;

/** Words that hint at another day. A note without any of them is about its own. */
const HINT =
  /\b(?:when|where|since|ago|last|first|next|used to|remember\w*|remind\w*|forg[eo]t\w*|back (?:then|in|when)|years?|months?|weeks?|childhood|college|school|kid|little|old|once|always|never|before|until|will|won['’]t|going to|gonna|would|should|could|might|wants?|wanted|hop(?:e|es|ed|ing)|plan(?:s|ned|ning)?|tickets?|book(?:ed|ing)|reserv\w+|invit\w+|sign(?:ed|ing)? up|appointment|deposit|tomorrow|soon|coming|upcoming|later|told|says?|said|recommend\w*|suggest\w*|rav(?:es?|ed|ing)|begg(?:ed|ing)|talk(?:s|ed|ing)? about|ask(?:s|ed|ing)? (?:for|about)|stor(?:y|ies)|pictures?|photos?|dream\w*|miss(?:ed|ing)?|thinking|thought|wish\w*|in (?:january|february|march|april|may|june|july|august|september|october|november|december)|(?:19|20)\d\d)\b|['’]ll\b/i;

export const mayBeElsewhen = (text: string) => HINT.test(text);

const BY: Record<string, (name: string) => string> = {
  call: (name) => `The writer talked to ${name} on the phone.`,
  video: (name) => `The writer had a video call with ${name}.`,
  message: (name) => `The writer and ${name} wrote to each other.`,
};
const DID: Partial<Record<ExtractedLink["role"], string>> = { with: "was with", at: "was at", ate: "ate", drank: "drank", watched: "watched", read: "read", listened: "listened to", played: "played" };

function statementOf({ role, name, medium }: ExtractedLink, aboutPhotos: boolean, isTown: boolean): string {
  if (aboutPhotos && role === "with") return `${name} was there.`;
  if (isTown) return `The writer was in ${name}.`;
  const afar = role === "with" && medium ? BY[medium] : undefined;
  return afar ? afar(name) : `The writer ${DID[role] ?? role} ${name}.`;
}

export const whenRequest = (text: string, links: readonly ExtractedLink[], aboutPhotos = false, towns: readonly ExtractedLink[] = []): AssistantRequest => ({
  shape: "when",
  instructions: aboutPhotos ? LOOKING_BACK : INSTRUCTIONS,
  text: `<note>\n${text}\n</note>\n<statements>\n${links.map((link, at) => `${at + 1}. ${statementOf(link, aboutPhotos, towns.includes(link))}`).join("\n")}\n</statements>`,
});

/** "I promised him a hot dog", "he's flying in for it": the very words it goes by speak of something still to come. */
const PROMISED = /\bpromis(?:e[ds]?|ing)\b/i;
const TO_COME = /(?:\b(?:am|is|are)|['’](?:m|s|re))\s+(?:\p{L}+ly |all |both )?(?:going to|gonna|flying in|coming (?:over|to|in|for|on|next)|driving (?:up|down|in)|visiting (?:next|in|on)|bringing)\b|\b(?:will|won['’]t|might|hop(?:e|es|ing) to|plan(?:s|ning) (?:to|on)|wants? to|looking forward to)\b|['’]ll\b/iu;
const HAPPENED = /\b(?:\p{L}{3,}ed|saw|met|went|had|ate|drank|did|got|came|made|took|left|spoke|read|flew|drove|ran|told|with)\b/iu;
const isToCome = (words: string) => PROMISED.test(words) || (TO_COME.test(words) && !HAPPENED.test(words));
/** "Grandpa used to call every Sunday". */
const BACK_THEN = /\b(?:used to|always|every|ago|back then|when (?:i|we) (?:was|were))\b/i;
/** "We used to go to Lou's every Friday", next to photos taken there: that day was one of them. */
const OUR_HABIT = /\b(?:we|us|i)\b.*\b(?:used to|always|every)\b|\b(?:used to|always|every)\b.*\b(?:we|us|me)\b/i;
/** "I should call Hannah this weekend", and not "had to call Liam later too". */
const PLANNED = /\b(?:should|must|needs? to|have to|has to|will|won['’]t|going to|gonna|wants? to|remember to|tomorrow|this weekend|next (?:week|weekend|month|year)|plan(?:s|ning)?)\b|['’]ll\b/i;
/** "Mark's visit": the words it goes by say that you met. */
const MEETING = /\b(?:visit(?:ed)?|met|came|breakfast|brunch|lunch|dinner|coffee|drinks|hung out|ran into|bumped into)\b/i;

const WHEN_LATER = "(?:(?:in|for|this|next) (?:january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|fall|autumn|winter)|on (?:mon|tues|wednes|thurs|fri|satur|sun)day|next \\p{L}+|tomorrow|this weekend)";
/** "Tickets for the Big Thief show in February with Priya": whoever stands after that is part of the plan. */
const BOOKED = new RegExp(`\\b(?:tickets?|table|reserv\\p{L}+|booked|signed (?:me |us )?up|invit\\p{L}+)\\b.*\\b${WHEN_LATER}\\b`, "iu");

/** "Tickets for the play Theo keeps asking about", "the cookbook that Nora raved about": why you got it, and not who was there. */
const GOT = /\b(?:tickets?|passes|table|reserv\p{L}+|booked|signed (?:me |us )?up)\b/iu;
const GOT_WHAT = /\b(?:bought|ordered|got|picked up|found)\b(?:(?!\b(?:because|since|so|as|and|while|when|for|but|after|before)\b)[^.!?;,])*\s$/i;
const WISHED = /^(?:\s+(?!and\b|with\b)[\p{L}'’]+){0,4}?\s+(?:want(?:s|ed|ing)?|begg(?:ed|ing)|ask(?:s|ed|ing)|recommend(?:s|ed|ing)|suggest(?:s|ed|ing)|talk(?:s|ed|ing)|rav(?:es?|ed|ing)|sen(?:t|ding)|dream(?:s|ed|t|ing)|told)\b/iu;
/** "It will be fun to see Theo", "I haven't seen Nora since": the very words say that you did not. */
const NOT_YET = /(?:\b(?:will|would|going to|gonna)|['’](?:ll|d)) be (?:\p{L}+ ){1,3}?(?:to|having|seeing)\b[^.!?;]*$|\b(?:can['’]?t|cannot|can hardly) wait (?:to|for)\b[^.!?;]*$|\blooking forward to\b[^.!?;]*$|\b(?:have|has|we['’]ve|i['’]ve)(?:n['’]?t| not| hardly| barely| rarely) (?:really |even |been )*(?:se(?:en|eing)|met|talked|spoken|heard)\b[^.!?;]*$/iu;

const firstOf = (name: string) => (name.split(/\s+/)[0] ?? "").toLowerCase();
const placeOf = (name: string, words: string) => (firstOf(name) === "" ? -1 : words.toLowerCase().indexOf(firstOf(name)));

const flat = (text: string) => text.replace(/\s+/g, " ").trim();

const isWhy = (before: string, after: string) => NOT_YET.test(before) || ((GOT.test(before) || GOT_WHAT.test(before)) && WISHED.test(after));

/** Somebody who only comes up, going by what stands right before and after the name. */
function onlyComesUp(name: string, words: string, text = ""): boolean {
  const its = flat(words).replace(/[.!?…"”]+$/, "");
  const at = placeOf(name, its);
  if (at < 0) return false;
  const [before, after] = [its.slice(0, at), its.slice(at + firstOf(name).length)];
  if (/\bwith\s+$/i.test(before)) return BOOKED.test(before);
  if (BOOKED.test(before) || isWhy(before, after)) return true;
  // The words are often half a sentence ("the show that Theo wanted to see"), and the other half says why: "Got tickets for".
  const sentence = sentencesOf(text).map(flat).find((one) => one.toLowerCase().includes(its.toLowerCase()));
  if (sentence === undefined) return false;
  const from = sentence.toLowerCase().indexOf(its.toLowerCase());
  const clause = sentence.slice(0, from + at).split(/[,;:–—]|\b(?:and|then|but|so|because|while|when)\b/i).at(-1) ?? "";
  return isWhy(clause, after || sentence.slice(from + at + firstOf(name).length));
}

/** Whether something is not of that day, going by the answer, the words it goes by and the note they are from. */
export function isElsewhen({ role, medium, name }: Pick<ExtractedLink, "role" | "medium" | "name">, { when, words }: Pick<SaidWhen, "when" | "words">, text = ""): boolean {
  if (when === "today") return isToCome(words) || (role === "with" && onlyComesUp(name, words, text));
  // Whoever called or wrote did so that day, whatever it was about: "Tessa texted me a picture from 2014".
  const isFromAfar = role === "with" && medium !== null && medium !== "in_person";
  if (when !== "never") return !isFromAfar || (when === "before" ? BACK_THEN : PLANNED).test(words);
  // "The carbonara was cold" does not say who ate it, and nobody else would mention it.
  return role === "with" ? !MEETING.test(words) : role !== "ate" && role !== "drank";
}

/**
 * Which of the things found in a note belong to another day, or to somebody
 * else. None, when nothing can be made of the answer. `unsure` is who the words
 * about old photos only name, and `towns` what the note speaks of like one:
 * those need the answer to say that they were there, or that you were. Of the
 * towns `onTheWay` it is enough that the answer has them on no other day.
 */
export async function notThatDay(
  assistant: Assistant,
  text: string,
  links: readonly ExtractedLink[],
  transcript: StoredExchange[] = [],
  { aboutPhotos = false, unsure = [], towns = [], onTheWay = [] }: { aboutPhotos?: boolean; unsure?: readonly ExtractedLink[]; towns?: readonly ExtractedLink[]; onTheWay?: readonly ExtractedLink[] } = {},
): Promise<Set<ExtractedLink>> {
  // A note about nothing but its own day is only asked about its towns.
  const all = unsure.length > 0 || mayBeElsewhen(text) ? [...links, ...towns] : towns;
  if (all.length === 0) return new Set();
  const answer = await asker(assistant, transcript)
    .ask(whenRequest(text, all, aboutPhotos, towns), saidWhen)
    .catch((problem: AssistantProblem) => {
      if (!problem.invalid) throw problem;
      return null;
    });
  const statements = answer?.reply.statements ?? [];
  return new Set(
    all.filter((link, at) => {
      const said = statements.find(({ number }) => number === at + 1);
      if (!said) return unsure.includes(link) || towns.includes(link);
      if (said.when === "never" && onTheWay.includes(link)) return false;
      if (aboutPhotos) return said.when !== "today" && !(said.when === "before" && !unsure.includes(link) && OUR_HABIT.test(said.words));
      if (isElsewhen(link, said, text)) return true;
      if (said.when !== "today" || link.role !== "with" || placeOf(link.name, said.words) >= 0) return false;
      // Words without the name say little about who was there. The sentence they are from does, or the only one that has the name.
      const named = sentencesOf(text).map(flat).filter((one) => placeOf(link.name, one) >= 0);
      const its = named.find((one) => said.words.trim() !== "" && one.toLowerCase().includes(flat(said.words).replace(/[.!?…]+$/, "").toLowerCase())) ?? (named.length === 1 ? named[0] : undefined);
      return its !== undefined && onlyComesUp(link.name, its);
    }),
  );
}
