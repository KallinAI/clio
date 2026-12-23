import { words } from "./match.ts";
import { WE_DID } from "./oldNoteRules.ts";
import { alike } from "./reply.ts";

/**
 * Two things are often said in one breath: "had lunch with Sam at Joe's and put
 * Dune on my watch list". Here such a sentence is parted into what it tells of the
 * day and what it says about a list. Read as one, you would have watched Dune. Cut
 * as one, the lunch would be lost.
 */

export const WANTS =
  /\b(want(ed)?|wanna|need|have|has|['’]ve|got|gotta|should|must|love|like|dying|hop(e|ing)|plan(ning)?|remind me|remember|don['’]?t forget|excited|looking forward|can['’]?t wait)\b(?:\s+[\w'’]+){0,3}?\s+(watch|see|read|try|check(ing)? out|visit|go|get|listen to|play|eat at)\b/i;
export const IS_TOLD =
  /\b(recommend(s|ed|ing)?|suggest(s|ed|ing)?|(told|tells?|telling) (me|us) (about|to|that)|sa(ys?|id) (that )?(i|we)\b|sw(ears?|ore) by|rav(e|es|ed|ing) about)\b/i;
/** It, she: what is meant was said just before. */
export const POINTS_BACK = /\b(it|that|them|those|both|this|there|she|he|they)\b/i;
/** The same for a thing, and not for whoever spoke of it: "that one goes on the watch list". */
export const POINTS_AT_IT = /\b(?:it|them|those|these|both|this|there|that(?! (?:i|we|you|he|she|they|it)\b))\b/i;

export const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What a sentence says about a list. */
export interface AboutList {
  /** What goes on it. */
  names: readonly string[];
  /** The words for the list itself: "watch" in "my watch list". */
  phrase: string | null;
}

export interface Parted {
  /** What it tells of the day. Empty when it is only about the list. */
  day: string;
  /** What it says about the list. Empty when the two cannot be told apart. */
  list: string;
}

/** Something happened. */
const DID =
  /\b(had|went|saw|seen|met|ate|drank|watched|finished|called|talked|spoke|visited|came|was|were|did|made|cooked|played|listened|walked|drove|took|spent|celebrated|got|ran into|bought|tried|stopped|grabbed|picked|caught up|hung out|flew|booked|cleaned|fixed|worked|slept|woke)\b/i;
/** "Dinner with Dana" is one that happened, and "eggs for dinner" is not. */
const MEAL = /(?<!\b(?:for|to|as) (?:(?:a|the|my|our) )?)\b(breakfast|brunch|lunch|dinner|supper|coffee|drinks|party)\b/i;
/** "A show called Shogun" has nobody called. */
const GOES_BY = /\b(?:movie|film|show|series|book|novel|podcast|place|restaurant|bar|spot|game|song|album|band)\b(?: [\w'’]+){0,3} called\b/i;
/** Somebody else's wish, right before what goes on the list: "she said to", "Dana wants me to". */
const SAID_TO = /\b(?:says?|said|told|tells?|wants?|wanted|asked|asks|reminds?|reminded)\b(?: (?:me|us|that|i|we|you))*(?: (?:to|should|must|have to|need to))?$/i;
/** "Sam was raving about". */
const TELLING = new RegExp(`(?:\\b(?:was|were|is|are|has|have|had|keeps?|kept)\\s+)?${IS_TOLD.source}`, "i");
/** A remark about what was just named, or a reason. */
const REMARK =
  /^(?:(?:and|but|so) )?(?:for|because|since|cause|as|if|when|once|before|in case|it|it['’]s|they|they['’]re|she|he|that|that['’]s|this|these|those|which|who|the one|one of|supposed|looks?|sounds?|heard)\b/i;
const HELLO = /^(?:good (?:morning|afternoon|evening|night)|note to self|before i forget|quick (?:one|note|thought)|by the way|for the record)(?: clio)?$/i;
/** Words that tell of nothing by themselves, or only speak to Clio. */
const TELLS_NOTHING = new Set(
  "a an and the or but so then also plus of to in on onto into at as by for from with i we you me us my our it its that this these those them they he she his her their who which is are am be been was were will would could can shall may might have has had do does not no oh ok okay hey hi hello clio please pls thanks just now next one ones some any more remind remember reminder forget someday sometime soon today tonight tomorrow maybe definitely really actually probably totally finally need needs want wants got gotta gonna wanna should must like love add adding put stick throw make start create begin open build write new list lists checklist called named stuff thing things there here".split(" "),
);

const PUTS = "(?:add(?:ed|ing)?|put(?:ting)?|stick|stuck|throw|threw)";
const word = (pattern: string) => `(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`;

/** The words for the list, as a pattern: "watch list", "on groceries", "my list of games". */
function theList(phrase: string | null): string {
  const its = literally(phrase?.trim() ?? "").replace(/\s+/g, "\\s+");
  if (its === "") return word("lists?");
  return `(?:${word(`lists? (?:of|for) (?:(?:my|the|our) )?${its}`)}|${word(`${its}\\s*(?:check)?lists?`)}|${word(`(?:on|to|onto|in|into) (?:(?:my|the|our) )?${its}(?:\\s*(?:check)?lists?)?`)})`;
}

const MARK = "\u0001";
/** Between two of these something new begins. Not within "Sam and I watched" or "me and Sam". */
const BETWEEN = new RegExp(
  [`\\s*${MARK}\\s*`, "\\s*[,;:–—]\\s+", "\\s+-\\s+", `(?<!(?:^|\\s)(?:i|me))\\s+(?!and\\s+(?:i|me)\\s+${WE_DID})(?=(?:and|but|then|also|plus)\\s)`, "\\s+(?=(?:who|which)\\s+(?:says?|said|told|recommended|recommends|suggested|suggests|thinks|swears)\\b)"].map((one) => `(?:${one})`).join("|"),
  "iu",
);

/** Without the last place something stands: "coffee with Dana, and add coffee to the list" has another one that did happen. */
function without(text: string, pattern: string): string {
  const said = [...text.matchAll(new RegExp(pattern, "giu"))].at(-1);
  return said ? `${text.slice(0, said.index)} ${text.slice(said.index + said[0].length)}` : text;
}

/** A name with whom it is for behind it, "Kettle for Dana", may stand there without that. */
const stands = (name: string) => word(`${literally(name.replace(/ for .+$/, ""))}(?:${literally(/ for .+$/.exec(name)?.[0] ?? "")})?`);
const isIn = (text: string, name: string) => {
  const own = words(name.replace(/ for .+$/, ""));
  return own.length > 0 && own.every((one) => words(text).some((other) => other === one || alike(one, other)));
};

/** Parts a sentence that asks for something on a list. */
export function parted(sentence: string, { names, phrase }: AboutList): Parted {
  const end = /[.!?…]+["”'’)]*$/.exec(sentence)?.[0] ?? "";
  const list = theList(phrase);
  const cut: string[] = [];
  // "Packing for Austin: socks, hat" begins with the list and not with the day.
  const front = phrase?.trim() ? new RegExp(`^(?:(?:my|the|our)\\s+)?${literally(phrase.trim()).replace(/\s+/g, "\\s+")}(?:\\s*(?:check)?lists?)?\\s*:\\s*`, "iu").exec(sentence)?.[0] : undefined;
  if (front) cut.push(front.trim());
  const body = front ? `${MARK} ${sentence.slice(front.length)}` : sentence;
  // From "add" to the list, whatever is in between: "add milk, eggs and bread to the grocery list".
  const marked = body.slice(0, body.length - end.length).replace(new RegExp(`${word(PUTS)}(?:(?!${word(PUTS)}).)*?${list}(?:\\s+(?:too|please|pls))?`, "giu"), (span) => {
    if (!names.some((name) => isIn(span, name)) && !POINTS_BACK.test(span)) return span;
    cut.push(span);
    return ` ${MARK} `;
  });

  const told = cut.join(" ");
  // Coffee that goes on the list is not the coffee somebody had.
  const elsewhere = names.filter((name) => !isIn(told, name));
  const texts = marked.split(BETWEEN);
  const between = [...marked.matchAll(new RegExp(BETWEEN, "giu"))].map(([its]) => its);
  let isAfter = false;
  const pieces = texts.map((given, at) => {
    const text = given.trim();
    const before = between[at - 1] ?? "";
    if (before.includes(MARK)) isAfter = true;
    const isBeforePut = (between[at] ?? "").includes(MARK);
    return { text, before, of: text === "" ? ("nothing" as const) : tells(text) };

    /** Whether it tells of the day. When in doubt it does, as long as the list has not come up: what comes after is mostly a remark about that. */
    function tells(piece: string): "day" | "list" | "either" {
      // "September by Earth Wind and Fire" comes in two pieces.
      const isPart = (name: string) => words(piece).every((one) => TELLS_NOTHING.has(one) || words(name).includes(one));
      const isNamed = names.some((name) => isIn(piece, name) || isPart(name));
      const isAbout = isNamed || new RegExp(list, "iu").test(piece) || WANTS.test(piece) || IS_TOLD.test(piece) || (isBeforePut && SAID_TO.test(piece));
      const rest = elsewhere
        .reduce((text, name) => without(text, stands(name)), without(piece, list))
        .replace(WANTS, " ")
        .replace(TELLING, " ")
        .replace(GOES_BY, " ");
      const left = isBeforePut ? rest.replace(SAID_TO, " ") : rest;
      const says = words(left).filter((one) => !TELLS_NOTHING.has(one));
      if (says.length === 0 || HELLO.test(piece)) return "list";
      const isRemark = REMARK.test(piece);
      if (DID.test(left) || (!isRemark && MEAL.test(left))) return "day";
      if (isAbout) isAfter = true;
      if (isAbout || isRemark || isAfter) return "list";
      return says.length > 1 ? "day" : "either";
    }
  });

  let day = "";
  pieces.forEach(({ text, before, of }, at) => {
    if (of === "nothing") return;
    // One word goes with what is beside it: "and Dana" in "dinner with Sam and Dana", or the pizza in "pizza and beer with Marcus".
    const isDay = of === "day" || (of === "either" && (day !== "" || pieces.slice(at).find((next) => next.of === "day" || next.of === "list")?.of === "day"));
    if (!isDay) return void cut.push(text);
    const its = day === "" ? text.replace(/^(?:and|but|then|also|plus|so)\s+/i, "") : text;
    day += day === "" ? its : `${before.includes(MARK) || before === "" ? ", " : before}${its}`;
  });
  return { day: day === "" ? "" : `${day}${end}`, list: cut.join(" ") };
}
