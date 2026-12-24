import { literally, words } from "./match.ts";
import { sentencesOf } from "./oldNoteRules.ts";

/**
 * Who somebody is to the writer, as far as words say it: "my cousin Thaddeus",
 * "Magda, my sister", or what you answer when you are asked who somebody is.
 * Rules alone, no model.
 */

const RELATIONS =
  "mom mum mother mama dad father papa parent stepmom stepmum stepdad brother sister sibling twin stepbrother stepsister son daughter kid child stepson stepdaughter husband wife spouse partner boyfriend girlfriend fiance fiancé fiancee fiancée ex cousin uncle aunt auntie nephew niece grandma grandmother grandpa grandfather grandson granddaughter godmother godfather godson goddaughter friend buddy pal mate neighbor neighbour roommate roomie flatmate housemate landlord landlady tenant coworker co-worker colleague teammate bandmate classmate boss manager supervisor mentor intern assistant client customer coach trainer teacher tutor instructor professor principal student doctor dentist therapist nurse midwife vet physio lawyer accountant barber hairdresser stylist mechanic plumber electrician contractor realtor babysitter sitter nanny pastor priest rabbi imam director recruiter date crush".split(" ");
const RELATION = `(?:${RELATIONS.map(literally).join("|")})(?:-in-law)?`;
/** "Best friend", "old college roommate", "upstairs neighbor". */
const OF_WHAT_SORT = "(?:(?!(?:and|or|with|to|from|at|for|of)\\b)[\\p{Ll}-]+\\s+){0,2}?";

/** Words that are part of what somebody is called, written this way or that: "my aunt Noreen" is Aunt Noreen. */
const TITLES = new Set("aunt auntie uncle grandma grandpa granny nana mr mrs ms mx miss sir madam dr prof st tía tío tia tio oma opa abuela abuelo nonna nonno".split(" "));
/** The same as long as they have a capital: "Coach Bill", but "my coach Bill" is Bill. */
const WITH_CAPITAL = new Set("cousin doctor professor coach pastor father sister brother reverend rev rabbi imam deacon captain capt officer judge president king queen prince princess lady lord saint".split(" "));
export function isTitle(word: string): boolean {
  const its = word.toLowerCase().replace(/\.$/, "");
  return TITLES.has(its) || (WITH_CAPITAL.has(its) && /^\p{Lu}/u.test(word));
}

/** What a family calls somebody who needs no other name. Nobody has to say who that is. */
const FAMILY = new Set("mom mum mam ma mommy mummy mama mamma mother dad da daddy papa pa pop pops father grandma gran grandpa gramps granny nana nan nanna grandmother grandfather oma opa abuela abuelo abuelita nonna nonno yaya yiayia pappou bubbe zayde baba amma appa abba tata lola lolo".split(" "));
export const isFamily = (name: string) => words(name).length === 1 && FAMILY.has(words(name)[0] ?? "");

const isRelation = (word: string) => new RegExp(`^${RELATION}s?$`, "iu").test(word);

/** "Dreamt that my dentist was", "Mr. Collins is my manager, I swear": nothing to go by. */
const NOT_SO = /\b(?:dream(?:t|ed|s|ing)?|nightmare|wish(?:es|ed)?|if only|basically|i swear|as if)\b/i;

/** Who somebody is to the writer, where a text says so next to their name. */
export function relationSaid(name: string, text: string): string | null {
  return sentencesOf(text).flatMap((sentence) => (NOT_SO.test(sentence) ? [] : (saidHere(name, sentence) ?? [])))[0] ?? null;
}

function saidHere(name: string, text: string): string | null {
  const its = name.trim().split(/\s+/).map(literally).join("\\s+");
  if (!its) return null;
  // "My cousin Thaddeus", "our director, Benedikt", "my friend called Lena".
  const before = new RegExp(`(?<![\\p{L}'’])(?:my|our)\\s+(${OF_WHAT_SORT}${RELATION})(?:,|\\s+(?:named|called))?\\s+${its}(?![\\p{L}\\p{N}'’-])`, "iu").exec(text);
  // "Magda, my sister", "Gareth, who is our boss", "Imani is my neighbor". Not "Dana, my brother and I".
  const after = new RegExp(`(?<![\\p{L}\\p{N}'’-])${its}(?:,?\\s+\\(?(?:who(?:['’]s|\\s+is|\\s+was)|is|was)|,|\\s+\\()\\s*(?:my|our)\\s+(${OF_WHAT_SORT}${RELATION})(?![\\p{L}'’-])(?!\\s+(?:and|or|&)\\b)`, "iu").exec(text);
  return (before?.[1] ?? after?.[1])?.toLowerCase().replace(/\s+/g, " ") ?? null;
}

/** Drops "my cousin" and "the" in front of a name. What is part of the name stays: "my aunt Noreen" is Aunt Noreen. */
export function withoutRelation(name: string): string {
  let left = name.trim().split(/\s+/).filter(Boolean);
  while (/^(?:my|our|his|her|their|your|the|an?|some|this|that|dear|little|old|new|poor|best)$/i.test(left[0] ?? "") && left.length > 0) left = left.slice(1);
  const hasName = left.some((word) => /^\p{Lu}/u.test(word));
  // "Roommate Kwame" and "friend from college Lena": whatever comes before the first capital says who that is.
  while (left.length > 1 && !isTitle(left[0] ?? "") && (isRelation(left[0] ?? "") || (hasName && /^\p{Ll}/u.test(left[0] ?? "")))) left = left.slice(1);
  if (left.length === 1 && isRelation(left[0] ?? "") && !isFamily(left[0] ?? "")) return "";
  return left.join(" ");
}

/** What you say of somebody when you are asked who they are. */
export interface SaidWho {
  name: string | null;
  relationship: string | null;
  /** What else they go by: "everybody calls her Kit". */
  also: string[];
  /** Whatever else you say of them, in your own words: "She has two parrots." */
  more: string | null;
}

const plainly = (text: string) =>
  text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** "No idea", "idk who that is", "can't remember". */
const NOT_KNOWN =
  /^(?:(?:sorry|hm+|uh+|um+|oh|well|honestly) )*(?:(?:i )?(?:(?:(?:have|ive|got|had) )?(?:absolutely |really )?no (?:idea|clue|memory)|idk|idek|dunno|(?:do not|dont|did not|didnt|cannot|cant|can not|could not|couldnt) (?:really |quite |even |actually )?(?:know|remember|recall|tell|say|think)|(?:am |im )?(?:not (?:really |quite |too |so )?(?:sure|certain)|unsure)|forgot|forget)(?: (?:who|what|which|if|whether|how|about|of|any|anymore|really|at|tbh|honestly|lol|sorry|that|this|it|them|him|her|right|yet)\b.*)?|unknown|who knows|no ?one knows|nobody knows|beats me|(?:it )?(?:doesnt|does not) matter|never ?mind|nvm|skip(?: (?:it|this|this one))?|whatever|hm+|uh+|um+|sorry)$/;
const YOU_OR_NOBODY = new Set(["me", "myself", "thats me", "its me", "just me", "nobody", "no one", "noone", "none"]);
/** Not a name, and nothing to know somebody by. */
const NOTHING = new Set(
  "yes|yeah|yea|yep|yup|ya|y|sure|right|correct|exactly|true|ok|okay|thats right|thats correct|thats them|thats her|thats him|it is|no|nope|nah|n|wrong|not them|not him|not her|neither|none of them|none of these|he|she|him|her|his|hers|they|them|it|this|that|this one|that one|one|someone|somebody|anyone|anybody|everyone|everybody|people|person|a person|some person|a guy|some guy|the guy|someone i know|somebody i know|someone else|somebody else|someone new|somebody new|another one|a different one|new|a new person|else|other|another".split("|"),
);

/** What stands in front of a name without being part of it: "maybe", "I think it's". */
const BEFORE_IT =
  /^(?:(?:maybe|perhaps|probably|possibly|likely|i (?:think|guess|believe|suppose)|pretty sure|might (?:be|have been)|could (?:be|have been)|must (?:be|have been)|oh|well|ah|but|or|(?:it|that|this|s?he|they|(?:his|her|their)(?:\s+(?:full|real|whole))?\s+name)(?:['’]s|['’]re|\s+is|\s+was|\s+are|\s+were|\s+might be|\s+could be|\s+must be|\s+must have been|\s+may be))[\s,]+)+/i;
/** "Someone from work" says where from, and no more. */
const SOMEBODY = /^(?:some(?:one|body)|an? (?:person|guy|man|woman|girl|boy|lady)|some (?:person|guy|man|woman|girl|boy|lady|people)|people)\s+(?:(?:that |who |whom )?(?:i|we)\s+(?:know|knew|met)\s+)?(?=(?:from|at|who|i|we|in|on|of|my|our|near|next|across|that)\b)/i;
const KNOWN_FROM = /^(?:(?:the )?(?:work|office|gym|book club|choir|band|team|neighborhood|building)|school|high school|grad school|college|uni|university|church)$/i;
const NEAR_BY = /^(?:online|next door|upstairs|downstairs|across the street|down the street)$/i;
/** Words that tell something and are in nobody's name. */
const TELLS = new Set(
  "i we you he she it they me us him them my our your his her their the a an this that these those who whom whose which what where when and or but from at in on of with to for by near next over under after before since was were is are am be been met know knew known knows used works worked lives lived goes went did does do has have had not only just also then there here some any all one two other another new old same different guy girl man woman boy lady dude person people someone somebody work school college gym church online upstairs downstairs neighborhood".split(" "),
);

/** "Coworker" the way a phone writes it is no name, "Dana's friend" keeps hers. */
const inside = (text: string) => (/^\p{Lu}\p{Ll}*(?:\s|$)/u.test(text) ? text.charAt(0).toLowerCase() + text.slice(1) : text);
const isPlainName = (its: readonly string[]) =>
  its.length > 0 && its.length <= 5 && (its.length > 1 && its.every((word) => /^\p{Lu}/u.test(word)) ? true : its.every((word, at) => !TELLS.has(plainly(word)) && (isTitle(word) || at > 0 || !isRelation(plainly(word)))));

/** "Kit is Katharina Moll", "Katharina Moll is our landlady", "Kit's a friend". */
const IS = /^(\S+(?:\s+\S+){0,3}?)(?:\s+(?:is|was|means|=)|\s?:|['’]s(?=\s+(?:my|our|an?|the|one)\b))\s+(?:(?:really|actually|also|just|short for|the same as|another name for)\s+)*(\S.*)$/iu;

/** One part of an answer: who, or who they are to you, or both. */
function readPiece(piece: string): Pick<SaidWho, "name" | "relationship"> {
  const [, whoever = "", rest = ""] = IS.exec(piece) ?? [];
  if (whoever && isPlainName(whoever.split(" "))) {
    const its = readPiece(rest);
    return { name: its.name ?? whoever, relationship: its.relationship };
  }
  const bare = (text: string) => inside(text.replace(/^(?:my|our|an?|the|just|one of my)\s+/i, "").trim());
  if (KNOWN_FROM.test(piece)) return { name: null, relationship: `from ${piece.toLowerCase()}` };
  if (NEAR_BY.test(piece)) return { name: null, relationship: piece.toLowerCase() };
  // "My friend Mirela Sands" has both.
  const [, of = "", whom = ""] = new RegExp(`^(?:my|our)\\s+(${OF_WHAT_SORT}${RELATION})\\s+(\\S.*)$`, "iu").exec(piece) ?? [];
  if (whom && isPlainName(whom.split(" "))) return { name: whom, relationship: of.toLowerCase() };
  // "Dana from work", "Theo who lives next door".
  const [, who = "", where = ""] = /^(\S+(?:\s+\S+){0,3}?)\s+((?:from|at|who)\s+\S.*)$/iu.exec(piece) ?? [];
  if (who && isPlainName(who.split(" ")) && !/['’]s$/.test(who)) return { name: who, relationship: where };
  const its = piece.split(" ");
  const isSaidOf = /^(?:my|our|an?|the|one of my|from|at|who)\s/i.test(piece) && !(its.length > 1 && its.every((word) => /^\p{Lu}/u.test(word)) && !/^(?:my|our|the)\s/i.test(piece));
  if (isSaidOf || /['’]s\s+\S/.test(piece) || (!/\s\p{Lu}/u.test(piece) && its.some((word) => isRelation(plainly(word)))) || !isPlainName(its)) return { name: null, relationship: bare(piece) || null };
  return { name: piece, relationship: null };
}

/** Where a sentence of an answer ends. "J. Moll", "Dr. Osei" and "Will Jr. from work" go on. */
const ENDS = /(?<=[.!?…]["”'’)]*)(?<!(?<![\p{L}\p{N}])(?:\p{L}|Mrs?|Ms|Mx|Dr|St|Prof|Rev|Fr|Jr|Sr)\.)\s+(?=\S)|\n+/u;
const sentencesIn = (answer: string) => answer.split(ENDS).map((sentence) => sentence.trim()).filter(Boolean);
const piecesOf = (answer: string) =>
  sentencesIn(answer).flatMap((sentence) =>
    sentence
      .replace(/[.!?…]+$/, "")
      .split(/\s*(?:,|;|\s[-–—]\s|[()])\s*/)
      .map((piece) => piece.replace(/\s+/g, " ").trim().replace(BEFORE_IT, "").replace(SOMEBODY, "").trim())
      .filter((piece) => plainly(piece) !== ""),
  );

/** "I may call her", "everybody calls her", "she goes by", "also known as". */
const GOES_BY = /\b(?:call(?:s|ed)?\s+(?:him|her|them)|go(?:es)?\s+by|known\s+as|a\.?k\.?a\.?|nickname(?:d|\s+is|['’]s)?|(?:also|sometimes|usually|mostly)\s+called)\s+(?:just\s+|mostly\s+)?/giu;
/** A name there, in quotes or with a capital. */
const A_NAME = /(?:,?\s*(?:or|and|,)\s*)?(?:["“‘']([^"”’']{1,60})["”’']|(\p{Lu}[\p{L}’'-]*(?:\s+\p{Lu}[\p{L}’'-]*){0,3}))/uy;
/** What you mean when you write a name says nothing about who they are: "Whenever I write Kit I mean her." */
const OF_THE_NAME = /\b(?:i|we)\b(?:\s+\S+){0,3}?\s+(?:say|said|mention(?:ed)?|write|wrote|type|mean|meant|talk about|refer)\b/i;

function otherNamesIn(sentence: string): string[] {
  return [...sentence.matchAll(GOES_BY)].flatMap(({ 0: said, index }) => {
    const names: string[] = [];
    A_NAME.lastIndex = index + said.length;
    for (let its = A_NAME.exec(sentence); its; its = A_NAME.exec(sentence)) names.push((its[1] ?? its[2] ?? "").trim());
    return names.filter((name) => plainly(name) !== "" && !TELLS.has(plainly(name)));
  });
}

/** What an answer comes to that names nobody: you do not know either, it is you or nobody, or it says nothing. Null for any other. */
export function barely(answer: string): "unknown" | "nobody" | "nothing" | null {
  const said = plainly(answer);
  if (said === "" || NOT_KNOWN.test(said)) return "unknown";
  if (YOU_OR_NOBODY.has(said)) return "nobody";
  const left = piecesOf(answer).map(plainly).filter((piece) => !NOT_KNOWN.test(piece));
  if (left.length === 0) return "unknown";
  return NOTHING.has(said) || left.every((piece) => NOTHING.has(piece)) ? "nothing" : null;
}

/** "Mirela Sands", "my roommate", "Mirela Sands, my old roommate", "Dana from work", "Kit is Katharina Moll, our landlady. She has two parrots." */
export function whoSaid(answer: string): SaidWho {
  let name: string | null = null;
  let relationship: string | null = null;
  const also: string[] = [];
  const more: string[] = [];
  for (const sentence of sentencesIn(answer)) {
    const others = otherNamesIn(sentence);
    also.push(...others);
    if (others.length > 0 && name !== null) continue;
    if (OF_THE_NAME.test(sentence)) continue;
    const isMore = name !== null && relationship !== null;
    if (isMore) {
      more.push(sentence);
      continue;
    }
    const had = relationship;
    for (const whole of piecesOf(sentence)) {
      // "Katharina Moll aka Kit" says both, "I may call her Kit" only the one.
      const before = otherNamesIn(whole).length > 0 ? whole.slice(0, whole.search(GOES_BY)).trim() : null;
      const piece = before ?? whole;
      if (piece === "" || NOTHING.has(plainly(piece)) || NOT_KNOWN.test(plainly(piece)) || (before !== null && !isPlainName(before.split(" ")))) continue;
      const its = readPiece(piece);
      // "Theo, Theo Falk": the whole name counts.
      const isWhole = name !== null && its.name !== null && words(name).every((word) => words(its.name ?? "").includes(word));
      if (name === null || isWhole) name = its.name ?? name;
      const says = its.relationship ?? (its.name !== null && its.name !== name ? piece : null);
      // All of what one sentence says about who they are: "our landlady, a potter".
      if (says !== null && had === null) relationship = relationship === null ? says : `${relationship}, ${its.name === null ? piece : says}`;
    }
  }
  return { name: name?.slice(0, 200) || null, relationship: relationship?.slice(0, 200) || null, also: [...new Set(also)].slice(0, 5), more: more.join(" ").slice(0, 2000) || null };
}
