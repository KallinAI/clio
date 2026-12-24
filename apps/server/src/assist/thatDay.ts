import { type ExtractedLink, type SaidWhen, saidWhen } from "@forget-me-not/schema";
import type { StoredExchange } from "../db/schema.ts";
import { literally, norm } from "./match.ts";
import { isOnShow, sentencesOf, whoDid } from "./oldNoteRules.ts";
import type { Assistant, AssistantProblem, AssistantRequest } from "./provider.ts";
import { cameCold, isPraised } from "./reaction.ts";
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

/** Of an entry it made of the note. "Vera's marathon" is nothing the writer did. */
const didThis = (title: string) => `The writer did this: ${title.trim().replace(/[.!?…]+$/, "")}.`;

export const whenRequest = (text: string, links: readonly ExtractedLink[], aboutPhotos = false, towns: readonly ExtractedLink[] = [], titles: readonly string[] = []): AssistantRequest => ({
  shape: "when",
  instructions: aboutPhotos ? LOOKING_BACK : INSTRUCTIONS,
  text: `<note>\n${text}\n</note>\n<statements>\n${[...links.map((link) => statementOf(link, aboutPhotos, towns.includes(link))), ...titles.map(didThis)].map((line, at) => `${at + 1}. ${line}`).join("\n")}\n</statements>`,
});

/** "I promised him a hot dog", "he's flying in for it": the very words it goes by speak of something still to come. */
const PROMISED = /\bpromis(?:e[ds]?|ing)\b/i;
const TO_COME = /(?:\b(?:am|is|are)|['’](?:m|s|re))\s+(?:\p{L}+ly |all |both )?(?:going to|gonna|flying in|coming (?:over|to|in|for|on|next)|driving (?:up|down|in)|visiting (?:next|in|on)|bringing)\b|\b(?:will|won['’]t|might|hop(?:e|es|ing) to|plan(?:s|ning) (?:to|on)|wants? to|looking forward to)\b|['’]ll\b/iu;
/** "We are finally doing the fringe in August", "got us a room in Leith": arranged, and still to come. */
const ARRANGED = new RegExp(`(?:\\b(?:am|is|are)|['’](?:m|s|re))\\s+(?:\\p{L}+\\s+){0,2}?\\p{L}+ing\\b[^.!?;]*\\b(?:(?:in|for|this|next) (?:january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|fall|autumn|winter)|next \\p{L}+|tomorrow)\\b`, "iu");
const HAPPENED = /\b(?:\p{L}{3,}ed|saw|met|went|had|ate|drank|did|got|came|made|took|left|spoke|read|flew|drove|ran|told|with)\b/iu;
/** "Kendra wants to trade Saturdays so I said fine": it was settled that day. */
const AGREED = /\b(?:so|and|but)\s+(?:i|we)\s+(?:said|told (?:him|her|them)|agreed|answered|replied)\b/i;
const isToCome = (words: string) => !AGREED.test(words) && (PROMISED.test(words) || ARRANGED.test(words) || (TO_COME.test(words) && !HAPPENED.test(words)));
/** "Grandpa used to call every Sunday". */
const BACK_THEN = /\b(?:used to|always|every|ago|back then|when (?:i|we) (?:was|were))\b/i;
/** "We used to go to Lou's every Friday", next to photos taken there: that day was one of them. */
const OUR_HABIT = /\b(?:we|us|i)\b.*\b(?:used to|always|every)\b|\b(?:used to|always|every)\b.*\b(?:we|us|me)\b/i;
/** "I should call Hannah this weekend", and not "had to call Liam later too". */
const PLANNED = /\b(?:should|must|needs? to|have to|has to|will|won['’]t|going to|gonna|wants? to|remember to|tomorrow|this weekend|next (?:week|weekend|month|year)|plan(?:s|ning)?)\b|['’]ll\b/i;
/** "Mark's visit": the words it goes by say that you met. */
const MEETING = /\b(?:sat (?:next to|beside|with|across from|by)|stood (?:next to|beside|with)|(?:talk(?:ed|ing)|chatt(?:ed|ing)|spoke) (?:to|with)|danced with|played with|visit(?:ed)?|met|came|breakfast|brunch|lunch|dinner|coffee|drinks|hung out|ran into|bumped into)\b/i;

const WHEN_LATER = "(?:(?:in|for|this|next) (?:january|february|march|april|may|june|july|august|september|october|november|december|spring|summer|fall|autumn|winter)|on (?:mon|tues|wednes|thurs|fri|satur|sun)day|next \\p{L}+|tomorrow|this weekend)";
/** "Tickets for the Big Thief show in February with Priya": whoever stands after that is part of the plan. */
const BOOKED = new RegExp(`\\b(?:tickets?|table|reserv\\p{L}+|booked|signed (?:me |us )?up|invit\\p{L}+)\\b.*\\b${WHEN_LATER}\\b`, "iu");

/** "Tickets for the play Theo keeps asking about", "the cookbook that Nora raved about": why you got it, and not who was there. */
const GOT = /\b(?:tickets?|passes|table|reserv\p{L}+|booked|signed (?:me |us )?up)\b/iu;
const GOT_WHAT = /\b(?:bought|ordered|got|picked up|found)\b(?:(?!\b(?:because|since|so|as|and|while|when|for|but|after|before)\b)[^.!?;,])*\s$/i;
const WISHED = /^(?:\s+(?!and\b|with\b)[\p{L}'’]+){0,4}?\s+(?:want(?:s|ed|ing)?|begg(?:ed|ing)|ask(?:s|ed|ing)|recommend(?:s|ed|ing)|suggest(?:s|ed|ing)|talk(?:s|ed|ing)|rav(?:es?|ed|ing)|sen(?:t|ding)|dream(?:s|ed|t|ing)|told)\b/iu;
/** "It'll be great to see Theo", "I haven't seen Nora since": the very words say that you did not. */
const NOT_YET = /(?:\b(?:will|would|going to|gonna)|['’](?:ll|d)) be (?:\p{L}+ ){1,3}?(?:to|having|seeing)\b[^.!?;]*$|\b(?:can['’]?t|cannot|can hardly) wait (?:to|for)\b[^.!?;]*$|\blooking forward to\b[^.!?;]*$|\b(?:have|has|we['’]ve|i['’]ve)(?:n['’]?t| not| hardly| barely| rarely) (?:really |even |been )*(?:se(?:en|eing)|met|talked|spoken|heard)\b[^.!?;]*$/iu;

/** "Neha's wedding in January": it is for that, and that is still to come. */
const THEIR_DAY_LATER = new RegExp(`^['’]?s\\s+(?:\\p{L}+\\s+){0,2}?(?:wedding|birthday|b-?day|party|graduation|shower|recital|christening|baptism|anniversary|funeral|visit|move)\\s+(?:is\\s+)?${WHEN_LATER}`, "iu");
/** "Missed Lachie's birthday at the retreat tonight": it was that day, and you were not there. */
const MISSED = /\bmiss(?:ed|ing)\s+(?:my |the )?$/i;

/** What somebody else had. */
const THEIRS = /^\W*(?:(?:and|so|then|but|while)\s+)?(?:she|he|they|(?!(?:I|We|Everyone|Everybody|Both|All)\b)\p{Lu}\p{Ll}+)\s+(?:had|got|ordered|ate|chose|picked|went for)\b|\b(?:somebody|someone)(?: else)?['’]s\b/u;

/** The first word of a name that says something: "Lion" of "The Lion King". */
const firstOf = (name: string) => {
  const all = name.trim().split(/\s+/);
  return (all.find((word) => !/^(?:the|an?)$/i.test(word)) ?? all[0] ?? "").toLowerCase();
};
/** Where a name stands in some words, and "Ann" does not stand in "planned". -1 when it does not. */
const placeOf = (name: string, words: string) => (firstOf(name) === "" ? -1 : words.search(new RegExp(`(?<![\\p{L}\\p{N}])${literally(firstOf(name))}`, "iu")));

const flat = (text: string) => text.replace(/\s+/g, " ").trim();

const isWhy = (before: string, after: string) => NOT_YET.test(before) || ((GOT.test(before) || GOT_WHAT.test(before)) && WISHED.test(after));

/** Somebody who only comes up, going by what stands right before and after the name. */
function onlyComesUp(name: string, words: string, text = ""): boolean {
  const its = flat(words).replace(/[.!?…"”]+$/, "");
  const at = placeOf(name, its);
  if (at < 0) return false;
  const [before, after] = [its.slice(0, at), its.slice(at + firstOf(name).length)];
  // The words are often half a sentence ("with Priya", "the show that Theo wanted to see"), and the other half says why: "Got tickets for".
  const from = (sentence: string) => sentence.toLowerCase().indexOf(its.toLowerCase());
  const sentences = sentencesOf(text).map(flat).filter((sentence) => from(sentence) >= 0);
  const clauseOf = (sentence: string) => sentence.slice(0, from(sentence) + at).split(/[,;:–—]|\b(?:and|then|but|so|because|while|when)\b/i).at(-1) ?? "";
  if (/\bwith\s+$/i.test(before)) return BOOKED.test(before) || (sentences.length > 0 && sentences.every((sentence) => BOOKED.test(clauseOf(sentence))));
  if (BOOKED.test(before) || MISSED.test(before) || THEIR_DAY_LATER.test(after) || isWhy(before, after)) return true;
  const [sentence] = sentences;
  if (sentence === undefined) return false;
  if (THEIR_DAY_LATER.test(sentence.slice(placeOf(name, sentence) + firstOf(name).length))) return true;
  return isWhy(clauseOf(sentence), after || sentence.slice(from(sentence) + at + firstOf(name).length));
}

/** "Kendra wants to trade Saturdays so I said fine": about another day, and you talked. */
const SAID_BACK = /^(?:\s+[^\s.;!?]+){0,12}?[\s,]+(?:and|so|but)\s+(?:i|we)\s+(?:said|told (?:him|her|them)|agreed|answered|replied)\b/iu;
const saidBack = (name: string, text: string) => {
  const at = placeOf(name, text);
  return at >= 0 && SAID_BACK.test(text.slice(at + firstOf(name).length));
};

const THAT_VERY_DAY = /\b(?:today|tonight|this (?:morning|afternoon|evening))\b/i;
const ANOTHER_DAY = /\b(?:tomorrow|tmrw|yesterday|next|last|ago|(?:mon|tues|wednes|thurs|fri|satur|sun)day|weekend|week|month|year|january|february|march|april|june|july|august|september|october|november|december)\b/i;
const LOOKS_BACK = /\b(?:remember\w*|remind\w*|thought|thinking|dream\w*|used to|ago|back (?:then|when|in)|years?|when (?:i|we|he|she|they) (?:was|were)|never)\b/i;
const isOfThatDay = (words: string) => THAT_VERY_DAY.test(words) && !ANOTHER_DAY.test(words);
/** "I had been to Betty's Pies first": before something else of that day. */
const BEFORE_THAT = /^(?!.*\b(?:years?|ago|when (?:i|we) (?:was|were))\b).*\b(?:been|went|stopped|gone)\b[^.!?;]*\b(?:first|beforehand|earlier(?: today)?)\W*$/i;
const piecesOf = (text: string) => sentencesOf(text).flatMap((sentence) => sentence.split(/[,;:–—]\s|\s(?:and|but|so|while|because)\s/));
/** The pieces of its sentences that something is named in: "Mom made her lasagna", and not "and Dad told how they met". */
const piecesWith = (name: string, text: string) => piecesOf(text).filter((piece) => placeOf(name, piece) >= 0);
/** "Kofi's party", "ollies 4th bday": what somebody has a day of. */
const isTheirDay = (name: string, words: string) =>
  new RegExp(`(?<!\\p{L})${literally(firstOf(name))}(?:(?:\\s+\\p{L}+)?['’]s?|s)\\s+(?:[^\\s,.;:!?]+\\s+){0,2}(?:party|birthday|b['’-]?day|shower|wedding|recital|graduation|sleepover|housewarming)\\b`, "iu").test(words);
/**
 * "Nish had a spare ticket for The Thing at the Savoy tonight" is no plan,
 * whatever the model makes of the ticket. And "Amber dropped Wyatt off at seven
 * this morning" is no memory, also where the note goes on about when she was
 * small. "Kofi's party today" says of a party that it was, and he had it.
 */
function settled<T extends Pick<SaidWhen, "when" | "words">>(said: T, link: ExtractedLink | undefined, text: string): T {
  if (said.when === "later" && isOfThatDay(said.words)) return { ...said, when: "today" };
  if (said.when === "never" && link?.role === "with" && isOfThatDay(said.words) && isTheirDay(link.name, said.words)) return { ...said, when: "today" };
  if (said.when === "before" && BEFORE_THAT.test(flat(said.words))) return { ...said, when: "today" };
  const isSaidSo = said.when === "before" && link !== undefined && piecesWith(link.name, text).some((piece) => isOfThatDay(piece) && !LOOKS_BACK.test(piece));
  return isSaidSo ? { ...said, when: "today" } : said;
}

/** "We were going to see The Third Man": and did not. Past a "but" it is about what you did instead. */
const FELL_THROUGH = /\b(?:was|were)(?:n['’]t)? (?:all |both |just |only )?(?:going|supposed|meant|planning|hoping|about) to\b(?:(?!\b(?:but|so|then|instead|ended)\b)[^.!?;])*$/iu;
/** "Three bags that can go to Goodwill now". */
const TO_DO = /\b(?:can|should|must|needs? to|ha(?:ve|s) to|gotta|ought to)\s+(?:\p{L}+ly\s+)?(?:go|get|take|bring|drop|return|donate|give|sell|send)\b(?:(?!\b(?:but|so|then)\b)[^.!?;])*$/iu;
/** "My cousins wanted to show Queen of Katwe on the wall, but the generator gave up". */
const WANTED = /\b(?:wanted|tried|hoped) to (?:show|see|watch|play|put on|go to|get to|eat at|try)\b[^.!?;]*$/i;
const BUT_NOT = /\b(?:but|except|nobody|sold out|cancel\p{L}*|gave up|closed|\p{L}+n['’]t)\b/iu;
/** Whether nothing came of it, or not yet, going by what leads up to its name in the sentence that the words are from. */
function neverCameTo(name: string, words: string, text: string): boolean {
  const its = flat(words).replace(/[.!?…"”]+$/, "").toLowerCase();
  const named = sentencesOf(text).map(flat).filter((sentence) => placeOf(name, sentence) >= 0);
  const from = named.filter((sentence) => its !== "" && sentence.toLowerCase().includes(its));
  const about = from.length > 0 ? from : named;
  return about.length > 0 && about.every((sentence) => {
    const [before, after] = [sentence.slice(0, placeOf(name, sentence)), sentence.slice(placeOf(name, sentence))];
    return FELL_THROUGH.test(before) || TO_DO.test(before) || MAY_PLAY.test(before) || (WANTED.test(before) && BUT_NOT.test(after));
  });
}

const HAD_IT =
  /\b(?:ate|eat(?:ing|en)?|had(?! (?:me|us|him|her|them|to)\b)|having|(?:bought|got|poured|fed|cooked) (?:me|us)|lunch|dinner|breakfast|brunch|supper|snack(?:s|ed|ing)?|dessert|drank|drink(?:s|ing)?|sipp(?:ed|ing)|ordered|shared|split|tried(?! to\b)|devoured|inhaled|finished|(?:bowls?|plates?|helpings?|slices?|cups?|glass(?:es)?|pints?) of|leftovers?|made|cooked|baked|grilled|takeout)\b/i;
const DID_IT =
  /(?<!\b(?:to|never|not|like (?:i|we)['’]?(?:ve| have| had)?|\p{L}+n['’]?t|should|could|would|will|must|might)\s+(?:(?:even|really|actually|ever)\s+)?)\b(?:(?:re)?watch(?:ed|ing)?|saw|seen|(?:re-?)?read(?:ing)?|listen(?:ed|ing)?|heard|play(?:ed|ing|s)?|cheat(?:s|ed)? at|beat (?:me|us|him|her|them) at|(?:going|coming|went|came) back to|finish(?:ed|ing)?|start(?:ed|ing)?|episodes?|eps|chapters?|on (?:repeat|loop)|binged?|won|lost)\b/iu;
const PLAYED = /\b(?:play(?:ed|ing)|rounds?|won|lost|losing|winning)\b/i;
/** "Asked the doctor whether he could still play Mario Kart". */
const MAY_PLAY = /\b(?:can|could|may|might|would|will|should)\s+(?:still\s+|ever\s+|even\s+)?play\s+(?:the\s+)?$/i;
/** "Eating my last tim tams", said of whoever sits at the end of the bed. */
const EATS = /\b(?:ate|eating|had|having|ordered|drank|drinking|finished|finishing|devoured|inhaled)\b(?! (?:me|us|with)\b)/i;
/** "Then chicken stew and rice, then I slept": nothing but that, next in the day. */
const THEN_IT = /^(?:(?:and|so)\s+)?(?:then|after(?:wards| that)?|later)\s+(?:(?:an?|some|the|more|two|three|\d+|a bit of|a lot of)\s+)?(?!(?:i|we|he|she|they|it|you|the|there)\b)(?:\p{L}+\s+){0,2}\p{L}+\W*$/iu;
/** "Six coffees and a gas station egg salad": one more of what was had. */
const ONE_MORE = /^(?:(?:an?|some|two|three|four|five|six|\d+|half)\s|(?!(?:i|we|he|she|they|it|you|u|my|the|this|that|there|then|so|also|later)\b)[^\s]+\s*$)/iu;
/**
 * Whether the note says in so many words that somebody had or did something.
 * "Found peas from 2021" says nothing of eating them, and "taught plate
 * tectonics with frosting" does not either.
 */
function saysSo({ role, name }: Pick<ExtractedLink, "role" | "name">, text: string, names: readonly string[]): boolean {
  // "Dominoes at the Lorne. Norrie was late. We played for two hours."
  if (role === "played" && PLAYED.test(text)) return true;
  const pieces = piecesOf(text);
  const isFood = role === "ate" || role === "drank";
  // "Turkey sandwich.", and nothing else.
  if (isFood && sentencesOf(text).some((sentence) => norm((piecesOf(sentence)[0] ?? "").replace(/[^\p{L}\p{N}]+$/u, "")) === norm(name))) return true;
  // "Dropped my water bottle" is not about the feet in the water.
  const whole = new RegExp(`(?<![\\p{L}\\p{N}])${name.trim().split(/\s+/).map(literally).join("\\s+")}(?![\\p{L}\\p{N}])`, "iu");
  const isWhole = pieces.some((piece) => whole.test(piece));
  const last = literally(name.trim().split(/\s+/).at(-1) ?? "");
  return pieces.some((piece, at) => {
    if (isWhole ? !whole.test(piece) : placeOf(name, piece) < 0) return false;
    // "They came over for canasta and we played until three".
    if (!isFood) return DID_IT.test(`${piece} ${pieces[at + 1] ?? ""}`);
    if (cameCold(last, piece) || isPraised(new RegExp(`(?<!\\p{L})${last}(\\s.*)`, "iu").exec(piece)?.[1] ?? "")) return true;
    const who = whoDid(piece.slice(0, piece.search(new RegExp(last, "iu"))), names);
    // "Me and Omar had the soup" comes in two pieces.
    if (who && !who.isMe && EATS.test(who.did) && !/\b(?:me|i|us|(?:my|me)self)$/i.test(pieces[at - 1] ?? "")) return false;
    const isHad = (one: string) => HAD_IT.test(one) || (THEN_IT.test(one) && new RegExp(`${last}\\W*$`, "iu").test(one) === (one === piece));
    return isHad(piece) || (ONE_MORE.test(piece) && isHad(pieces[at - 1] ?? ""));
  });
}

const EVERY_TIME = /\b(?:every|each) time\b|\bwhenever\b/i;
/** Whether something is not of that day, going by the answer, the words it goes by and the note they are from. */
export function isElsewhen({ role, medium, name }: Pick<ExtractedLink, "role" | "medium" | "name">, { when, words }: Pick<SaidWhen, "when" | "words">, text = ""): boolean {
  // "Nico wants to call him Truck" was said on the phone, and only what it is about is still to come.
  const isFromAfar = role === "with" && medium !== null && medium !== "in_person";
  // "He brings it up every time we talk" is of no call in particular.
  if (isFromAfar && EVERY_TIME.test(words) && !isOfThatDay(words)) return true;
  if (when === "today") return (!isFromAfar && isToCome(words)) || (role === "with" ? onlyComesUp(name, words, text) : neverCameTo(name, words, text));
  if (when === "later" && role === "with" && saidBack(name, text)) return false;
  if (role === "ate" || role === "drank") {
    // Words that are not about the dish say nothing of it. What stands around it does: "the pasta class next month", "Mom made her lasagna, and Dad told how they met in 1978".
    const its = placeOf(name, words) >= 0 ? [] : piecesWith(name, text);
    if (its.length > 0) return its.every(mayBeElsewhen);
    // "She had the duck", "I promised him a hot dog".
    if (when === "never" && (THEIRS.test(words) || isToCome(words))) return true;
  }
  // Whoever called or wrote did so that day, whatever it was about: "Tessa texted me a picture from 2014".
  if (when !== "never") return !isFromAfar || (when === "before" ? BACK_THEN : PLANNED).test(words);
  // "The carbonara was cold" does not say who ate it, and nobody else would mention it.
  return role === "with" ? !MEETING.test(words) : role !== "ate" && role !== "drank";
}

/** "Got the ferry tickets for July", "Finally booked a table": seen to that day, whatever it is for. */
const SEEN_TO =
  /^\W*(?:(?:i|we|i['’]ve|we['’]ve|have|had|and|so|then|also|finally|just|already|anyway|okay|ok|oh|um|uh|yeah|well|today|tonight|earlier|first|now|this (?:morning|afternoon|evening)|\p{L}+ly)\W+)*(?:\p{L}{2,}ed|got|bought|found|paid|put|set|made|sent|wrote|told|went|did|took|spent|gave|built|picked)\b/iu;

/** "Purchased tickets for The National", from "I have two tickets for The National on the ninth of May". */
const ARRANGED_IT = /^\W*(?:bought|purchased|got|ordered|booked|reserved|arranged|scheduled|registered|signed up|secured|sorted|acquired|planned)\b/i;

/** Whether an entry that was made of a note is no part of its day, going by the answer: a wish, a memory, what somebody else did. */
export const isNoneOfIt = ({ when, words }: Pick<SaidWhen, "when" | "words">, title = ""): boolean =>
  when === "today" ? isToCome(words) && !SEEN_TO.test(title) : when === "later" ? !SEEN_TO.test(words) && !ARRANGED_IT.test(title) : true;

/** Now and then a small model copies the name of the answer in place of the note's words, and then it is a guess. */
const IS_NO_ANSWER = /^\W*(?:today|before|later|never|words)?\W*$/i;

/** What of a note is not of its day. */
export interface OtherDays {
  links: ReadonlySet<ExtractedLink>;
  /** What the answer says in so many words was that day. */
  sure: ReadonlySet<ExtractedLink>;
  /** For each entry it was asked about, by where it stands among them, whether it is none of that day. */
  entries: ReadonlyMap<number, boolean>;
}

/**
 * Which of the things found in a note belong to another day, or to somebody
 * else, and which of the entries made of it do. None, when nothing can be made
 * of the answer. `unsure` is who and what the note only names, and `towns` what
 * it speaks of like one: those need the answer to say that they were there, or
 * that you were. Of the towns `onTheWay` it is enough that the answer has them
 * on no other day. `titles` is what the entries are called. The rest is for a
 * long note. `company` is everybody of whom it is known already that you were
 * together: only an answer that has them on another day counts against those.
 * People are asked about by themselves then, since in one long list with
 * everything else more of them were there. `listed` is what no reading of the
 * note has, and only a list of everything it names: more of that was talked of
 * or stood around than was had.
 */
export async function notThatDay(
  assistant: Assistant,
  text: string,
  links: readonly ExtractedLink[],
  transcript: StoredExchange[] = [],
  {
    aboutPhotos = false,
    unsure = [],
    towns = [],
    onTheWay = [],
    titles = [],
    company = null,
    listed = [],
  }: { aboutPhotos?: boolean; unsure?: readonly ExtractedLink[]; towns?: readonly ExtractedLink[]; onTheWay?: readonly ExtractedLink[]; titles?: readonly string[]; company?: readonly ExtractedLink[] | null; listed?: readonly ExtractedLink[] } = {},
): Promise<OtherDays> {
  // A note about nothing but its own day is only asked about its towns, unless it does not say how you were with somebody: "My cousin Vera ran the marathon".
  const mayBe = unsure.length > 0 || mayBeElsewhen(text) || links.some(({ role, medium }) => role === "with" && medium === null);
  const all = mayBe ? [...links, ...towns] : towns;
  // With one entry and nothing in it, there is nothing to choose between.
  const called = mayBe && (all.length > 0 || titles.length > 1) ? titles : [];
  const answers = new Map<ExtractedLink | number, SaidWhen>();
  const askAbout = async (some: readonly ExtractedLink[], entries: readonly string[]) => {
    if (some.length + entries.length === 0) return;
    const answer = await asker(assistant, transcript)
      .ask(whenRequest(text, some, aboutPhotos, towns, entries), saidWhen)
      .catch((problem: AssistantProblem) => {
        if (!problem.invalid) throw problem;
        return null;
      });
    for (const said of answer?.reply.statements ?? []) {
      const about = some[said.number - 1] ?? said.number - 1 - some.length;
      if (company && typeof about !== "number" && about.role === "with" && IS_NO_ANSWER.test(said.words)) continue;
      if (typeof about === "number" ? about >= 0 && about < entries.length : !answers.has(about)) answers.set(about, settled(said, typeof about === "number" ? undefined : about, text));
    }
  };
  if (company) {
    await askAbout(all.filter(({ role }) => role === "with"), []);
    await askAbout(all.filter(({ role }) => role !== "with"), called);
  } else await askAbout(all, called);

  const people = all.filter(({ role }) => role === "with").map(({ name }) => name);
  const others = new Set(
    all.filter((link) => {
      const said = answers.get(link);
      if (!said) return unsure.includes(link) || towns.includes(link);
      if (said.when === "never" && onTheWay.includes(link)) return false;
      if (unsure.includes(link) && said.when !== "today") return true;
      if (aboutPhotos) return said.when !== "today" && !(said.when === "before" && !unsure.includes(link) && OUR_HABIT.test(said.words));
      if (listed.includes(link) && (link.role === "with" ? isOnShow(link.name, text) : link.role !== "at" && !saysSo(link, text, people))) return true;
      // "He's flying in just for it": the two of you, and still to come.
      const isCompany = said.when === "never" && company?.includes(link) === true;
      if (isCompany ? isToCome(said.words) || onlyComesUp(link.name, said.words, text) : isElsewhen(link, said, text)) return true;
      if ((said.when !== "today" && !isCompany) || link.role !== "with" || placeOf(link.name, said.words) >= 0) return false;
      // "I have not seen Alasdair since the funeral. He had emailed back inside ten minutes."
      if (company && link.medium !== null && link.medium !== "in_person") return false;
      // Words without the name say little about who was there. The sentence they are from does, or the only one that has the name.
      const named = sentencesOf(text).map(flat).filter((one) => placeOf(link.name, one) >= 0);
      const its = named.find((one) => said.words.trim() !== "" && one.toLowerCase().includes(flat(said.words).replace(/[.!?…]+$/, "").toLowerCase())) ?? (named.length === 1 ? named[0] : undefined);
      return its !== undefined && onlyComesUp(link.name, its);
    }),
  );
  return { links: others, sure: new Set(all.filter((link) => !others.has(link) && answers.get(link)?.when === "today")), entries: new Map(called.flatMap((_, at): [number, boolean][] => { const said = answers.get(at); return said ? [[at, isNoneOfIt(said, called[at])]] : []; })) };
}
