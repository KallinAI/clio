import { type ExtractedLink, type SaidWhen, saidWhen } from "@clio/schema";
import type { StoredExchange } from "../db/schema.ts";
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

/** Words that hint at another day. A note without any of them is about its own. */
const HINT =
  /\b(?:when|where|since|ago|last|first|next|used to|remember\w*|remind\w*|forg[eo]t\w*|back (?:then|in|when)|years?|months?|weeks?|childhood|college|school|kid|little|old|once|always|never|before|until|will|won['’]t|going to|gonna|would|should|could|might|wants?|wanted|hop(?:e|es|ed|ing)|plan(?:s|ned|ning)?|tickets?|book(?:ed|ing)|reserv\w+|invit\w+|sign(?:ed|ing)? up|appointment|deposit|tomorrow|soon|coming|upcoming|later|told|says?|said|stor(?:y|ies)|pictures?|photos?|dream\w*|miss(?:ed|ing)?|thinking|thought|wish\w*|in (?:january|february|march|april|may|june|july|august|september|october|november|december)|(?:19|20)\d\d)\b|['’]ll\b/i;

export const mayBeElsewhen = (text: string) => HINT.test(text);

const BY: Record<string, (name: string) => string> = {
  call: (name) => `The writer talked to ${name} on the phone.`,
  video: (name) => `The writer had a video call with ${name}.`,
  message: (name) => `The writer and ${name} wrote to each other.`,
};
const DID: Partial<Record<ExtractedLink["role"], string>> = { with: "was with", at: "was at", ate: "ate", drank: "drank", watched: "watched", read: "read", listened: "listened to", played: "played" };

function statementOf({ role, name, medium }: ExtractedLink): string {
  const afar = role === "with" && medium ? BY[medium] : undefined;
  return afar ? afar(name) : `The writer ${DID[role] ?? role} ${name}.`;
}

export const whenRequest = (text: string, links: readonly ExtractedLink[]): AssistantRequest => ({
  shape: "when",
  instructions: INSTRUCTIONS,
  text: `<note>\n${text}\n</note>\n<statements>\n${links.map((link, at) => `${at + 1}. ${statementOf(link)}`).join("\n")}\n</statements>`,
});

/** "I promised him a hot dog", "he's flying in for it": the very words it goes by speak of something still to come. */
const PROMISED = /\bpromis(?:e[ds]?|ing)\b/i;
const TO_COME = /(?:\b(?:am|is|are)|['’](?:m|s|re))\s+(?:\p{L}+ly |all |both )?(?:going to|gonna|flying in|coming (?:over|to|in|for|on|next)|driving (?:up|down|in)|visiting (?:next|in|on)|bringing)\b|\b(?:will|won['’]t|might|hop(?:e|es|ing) to|plan(?:s|ning) (?:to|on)|wants? to|looking forward to)\b|['’]ll\b/iu;
const HAPPENED = /\b(?:\p{L}{3,}ed|saw|met|went|had|ate|drank|did|got|came|made|took|left|spoke|read|flew|drove|ran|told|with)\b/iu;
const isToCome = (words: string) => PROMISED.test(words) || (TO_COME.test(words) && !HAPPENED.test(words));
/** "Grandpa used to call every Sunday". */
const BACK_THEN = /\b(?:used to|always|every|ago|back then|when (?:i|we) (?:was|were))\b/i;
/** "I should call Hannah this weekend", and not "had to call Liam later too". */
const PLANNED = /\b(?:should|must|needs? to|have to|has to|will|won['’]t|going to|gonna|wants? to|remember to|tomorrow|this weekend|next (?:week|weekend|month|year)|plan(?:s|ning)?)\b|['’]ll\b/i;
/** "Mark's visit": the words it goes by say that you met. */
const MEETING = /\b(?:visit(?:ed)?|met|came|breakfast|brunch|lunch|dinner|coffee|drinks|hung out|ran into|bumped into)\b/i;

/** Whether something is not of that day, going by the answer and the words it goes by. */
export function isElsewhen({ role, medium }: Pick<ExtractedLink, "role" | "medium">, { when, words }: Pick<SaidWhen, "when" | "words">): boolean {
  if (when === "today") return isToCome(words);
  // Whoever called or wrote did so that day, whatever it was about: "Tessa texted me a picture from 2014".
  const isFromAfar = role === "with" && medium !== null && medium !== "in_person";
  if (when !== "never") return !isFromAfar || (when === "before" ? BACK_THEN : PLANNED).test(words);
  // "The carbonara was cold" does not say who ate it, and nobody else would mention it.
  return role === "with" ? !MEETING.test(words) : role !== "ate" && role !== "drank";
}

/** Which of the things found in a note belong to another day, or to somebody else. None, when nothing can be made of the answer. */
export async function notThatDay(assistant: Assistant, text: string, links: readonly ExtractedLink[], transcript: StoredExchange[] = []): Promise<Set<ExtractedLink>> {
  if (links.length === 0 || !mayBeElsewhen(text)) return new Set();
  const answer = await asker(assistant, transcript)
    .ask(whenRequest(text, links), saidWhen)
    .catch((problem: AssistantProblem) => {
      if (!problem.invalid) throw problem;
      return null;
    });
  const statements = answer?.reply.statements ?? [];
  return new Set(
    links.filter((link, at) => {
      const said = statements.find(({ number }) => number === at + 1);
      return said !== undefined && isElsewhen(link, said);
    }),
  );
}
