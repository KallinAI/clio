import { addDays, type AskedName, askedOfTag, type FromTag, TAG_STARTERS } from "@clio/schema";
import type { z } from "zod";
import { heldAgainst, KIND_OF_ANSWER, type TagWithDetails } from "./details.ts";
import { norm, SMALL, words } from "./match.ts";
import type { Assistant, AssistantProblem, AssistantRequest } from "./provider.ts";
import { type Asked, WHEN } from "./question.ts";
import { asker } from "./read.ts";

/**
 * Questions about what a tag says more about: "Who gave me the teapot?", "How
 * much was the oil change?". Rules say whether a question may be about a tag
 * with details. Then a model says about which, what the question says for its
 * details and which of them is the answer, and rules hold that against the
 * question. `answerTags.ts` looks it up. The reading of every other question
 * stays as it is.
 */

/** A tag with details that a question may be about. */
export interface TagToAsk extends TagWithDetails {
  /** What it is for, in the owner's words, when they said so. */
  about?: string | null;
  /** What entries say for its details, to know a question by: "teapot". No people, and the model is not told of it. */
  said: readonly { detail: string; words: string }[];
}

/** What a question about a tag is after. */
export interface AskedOfTag {
  tag: string;
  /** What it says for the details, in its own words, and "me" or "us" for whoever asks. */
  known: { detail: string; words: string }[];
  /** Places and the like that it names besides, and that no detail is for. An entry has them as links. */
  besides: AskedName[];
  /** What else it says that may tell one entry from another, like "book" in "Did I ever give Priya a book?" */
  words: string[];
  after: FromTag["after"];
  /** The detail that is the answer. Null when it is about the entries themselves: when that was, how often, or all of them. */
  wanted: string | null;
  /** Only the latest one is meant, or the first. */
  only: "last" | "first" | null;
  from: string | null;
  to: string | null;
}

/** How people speak of the tags that every log begins with, without calling them by their name. */
const SPOKEN: Record<string, RegExp> = {
  gift: /\b(?:presents?|giv(?:e|en|ing)|gave|got(?:ten)?|get(?:ting)?|receiv(?:e|ed)|buy|bought|birthday|christmas|xmas|(?:made|brought|sent|knit(?:ted)?) (?:me|us|him|her|them))\b/i,
  car: /\b(?:oil|tires?|brakes?|mechanic|garage|battery|repairs?|repaired|inspect(?:ed|ion)|serviced?)\b/i,
  concert: /\b(?:gigs?|live|bands?|play(?:ed|ing)?|seats?|sit|sat|tickets?|opened|encore)\b/i,
};

/** Words that are in the name of a detail or in what a tag is for, and say nothing about what is asked. */
const GENERAL = new Set([
  ...SMALL,
  "what", "when", "how", "whom", "whose", "why", "one", "ones", "name", "done", "played", "is", "are", "be", "been", "did", "do", "does", "long", "much", "many", "kind", "type", "sort", "time", "times", "want", "wanted",
  "find", "again", "things", "thing", "everything", "anything", "something", "somebody", "someone", "people", "place", "places", "came", "come", "made", "make", "took", "take", "taking", "best", "good", "not", "only", "like",
]);
const telling = (text: string) => words(text).filter((word) => word.length > 2 && !GENERAL.has(word));

/** Ways of asking, and of speaking of money and time. They say nothing about what is looked for. */
const ASKING =
  /^(?:ever|never|already|all|any|every|each|last|first|next|latest|recent(?:ly)?|most|usually|often|far|ago|since|over|years?|months?|weeks?|days?|now|still|yet|there|here|then|than|more|less|other|others|own|together|actually|really|exactly|again|everybody|everyone|anybody|anyone|can|could|would|should|will|might|tell|told|say|said|show|know|remember|think|thought|see|saw|seen|look(?:ed)?|find|found|go|goes|going|gone|went|happen(?:ed)?|use[ds]?|had|has|having|get|gets|got|gotten|getting|receive[ds]?|give[ns]?|gave|giving|buys?|bought|br(?:ing|ought)|cost|costs|pay|paid|spen[dt]|charged?|price|worth|money|expensive|hosted|turn(?:ed)?|out|off|back|down|away|into|onto|with|without|for|was|were|been|being)$/;

/** Whoever writes, in what a question or an entry says for a detail. */
export const IS_ME = /^(?:me|us)$/i;

const root = (word: string) => word.replace(/(?:ing|ed|es|e|s)$/, "");
const same = (one: string, other: string) => words(one).join(" ") === words(other).join(" ");
/** All words of the one are among those of the other. */
const has = (outer: string, inner: string) => words(inner).length > 0 && words(inner).every((word) => words(outer).includes(word));
/** "Hiking" and "hike", "inspected" and "inspection". */
export function alike(one: string, other: string): boolean {
  if (one === other) return true;
  const [short = "", long = ""] = [root(one), root(other)].sort((a, b) => a.length - b.length);
  return short === long || (short.length >= 4 && long.startsWith(short) && long.length - short.length <= 3);
}

/** So many can be told apart in one go. */
const MOST = 6;

/** How much in a question speaks for a tag: its name, or only words that have to do with it. */
function speaksOf(question: string, { name, about, details, said }: TagToAsk): { name: boolean; words: number } {
  const asked = telling(question);
  const its = telling(name);
  const hints = [...its, ...[...details.map((detail) => detail.name), about ?? "", ...said.map((value) => value.words)].flatMap(telling)];
  return {
    name: (its.length > 0 && its.every((word) => asked.some((one) => alike(one, word)))) || (SPOKEN[norm(name)]?.test(question) ?? false),
    words: new Set(asked.filter((one) => hints.some((word) => alike(one, word)))).size,
  };
}

/** The tags that a question may be about, going by its words. Most questions are about none. */
export const tagsAsked = (question: string, tags: readonly TagToAsk[]): TagToAsk[] =>
  tags
    .filter((tag) => {
      const speaks = speaksOf(question, tag);
      return speaks.name || speaks.words > 0;
    })
    .slice(0, MOST);

/** What entries say for a detail that is in the question too: "the oil change", also as "the oil changed". */
const saidIn = (question: string, value: string) => telling(value).length > 0 && telling(value).every((word) => telling(question).some((one) => alike(one, word)));

/** Whether an entry says what a question asks for, give or take an ending: "brake pads" for "the brakes", "cookbook" for "a book". */
export function saysAll(own: string, said: string): boolean {
  const [its, wanted] = [words(own), words(said)];
  // The "F" of "row F" is all that tells it from the others. Where every word is a common one, each of them counts.
  const some = wanted.filter((word) => !GENERAL.has(word));
  const counts = some.length > 0 ? some : wanted;
  return counts.length > 0 && counts.every((word) => its.some((one) => alike(one, word) || (word.length >= 4 && one.endsWith(word))));
}

/** A name that entries of a tag go by, such as a band. Nothing else in the log is called that, so there is no doubt what the question is about. */
const isNamed = (question: string, { details, said }: TagToAsk) =>
  details[0]?.kind === "words" && said.some((value) => value.detail === details[0]?.name && has(question, value.words) && (/^(?:The )?\p{Lu}/u.test(value.words) || telling(value.words).length > 1));

const INSTRUCTIONS = `Someone asks a question about their own notes. After it come things the question can be about, numbered. First come sorts of notes that have details, then other things. Say what the question is about, and what it says for the details.

- asks: what they want to know, in a few words of your own.
- about: the number of what it is about. A word that it shares with one of the sorts is not enough: then it is about one of the other things.
- known: what the question itself says for a detail, copied from it. "I", "me" and "we" count too. Leave out what it does not say.
- wanted: the detail that is the answer, by its name. Null when they ask when it was, how often, whether it was, or for all of them.

Examples, with these things:
1. gift: a present that was given, received, made or bought for someone
   - What it is: the present itself
   - From: who gave it, made it or bought it
   - To: who got it, or will get it
   - Occasion: what it was for, such as a birthday or Christmas
2. sailing: days out on the water
   - Boat: in a few words
   - With: who, by name
   - How long: in a few words
3. something to eat or drink
4. something else

"What did Tom bring Lena for her graduation?"
{"asks":"which present Lena got from Tom","about":1,"known":[{"detail":"From","said":"Tom"},{"detail":"To","said":"Lena"},{"detail":"Occasion","said":"graduation"}],"wanted":"What it is"}

"who sent us the honey"
{"asks":"who the honey is from","about":1,"known":[{"detail":"What it is","said":"honey"},{"detail":"To","said":"us"}],"wanted":"From"}

"When did I last go sailing with Lena?"
{"asks":"when they last sailed with Lena","about":2,"known":[{"detail":"With","said":"Lena"}],"wanted":null}

"What did we get at the bakery?"
{"asks":"what they bought to eat","about":3,"known":[],"wanted":null}`;

const OTHERS = ["something to eat or drink", "seeing, visiting or talking to somebody", "a film, a show, a book, a game or music", "being somewhere or getting there", "something else"];

const starterOf = (name: string) => TAG_STARTERS.find((one) => norm(one.name) === norm(name));

export function askedTagRequest(question: string, tags: readonly TagToAsk[]): AssistantRequest {
  const lines = tags.map(({ name, about, details }, at) => {
    const usual = starterOf(name);
    const its = about || usual?.about;
    return [
      `${at + 1}. ${name}${its ? `: ${its}` : ""}`,
      ...details.map((detail) => `   - ${detail.name}: ${usual?.details?.find((one) => norm(one.name) === norm(detail.name))?.about ?? KIND_OF_ANSWER[detail.kind]}`),
    ].join("\n");
  });
  return {
    shape: "tagQuestion",
    instructions: INSTRUCTIONS,
    text: `<question>\n${question.replace(/\s+/g, " ").trim()}\n</question>\n<things>\n${[...lines, ...OTHERS.map((one, at) => `${tags.length + at + 1}. ${one}`)].join("\n")}\n</things>`,
  };
}

/** Days that are what a present was for, and not when it was given. */
const HOLIDAY = /\b(?:christmas|xmas|thanksgiving|halloween|easter|hanukkah|new year['’]?s?(?: (?:day|eve))?|valentine['’]?s?(?: day)?|(?:mother|father)['’]?s['’]? day|fourth of july|holidays?)\b/i;
const NAMED_TIME = "(?:year|month|week|weekend|night|spring|summer|fall|autumn|winter|\\p{L}+day|january|february|march|april|may|june|july|august|september|october|november|december)";
const WHICH_ONE = (said: string) => new RegExp(`\\b(?:${said})\\b(?!\\s+(?:${HOLIDAY.source}|${NAMED_TIME}))`, "iu");
const LAST = WHICH_ONE("last|latest|most recent");
const FIRST = WHICH_ONE("(?<!at )first");

/** A present for Christmas is bought weeks ahead, and unpacked or told of some weeks later. */
const [BEFORE, AFTER] = [90, 30];

const THAT_HOLIDAY = new RegExp(`\\b(?:last|this|past)\\s+${HOLIDAY.source}`, "i");
const IN_YEAR = /\b(?:(?:last|this|past) year|(?:19|20)\d\d)\b/i;

/** The time a question names. "For Christmas" is no time, "last Christmas" is the weeks around it. */
function timeAsked(question: string, { from, to }: Asked): { from: string | null; to: string | null } {
  if (!HOLIDAY.test(question)) return { from, to };
  const rest = question.replace(HOLIDAY, " ");
  if (!from || !(WHEN.test(rest) || THAT_HOLIDAY.test(question))) return { from: null, to: null };
  if (IN_YEAR.test(rest)) return { from: `${from.slice(0, 4)}-01-01`, to: `${from.slice(0, 4)}-12-31` };
  return from === to ? { from: addDays(from, -BEFORE), to: addDays(from, AFTER) } : { from, to };
}

const GIVES = /^(?:give[ns]?|gave|giving|brings?|brought|buys?|bought|makes?|made|sends?|sent|knit(?:ted)?|hand(?:ed)?)$/;
const GETS = /^(?:gets?|got|gotten|getting|receive[ds]?|unwrap(?:ped)?)$/;
const BETWEEN = /^(?:ever|already|actually|really|usually|even|also|just|last|first|always|recently|both|once)$/;
const SOMEBODY = /^(?:me|us|him|her|them|my|our|his|their|you|everybody|everyone)$/;
const token = (word: string) => words(word)[0] ?? word.toLowerCase();

/**
 * Which end of giving and getting somebody is at, going by the words around the
 * name: "gave Theo", "for Omar", "did Mom get". Null when they do not say.
 */
function endOf(question: string, name: string, people: readonly string[]): "from" | "to" | null {
  const said = (question.match(/[\p{L}\p{N}'’]+/gu) ?? []).map(token);
  const own = (name.match(/[\p{L}\p{N}'’]+/gu) ?? []).map(token);
  const names = new Set(people.flatMap((one) => (one.match(/[\p{L}\p{N}'’]+/gu) ?? []).map(token)));
  for (let at = 0; at + own.length <= said.length; at++) {
    if (!own.every((word, step) => said[at + step] === word)) continue;
    let next = at + own.length;
    while (BETWEEN.test(said[next] ?? "")) next++;
    const verb = said[next] ?? "";
    if (GIVES.test(verb)) return "from";
    // "What did Sam get me" is from Sam, and "what did Mom get for her birthday" is not from Mom.
    if (GETS.test(verb)) return SOMEBODY.test(said[next + 1] ?? "") || names.has(said[next + 1] ?? "") ? "from" : "to";
    const before = said.slice(0, at).filter((word) => !/^(?:my|our|the)$/.test(word)).at(-1) ?? "";
    if (/^(?:from|by)$/.test(before)) return "from";
    if (/^(?:for|to)$/.test(before) || GIVES.test(before) || GETS.test(before)) return "to";
  }
  return null;
}

/** What somebody did, or had done to something: "we read", "I last bake", "been fixed". */
const DONE = /\b(?:i|we|you|he|she|they|it|been|get|got|have|had|was|were)(?:\s+(?:ever|already|actually|really|usually|even|also|just|last|first|always|recently|both|once|not))*\s+(\p{L}+)/giu;

/** Yes or no, when, and how often are about the entries, and not about a detail. So is "gifts for Omar". */
const OF_ENTRIES = /^(?!.*\b(?:what|which|who|whom|whose|where|how)\b)|^(?:when|have|has|had|did|do|does|was|were|is|are|how (?:often|many times)|how long ago)\b/i;
const WHEN_WAS_IT = /^when\b|^how long (?:ago|has it been|is it|since)\b/i;
const WHETHER = /^(?:have|has|had|did|do|does|was|were|is|are)\b/i;
/** Whoever that is, it leaves nobody out. */
const ANYBODY = /^(?:everybody|everyone|anybody|anyone|somebody|someone|people|all|friends|family)$/i;

/** Holds what a model says against the question. Null when it is about none of the tags. */
export function checkAskedTag({ about, known, wanted }: z.infer<typeof askedOfTag>, question: string, tags: readonly TagToAsk[], reading: Asked): AskedOfTag | null {
  // "Did I buy the tickets for Big Thief" is about the band, whatever is bought there.
  const chosen = tags[about - 1];
  const tag = chosen && isNamed(question, chosen) ? chosen : (tags.find((one) => isNamed(question, one)) ?? chosen);
  if (!tag) return null;
  const { details } = tag;
  const detailCalled = (name: string | null) => details.find((one) => name !== null && norm(one.name) === norm(name));
  const people = details.filter(({ kind }) => kind === "person");
  // The way the question has it, with its capitals.
  const asWritten = (name: string) => new RegExp(name.split(" ").map((word) => word.replace(/[^\p{L}\p{N}]/gu, "\\$&")).join("\\W+"), "iu").exec(question)?.[0] ?? name;
  const named = reading.names.filter(({ kind }) => kind === "person").map(({ name }) => asWritten(name));

  const count = /\bhow (?:many|often)\b/i.test(question) && !details.some(({ name }) => telling(name).some((word) => alike(word, /\bhow many (\p{L}+)/iu.exec(question)?.[1]?.toLowerCase() ?? "")));
  const isWho = ({ name, kind }: { name: string; kind: string }) => kind === "person" || /^who/i.test(name);
  const asksWho = /^who\b/i.test(question.trim());
  const said = count || OF_ENTRIES.test(question.trim()) ? undefined : detailCalled(wanted);
  const answer = (asksWho && !(said && isWho(said)) ? details.find(({ name }) => /^who/i.test(name)) : said)?.name ?? null;
  // "Who was at the concert with me" is after somebody that this tag has no detail for.
  if (asksWho && (answer === null || /\bwith\b/i.test(question))) return null;

  const its: AskedOfTag["known"] = [];
  for (const { detail: name, said } of known) {
    // "Last year" is a time and no occasion, but "last Christmas" is both.
    if (WHEN.test(said) && !HOLIDAY.test(said)) continue;
    // Entries say "Biscuit" for "Who", whatever the model calls it.
    const where = tag.said.filter((one) => same(one.words, said)).map((one) => one.detail);
    // It gives a detail the name one had in an example. Then it is what the entry goes by, unless it is somebody.
    const first = details[0]?.kind === "words" && !named.some((one) => has(one, said) || has(said, one)) ? details[0] : undefined;
    const detail = detailCalled(where.length > 0 && !where.includes(name) ? (where[0] ?? name) : name) ?? first;
    const own = detail && heldAgainst(said.replace(/^(?:last|this|next|past)\s+/i, ""), detail.kind, question);
    // What the tag is called says nothing about one of them: "that wine".
    if (!detail || !own || detail.name === answer || words(own).every((word) => words(tag.name).some((one) => alike(one, word)))) continue;
    if (detail.kind === "person" && (ANYBODY.test(own) || (!IS_ME.test(own) && !has(question.replace(HOLIDAY, " "), own)))) continue;
    // Only where somebody is at each end does it matter which one is you: "What do I pay for a haircut" is not about who cut it.
    if (detail.kind === "person" && IS_ME.test(own) && people.length < 2) continue;
    // "What did I get at Joe's" is not about somebody called Joe, and what was bought for the kitchen is no present.
    if (detail.kind === "person" && !IS_ME.test(own)) {
      const isSomebody = named.some((one) => has(one, own) || has(own, one)) || tag.said.some((one) => same(one.words, own));
      if (reading.names.some((one) => one.kind !== "person" && has(one.name, own)) || !(isSomebody || /^\p{Lu}/u.test(own))) return null;
    }
    if (!its.some((one) => one.detail === detail.name && one.words === own)) its.push({ detail: detail.name, words: own });
  }
  // What entries say word for word is known without the model.
  for (const { detail, words: said } of [...tag.said].sort((a, b) => b.words.length - a.words.length)) {
    if (detail !== answer && saidIn(question, said) && !its.some((one) => one.detail === detail || has(one.words, said) || has(said, one.words))) its.push({ detail, words: said });
  }

  // Who gave and who got is in the words around a name, and a small model mixes them up.
  const [from, to] = ["From", "To"].map((name) => people.find((one) => norm(one.name) === norm(name)));
  const self = /\b(?:we|us)\b/i.test(question) ? "us" : /\b(?:i|me)\b/i.test(question) ? "me" : null;
  if (from && to) {
    const isEnd = ({ detail }: { detail: string }) => detail === from.name || detail === to.name;
    const known = its.filter(isEnd).map((one) => one.words);
    const everybody = [...known, ...named.filter((name) => !known.some((one) => has(one, name) || has(name, one)))].filter((one) => !IS_ME.test(one));
    const mine = ["i", "we", "me", "us"].map((word) => endOf(question, word, everybody)).find((end) => end !== null) ?? null;
    const ends = [...everybody.map((name) => ({ name, end: endOf(question, name, everybody) })), ...(self ? [{ name: self, end: mine }] : [])];
    for (const { name, end } of ends) {
      const detail = end === "from" ? from.name : to.name;
      if (end === null || detail === answer) continue;
      for (let at = its.length - 1; at >= 0; at--) if (isEnd(its[at] as { detail: string }) && (its[at]?.words === name || (IS_ME.test(name) && IS_ME.test(its[at]?.words ?? "")))) its.splice(at, 1);
      its.push({ detail, words: name });
    }
  }
  // With somebody at the one end of it, whoever asks is at the other: "What did I give Mom".
  const open = people.filter(({ name }) => name !== answer && !its.some((one) => one.detail === name));
  if (self && people.length === 2 && open.length === 1 && open[0] && !its.some((one) => IS_ME.test(one.words))) its.push({ detail: open[0].name, words: self });

  // "Which book was I reading in October" shares a word with the book club, and that is all.
  const speaks = speaksOf(question, tag);
  if (!speaks.name && speaks.words < 2 && its.every((one) => IS_ME.test(one.words))) return null;

  const covered = [...its.map((one) => one.words), ...reading.names.map(({ name }) => name), tag.name, ...details.map(({ name }) => name)].flatMap(words);
  const spoken = question.match(new RegExp(SPOKEN[norm(tag.name)]?.source ?? "(?!)", "gi")) ?? [];
  const deeds = [...question.matchAll(DONE)].flatMap(([, word = ""]) => words(word));
  const loose = telling(question.replace(new RegExp(WHEN.source, "gi"), " ").replace(HOLIDAY, " ")).filter((word) => !deeds.includes(word)).filter((word) => !ASKING.test(word) && ![...covered, ...spoken.map((one) => one.toLowerCase())].some((one) => alike(one, word)));
  const asks = question.trim();
  const after = count ? "count" : WHEN_WAS_IT.test(asks) ? "when" : WHETHER.test(asks) ? "whether" : answer ? "what" : "all";
  const left = reading.names.filter(({ name }) => !its.some((one) => has(one.words, name) || has(name, one.words)));
  // Somebody it names whom no detail is for: what the tag says cannot be all that is asked.
  if (left.some(({ kind }) => kind === "person")) return null;
  return { tag: tag.name, known: its, besides: left, words: [...new Set(loose)], after, wanted: answer, only: count ? null : LAST.test(question) ? "last" : FIRST.test(question) ? "first" : null, ...timeAsked(question, reading) };
}

/** Which of these tags a question is about, and what it is after. Null when it is about none of them. */
export async function readAskedTag(assistant: Assistant, question: string, tags: readonly TagToAsk[], reading: Asked): Promise<AskedOfTag | null> {
  // What is on a list is answered from the list, also when it fills itself.
  const hinted = reading.lists?.sure ? [] : tagsAsked(question, tags);
  if (hinted.length === 0) return null;
  const answer = await asker(assistant, [])
    .ask(askedTagRequest(question, hinted), askedOfTag)
    .catch((problem: AssistantProblem) => {
      if (!problem.invalid) throw problem;
      return null;
    });
  return answer && checkAskedTag(answer.reply, question, hinted, reading);
}
