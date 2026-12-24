import type { ReadDetail, saidOfEach } from "@forget-me-not/schema";
import type { z } from "zod";
import { aboutOf, DREW, endOf, EVERYBODY, fullest, heldAgainst, I_WAS_GIVEN, IS_SOMEBODYS, isIn, isLeftOut, KIND_OF_ANSWER, ME, type TagWithDetails, token, WE } from "./held.ts";
import { RELATIVE, senderIn } from "./given.ts";
import { literally, norm, words } from "./match.ts";
import type { AssistantRequest } from "./provider.ts";

/**
 * A note that tells of several things with one tag: "I gave her the scarf, she
 * gave me a cookbook, and Dad got socks from Nora". Told all at once, who gave
 * what to whom is lost, so the model is asked once more what goes with each.
 */

const OF_EACH = `Someone writes short notes about their day and tags them. This note tells of several things with the same tag. They are listed with numbers. Fill in the other details for each of them, one by one.

For each thing, in the order of the list:
- "number": its number.
- "words": the words of the note that tell of this very thing, copied.
- "details": what the note says for each of the details about this very thing. Copy only the few words that answer it. Leave "said" empty when the note does not say it. Never guess.

"me" is the one who wrote the note. When they gave, did or got it themselves, the answer is "me".
Write the name of a person, not "he" or "she".
What is said once for all of them, like an occasion, goes with each of them.

Example: a note with the tag "gift": "Christmas at Lena's. I gave her red gloves, she had a scarf for me, and Tom got a kite from us both."
Things: 1. red gloves 2. scarf 3. kite
{"each":[{"number":1,"words":"I gave her red gloves","details":[{"detail":"From","said":["me"]},{"detail":"To","said":["Lena"]},{"detail":"Occasion","said":["Christmas"]}]},{"number":2,"words":"she had a scarf for me","details":[{"detail":"From","said":["Lena"]},{"detail":"To","said":["me"]},{"detail":"Occasion","said":["Christmas"]}]},{"number":3,"words":"Tom got a kite from us both","details":[{"detail":"From","said":["me","Lena"]},{"detail":"To","said":["Tom"]},{"detail":"Occasion","said":["Christmas"]}]}]}

Example: a note with the tag "gift": "Birthday stuff: Tom - red gloves, Lena - a ring"
Things: 1. red gloves 2. ring
{"each":[{"number":1,"words":"Tom - red gloves","details":[{"detail":"From","said":["me"]},{"detail":"To","said":["Tom"]},{"detail":"Occasion","said":["Birthday"]}]},{"number":2,"words":"Lena - a ring","details":[{"detail":"From","said":["me"]},{"detail":"To","said":["Lena"]},{"detail":"Occasion","said":["Birthday"]}]}]}

Example: a note with the tag "sailing": "Out with Lena on the Seahorse for two hours, then with Tom on that old raft."
Things: 1. Seahorse 2. old raft
{"each":[{"number":1,"words":"Out with Lena on the Seahorse for two hours","details":[{"detail":"With","said":["Lena"]},{"detail":"How long","said":["two hours"]}]},{"number":2,"words":"then with Tom on that old raft","details":[{"detail":"With","said":["Tom"]},{"detail":"How long","said":[]}]}]}`;

/** Asks what the note says for the other details of each of several things. */
export const eachRequest = (text: string, { name, details }: TagWithDetails, things: readonly string[]): AssistantRequest => {
  const lines = details.slice(1).map((one) => {
    const about = aboutOf(name, one.name) ?? (one.kind === "words" ? null : KIND_OF_ANSWER[one.kind]);
    return `- ${one.name}${about ? `: ${about}` : ""}`;
  });
  return {
    shape: "each",
    instructions: OF_EACH,
    text: `<note tag="${name}">\n${text}\n</note>\n<things>\n${things.map((one, at) => `${at + 1}. ${one}`).join("\n")}\n</things>\n<details>\n${lines.join("\n")}\n</details>`,
  };
};

/** What is said once and goes for everything in the note: "Christmas at Mom's. She got the scarf, Dad the socks." */
const FOR_ALL = /\b(?:occasion|holiday|event|when|date|day|year|season|trip)\b/i;
const LIKED = /^(?:loves?d?|adore[ds]?|like[ds]?|hate[ds]?|open(?:s|ed)?|unwrap(?:s|ped)|wore|cried)$/;

/**
 * Whether the words about a present have it the other way round: "I got a linen
 * apron" is no present from me. So does the first answer, when it has all of
 * them at the other end. Nothing is turned when the words also say it is right.
 */
function isTurned(about: string, from: readonly string[], to: readonly string[], { isDrawn, isAgainst }: { isDrawn: boolean; isAgainst: boolean }): boolean {
  const said = (about.match(/[\p{L}\p{N}'’]+/gu) ?? []).map(token);
  const everyone = [...from, ...to].filter((one) => !ME.test(one) && !WE.test(one));
  const ends = (its: readonly string[]) =>
    its
      .flatMap((one) => (one === "me" ? ["I", "me"] : one === "us" ? ["we", "us"] : everyone.length === 1 ? [one, "he", "she", "they", "him", "her", "them"] : [one]))
      .flatMap((one) => (LIKED.test(said[said.indexOf(token(one)) + 1] ?? "") && said.includes(token(one)) ? ["to" as const] : (endOf(about, one, everyone, isDrawn) ?? [])));
  const [givers, getters] = [ends(from), ends(to)];
  return (givers.includes("to") || getters.includes("from") || isAgainst) && !givers.includes("from") && !getters.includes("to");
}

/** Words like these say themselves who gave and who got. "Chess set for Talia" does not. */
const HANDED_OVER = /\b(?:g[ai]ves?|giving|gvae|got|gets?|brought|bought|made|sent|knit(?:ted)?|slipped|handed|ordered|found|from|by)\b/i;
/** "Me - a case of beer" and "got myself a brush" are no presents. */
const FOR_ONESELF = /\b(?:my|our)sel(?:f|ves)\b|\btreated (?:me|us)\b|^\P{L}*(?:me|us)\s*[-–—:(]/iu;
/** "Gave her n Paolo a rice cooker", "she and Paolo sent me a card": who that is stands somewhere else in the note. */
const TO_SOMEONE = /\b(?:him|her|them)(?=\s+(?:an?|the|some|n|and|&|\+|two|three|\d|[$£€])(?!\p{L}))/iu;
const FROM_SOMEONE = /\b(?:he|she|they)\s+(?:(?:n|and|&|\+)\s+\p{L}+\s+|\p{L}+\s+)?(?:gave|got|brought|sent|made|had|knit(?:ted)?|bought|slipped|handed)\b/iu;
/** "From the both of us", "he got us a weekend away": that is us, and not me and whoever else comes up. */
export const FROM_US = /\b(?:(?:from|off) (?:the )?(?:(?:all )?(?:both|two|three|four|five|all) of )?us(?! (?:and|n|&|\+))|we(?:['’](?:ve|d)| have| had)? (?:(?:all|both|also|just|finally) )?(?:g(?:av|iv)en?|got|bought|brought|made|built|sent|knit(?:ted)?|found|ordered|chose|picked))(?!\p{L})/iu;
export const TO_US = /\b(?:for|to|g(?:av|va)e|got|gets?|sent|mailed|left|brought|bought|made|knit(?:ted)?|handed|slipped) (?:the )?(?:(?:all )?(?:both|two|three|four|five|all) of )?us(?! (?:and|n|&|\+))(?!\p{L})/iu;
const IS_RELATIVE = new RegExp(`^(?:${RELATIVE})$`, "iu");
/** "A scooter (us), a drum (Grandma + Omar), $20 (gram, she never misses one)": who is in the brackets is everybody it is from, or for. */
function inBrackets(thing: string, text: string, people: readonly string[]): string[] {
  const inside = new RegExp(`${literally(thing)}[^\\n;,()]{0,12}\\(([^()]{1,60})\\)`, "iu").exec(text)?.[1] ?? "";
  const parts = inside.split(/\s*,\s*/).map((part) => part.split(/\s*(?:[+&/]|\band\b|\bn\b)\s*/iu).map((one) => (ME.test(one) ? "me" : WE.test(one) ? "us" : (people.find((other) => one !== "" && (isIn(one, other) || isIn(other, one))) ?? (IS_RELATIVE.test(one) ? one : undefined)))));
  // What comes after them, behind a comma, says something else.
  const other = parts.findIndex((names) => names.some((one) => one === undefined));
  return parts.slice(0, other < 0 ? undefined : other).flat().filter((one) => one !== undefined);
}

/**
 * Holds what a model says goes with each of several things against the note and
 * against `flat`, what was found for all of them together. Things that all the
 * same goes with are one set: two wine glasses and a corkscrew for the wedding.
 * What only a rule found (`added`) counts when somebody goes with it. Null when
 * the answer leaves out one of the others: what goes with the rest would be put on it.
 */
export function checkEach(each: z.infer<typeof saidOfEach>["each"], flat: readonly ReadDetail[], text: string, tag: TagWithDetails, added: readonly string[] = []): ReadDetail[] | null {
  const [first, ...others] = tag.details;
  const all = flat.filter(({ detail }) => detail === first?.name);
  const at = (detail: string) => flat.filter((one) => one.detail === detail).map(({ words: said }) => said);
  const named = [...new Set(flat.filter(({ kind }) => kind === "person").map(({ words: said }) => said))];
  const [from, to] = ["from", "to"].map((name) => others.find((one) => one.kind === "person" && norm(one.name) === name)?.name);

  const sender = senderIn(text, named);
  const its = all.map((_, index) => each.find(({ number }) => number === index + 1));
  if (all.some(({ words: said }, index) => its[index] === undefined && !added.includes(said))) return null;

  const copied = its.map((one) => (one && isIn(one.words, text) ? one.words : ""));
  /** "Dana had me, a teapot and a mug" tells of the mug as well, where all that was copied for that is "a mug". */
  const wordsOf = (index: number) => {
    const [own = "", thing = ""] = [copied[index], all[index]?.words];
    const more = words(own).length > words(thing).length + 1 ? [] : copied.filter((other) => isIn(thing, other) && words(other).length > words(own).length);
    return more.sort((a, b) => b.length - a.length)[0] ?? own;
  };

  const read = its.map((one, index) => {
    const about = wordsOf(index);
    const goes = new Map<string, string[]>();
    for (const { name, kind } of others) {
      const said = (one?.details ?? []).filter(({ detail }) => norm(detail) === norm(name)).flatMap((answer) => answer.said);
      if (kind === "words") {
        goes.set(name, at(name).filter((one) => said.some((other) => isIn(one, other) || isIn(other, one))));
        continue;
      }
      const known = kind === "person" ? named : at(name);
      const held = said.flatMap((one) => {
        // "Marcus and Leah" are two of them, "both of us" is us, and "Leah's mom" is not Leah.
        const inside = IS_SOMEBODYS.test(one) ? [] : known.filter((other) => isIn(other, one));
        return inside.length > 0 ? inside : (heldAgainst(one, kind, text) ?? []);
      });
      const kept = fullest(held).filter((one) => kind !== "person" || !isLeftOut(one, text));
      const told = kept.filter((one) => kept.length === 1 || !(EVERYBODY.test(one) || (one === "me" && kept.includes("us"))));
      // Who neither these words nor the first answer has there only came along with somebody who is.
      const isMeant = (name === to && TO_SOMEONE.test(about)) || (name === from && FROM_SOMEONE.test(about));
      const sure = told.filter((one) => at(name).some((other) => isIn(one, other) || isIn(other, one)) || one === "me" || one === "us" || isIn(one, about) || isMeant);
      goes.set(name, sure.length > 0 ? sure : told);
    }
    if (from && to) {
      const [givers = [], getters = []] = [goes.get(from), goes.get(to)];
      const isOther = (one: string, own: string, other: string) => !at(own).includes(one) && at(other).includes(one);
      const isAgainst = givers.length > 0 && getters.length > 0 && givers.every((one) => isOther(one, from, to)) && getters.every((one) => isOther(one, to, from));
      if (isTurned(about, givers, getters, { isDrawn: DREW.test(text), isAgainst })) goes.set(from, getters).set(to, givers);
      // "Grandma's box came. A kite for Leo, and for me a coat that was Grandpa's": all of it is from her.
      const isOutOfIt = sender !== null && about !== "" && !HANDED_OVER.test(about) && text.indexOf(about) > sender.at && !goes.get(to)?.some((one) => sender.names.includes(one));
      if (isOutOfIt) goes.set(from, sender.names);
      if (FROM_US.test(about) && goes.get(from)?.includes("me")) goes.set(from, ["us"]);
      if (TO_US.test(about) && goes.get(to)?.includes("me")) goes.set(to, ["us"]);
    }
    return { about, goes };
  });

  if (from && to) {
    const inside = all.map(({ words: said }) => inBrackets(said, text, named));
    const endsOf = (index: number) => [from, to].filter((end) => inside[index]?.some((one) => read[index]?.goes.get(end)?.some((other) => other === one || (one === "us" && other === "me"))));
    // In one list all brackets have the same end in them, also where the answer has somebody else for it.
    const [end, ...ends] = new Set(all.flatMap((_, index) => endsOf(index)));
    for (const [index, { goes }] of read.entries()) {
      const its = endsOf(index);
      for (const one of its.length === 0 && end !== undefined && ends.length === 0 ? [end] : its) if (inside[index]?.length) goes.set(one, inside[index] ?? []);
    }
  }

  for (const { name, kind } of others) {
    const [only, ...more] = at(name);
    if (only === undefined || more.length > 0) continue;
    // "$210 for both" is said of none by itself, and what the note begins with goes for all that comes after.
    const isForAll = FOR_ALL.test(name) && kind === "words" && all.every(({ words: said }) => text.toLowerCase().indexOf(only.toLowerCase()) < text.toLowerCase().indexOf(said.toLowerCase()));
    if (isForAll || read.every(({ goes }) => goes.get(name)?.length === 0)) for (const { goes } of read) goes.set(name, [only]);
  }

  // Nobody is at both ends, and what somebody bought for themselves is no present.
  const isMine = (said: readonly string[] | undefined) => said !== undefined && said.length > 0 && said.every((one) => one === "me" || one === "us");
  const kept = read.flatMap(({ about, goes }, index) => {
    const thing = all[index];
    const isNobodys = others.every(({ name, kind }) => kind !== "person" || goes.get(name)?.length === 0);
    if (!thing || (added.includes(thing.words) && isNobodys)) return [];
    if (from && to && isMine(goes.get(from)) && isMine(goes.get(to))) {
      if (FOR_ONESELF.test(about)) return [];
      goes.set(I_WAS_GIVEN.test(about) ? from : to, []);
    }
    return [{ thing, goes }];
  });

  const keyOf = (goes: ReadonlyMap<string, readonly string[]>) => others.map(({ name }) => [...(goes.get(name) ?? [])].map((one) => words(one).join(" ")).sort().join("|")).join("\n");
  const keys = [...new Set(kept.map(({ goes }) => keyOf(goes)))];
  return keys.flatMap((key, set) => {
    const same = kept.filter(({ goes }) => keyOf(goes) === key);
    const rest = others.flatMap(({ name, kind }) => (same[0]?.goes.get(name) ?? []).map((said) => ({ tag: tag.name, detail: name, kind, words: said })));
    return [...same.map(({ thing }) => thing), ...rest].map((one) => (set > 0 ? { ...one, set } : one));
  });
}
