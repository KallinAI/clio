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
}

/** "Mirela Sands", "my roommate", "Mirela Sands, my old roommate", "Dana from work". */
export function whoSaid(answer: string): SaidWho {
  const said = answer
    .replace(/[.!]+$/, "")
    .replace(/^(?:oh,?\s+|well,?\s+)?(?:that(?:['’]s|\s+is|\s+was)|it(?:['’]s|\s+is|\s+was)|this\s+is|s?he(?:['’]s|\s+is|\s+was)|they(?:['’]re|\s+are|\s+were))\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const bare = (text: string) => text.replace(/^(?:my|our|an?|the|just|one of my)\s+/i, "").trim();
  const isSaidOf = (text: string) => /^(?:my|our|an?|the|one of my|from|at|who)\s/i.test(text) || (!/\p{Lu}/u.test(text) && text.split(" ").some(isRelation)) || /['’]s\s+\S/.test(text);
  let name: string | null = null;
  let relationship: string | null = null;
  for (const piece of said.split(/\s*(?:,|;|\s[-–—]\s|[()])\s*/).filter(Boolean)) {
    // "My friend Mirela Sands" has both.
    const [, of = "", whom = ""] = new RegExp(`^(?:my|our)\\s+(${OF_WHAT_SORT}${RELATION})\\s+(\\p{Lu}.*)$`, "iu").exec(piece) ?? [];
    // "Dana from work".
    const [, who = "", where = ""] = /^(\p{Lu}\S*(?:\s+\p{Lu}\S*)*)\s+((?:from|at)\s+\S.*)$/u.exec(piece) ?? [];
    if (whom && /^\p{Lu}/u.test(whom)) [name, relationship] = [name ?? whom, relationship ?? of.toLowerCase()];
    else if (who) [name, relationship] = [name ?? who, relationship ?? where];
    else if (isSaidOf(piece)) relationship ??= bare(piece);
    else name ??= piece;
  }
  return { name: name?.slice(0, 200) || null, relationship: relationship?.slice(0, 200) || null };
}
