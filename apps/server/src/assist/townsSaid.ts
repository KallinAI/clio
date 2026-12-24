import { plainTown, type TownCalled, townsCalled } from "../connect/towns.ts";
import { literally, norm, words } from "./match.ts";
import { isSomewhere, sentencesOf, whoDid, withCapitals } from "./oldNoteRules.ts";

/**
 * Which towns a note speaks of. The model names a restaurant or a park and
 * forgets the town around it: "Flew to Denver for the offsite" has no place in
 * it. So whatever stands in a note the way a town does, and is one on the list
 * of all towns, is held against the note by itself.
 */

/** Any of these, also at the beginning of a sentence. Names go by their capitals, so the whole pattern cannot do without. */
const anyOf = (words: string) => `(?:${words.split(" ").map((word) => `[${word[0]?.toUpperCase()}${word[0]}]${word.slice(1)}`).join("|")})`;
/** "Home from Boston" says where you were. "A stamp from Lisbon" and "two brothers from Omaha" do not. */
const WENT = anyOf("home back flew fly flying flight flights drove drive driving drives train bus ferry ride road way trip came coming returned returning landed walked biked eye plane");
/** "in Denver", "drove up to Duluth", "home from Boston", but not "at Kasama": that is a restaurant, and a town as well. */
const BEFORE = `(?:${anyOf("in to around through visit visited visiting explored exploring leaving left reached")}|${WENT}(?:\\s+\\p{L}+){0,2}\\s+from)\\s+(?:${anyOf("the downtown old sunny rainy snowy")}\\s+)?`;
const NAME = "\\p{Lu}[\\p{L}'’]*\\.?(?:[ -](?:(?:de|del|la|las|los|el|of|the|upon|sur|am|an|der|do|da|di)[ -]){0,2}\\p{Lu}[\\p{L}'’]*\\.?){0,3}";
/** "Chicago to Madison": the first one stands in front, and is a town when the other one is. "Ode to Joy" is none. */
const SPOKEN_OF = new RegExp(`(?<![\\p{L}'’])${BEFORE}(${NAME})(?![\\p{L}'’-])|(?<![\\p{L}'’])(${NAME})(?=\\s+to\\s+(${NAME}))`, "gu");
/** Where nobody uses capitals, only a town that everyone knows counts, or one you went to: "in nice" is no trip to France. */
const IN_SMALL = new RegExp(`(?<![\\p{L}'’])(?:(${WENT}(?:\\s+\\p{L}+){0,2}\\s+(?:to|from))|in|to|around|visiting|visited)\\s+((?:[\\p{L}'’]+)(?:\\s[\\p{L}'’]+){0,2})`, "giu");
/** And only when one of these comes next, or nothing: "went to la with sam" is Los Angeles, "went to la fiesta" is a restaurant. */
const NAME_IS_OVER = new Set(
  "a about after again all alone also an and around as at ate back because before both but by cause cuz during early finally first for from had has he her here his i if in is it its just last late met monday my next no not now on or our over really saw she since so spent stayed still super that the their then there they this today together tomorrow tonight too took until up very via was we went were when where which while who with yesterday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thurs fri sat sun w ugh".split(" "),
);

/** "Got us a room in Leith", "booked a cabin in Estes": for another day. */
const BOOKED = /\b(?:got|get|booked|found|reserved|sorted|rented|paid for|grab(?:bed)?|snagged) (?:us |me |ourselves |myself )?(?:a|an|the|our|that|two|\d+)?\s?(?:\p{L}+ ){0,2}(?:rooms?|hotels?|airbnbs?|flats?|apartments?|cabins?|houses?|tables?|flights?|tickets?|seats?|trains?)\b[^.!?;:]*$/iu;
/** "Dana and I should go to Lisbon", "thinking about the job in Denver". */
const NOT_GONE = /\b(?:should|could|would|might|wants?|wanted|hop(?:e|es|ed|ing)|plan(?:s|ned|ning)?|dream\p{L}*|thinking|thought)\b[^.!?;:]*$/iu;

/** "Mom is still in Tucson", "she's in London that week". "Dinner was in Evanston" is something else. */
const SOMEBODY_IS = new RegExp(
  `(?:^|[.,;:!?–—(]\\s*|\\b(?:and|but|because|since|that|while|so|as|when|if)\\s+)(?:${anyOf("he she they mom mum dad")}|${anyOf("my our")}\\s\\p{L}+|(?!(?:It|This|That|There|Dinner|Lunch|Breakfast|Brunch|Today|Tonight|Everything|All|We|I)\\b)\\p{Lu}[\\p{L}]+(?:\\s(?:and\\s)?\\p{Lu}\\p{L}+)*)` +
    "(?:['’](?:s|re)|\\s(?:is|are|was|were|lives|lived))(?:\\s(?:still|back|now|again|currently|staying|living|stuck|off|away|out|up|down|over|both|all))*\\s$",
  "u",
);

/** "Carla is stuck in Tulsa", "her daughter's in Napa": whoever the note names, also in small letters, and somebody's somebody. */
const theyAreIn = (names: readonly string[]) =>
  new RegExp(`(?<![\\p{L}'’])(?:${[...names.filter((name) => name.length > 2).map(literally), "(?:my|our|her|his|their)\\s\\p{L}+"].join("|")})(?:['’]?s|\\s(?:is|was|lives|lived))(?:\\s(?:still|back|now|again|currently|staying|living|stuck|off|away|out|up|down|over|both|all))*\\s$`, "iu");

const RELATED = "(?:sisters?|brothers?|mother|father|mom|mum|dad|parents|folks|(?:grand)?(?:son|daughter|kid|child|children|parent|mother|father)s?|grandma|grandpa|aunts?|uncles?|cousins?|nieces?|nephews?|wife|husband|ex|partner|girlfriend|boyfriend|friends?|roommates?|mates?|in-laws)";
/** "Teresa from Omaha", "a guy all the way from Santa Rosa", "a client from Nashik". */
const IS_FROM = new RegExp(`(?:${NAME}|\\b(?:guys?|man|men|woman|women|lady|girl|boy|people|someone|somebody|anyone|neighbou?rs?|couple|team|crew|clients?|customers?|patients?|students?|tourists?|visitors?|guests?|drivers?|buyers?|vendors?|${RELATED}))\\s(?:(?:all the way|up|down|over|in|visiting|who (?:came|drove|flew)(?: in| up| down| over)?)\\s)*$`, "u");
/** "His sister in Amarillo", "my cousin over in Tulsa". */
const THEIR_FOLKS = new RegExp(`(?<![\\p{L}'’])(?:my|our|his|her|their|\\p{L}+['’]s)\\s(?:\\p{L}+\\s)?${RELATED}\\s(?:(?:out|over|down|up|back|who lives|living)\\s)*$`, "iu");
/** "He put his coat on and drove to some shop in Leicester", "u cant drive to kmart": where somebody else goes, lives or works. */
const GOES_THERE = /\b(?:go(?:es|ing|ne)?|went|driv(?:e|es|ing|en)|drove|fl(?:y|ies|ew|ying|own)|mov(?:e|es|ed|ing)|ran|run(?:s|ning)?|walk(?:s|ed|ing)?|travel\p{L}*|rides?|riding|rode|head(?:s|ed|ing)?|live[sd]?|living|work(?:s|ed|ing)?|stud(?:y|ies|ied|ying)|stay(?:s|ed|ing)?|visit(?:s|ed|ing)?|makes? it|made it|took off|been)\b/iu;
const IS_IN = /^(?:['’](?:s|re)|\s(?:is|are|was|were))\s/iu;
const SO_MANY = 14;
const isTheirWay = (how: string | undefined, before: string, named: readonly string[]) => {
  const who = whoDid(before, named);
  if (!who || who.isMe || /\b(?:i|me|we|us)\b/i.test(who.did) || who.did.trim().split(/\s+/).length > SO_MANY) return false;
  return how === "from" || GOES_THERE.test(who.did) || (how === "in" && IS_IN.test(who.did));
};
/** "The woman who sits near the Pune gate": something called after it. */
const NEAR_THE = /\b(?:near|behind|beyond|opposite|by)\s+the\s+$/iu;
/**
 * Whether a place is none of yours, every time the note names it: somebody else
 * is there ("Mom is still in Tucson"), comes from there or goes there ("the kids
 * drove to Leicester"), something is booked there or called after it. `named`
 * is everybody the note names, since where nobody uses capitals nothing else
 * tells who is somebody.
 */
export function isWhereTheyAre(place: string, told: string, named: readonly string[]): boolean {
  const theirs = theyAreIn(named);
  const stands = sentencesOf(told).flatMap((sentence) => [...sentence.matchAll(new RegExp(`(?<![\\p{L}'’])(?:(in|at|to|from)\\s+(?:the\\s+)?)?${literally(place.trim())}(?![\\p{L}\\p{N}])`, "giu"))].map(({ 0: found, 1: how, index }) => ({ how: how?.toLowerCase(), before: sentence.slice(0, index), after: sentence.slice(index + found.length) })));
  return stands.length > 0 && stands.every(({ how, before, after }) => {
    if (how === undefined) return NEAR_THE.test(before) && /^\s+\p{Ll}{3}/u.test(after);
    if (isTheirWay(how, before, named) || (how !== "to" && THEIR_FOLKS.test(before))) return true;
    return how === "from" ? IS_FROM.test(before) || named.some((name) => norm(before).endsWith(norm(name))) : how !== "to" && (SOMEBODY_IS.test(before) || theirs.test(before) || BOOKED.test(before));
  });
}

/** Which places of a reading are towns that only somebody else is in: "Mom is still in Tucson". "Omar is at Kasama" may be a restaurant, and yours. */
export async function townsOfOthers(places: readonly string[], told: string, named: readonly string[]): Promise<ReadonlySet<string>> {
  const theirs = places.filter((place) => isWhereTheyAre(place, told, named) && !new RegExp(`\\bat\\s+(?:the\\s+)?${literally(place.trim())}(?![\\p{L}\\p{N}])`, "iu").test(told));
  const meanings = await townsCalled(theirs);
  return new Set(theirs.filter((place) => (meanings.get(place) ?? []).length > 0));
}

const HE_DID = /^\W*(?:(?:and|but|so|then|also|apparently)\s+)*(?:he|she|they)\b(?!['’])/i;
const OF_ME = /\b(?:i|me|we|us|my|our|mine|ours|myself)\b/i;
/**
 * "He also left his wallet at Caesars Palace": a place that comes up only in what somebody else did, with not a word of you.
 * Only behind "he" and the like: "Mom had her eye done at Mercy" is most often said by who took her there.
 */
export function isTheirStory(place: string, told: string): boolean {
  const about = sentencesOf(told).filter((sentence) => new RegExp(`(?<![\\p{L}\\p{N}])${literally(place.trim())}(?![\\p{L}\\p{N}])`, "iu").test(sentence));
  return about.length > 0 && about.every((sentence) => HE_DID.test(sentence) && !OF_ME.test(sentence));
}

/** Shops that small towns are called like. */
const SHOPS = new Set(["goodwill", "staples", "ross", "gap"]);
const NO_TOWN = new Set(
  "january february march april may june july august september october november december monday tuesday wednesday thursday friday saturday sunday spring summer fall autumn winter christmas easter thanksgiving halloween english french spanish german italian god home work school church bed mom mum dad mama papa grandma grandpa i got went back came made moved drove flew headed walked ran biked".split(" "),
);

export interface TownSaid {
  /** As the note has it. */
  name: string;
  sentence: string;
  /** "Madison to Minneapolis, rain the whole time" does not say who went, and it is your note. */
  isOnTheWay: boolean;
}

/** "st louis" is St. Louis, and "nyc" is NYC. */
function spelledOut(name: string, meanings: readonly TownCalled[]): string {
  const onList = (meanings.find(({ isWellKnown }) => isWellKnown) ?? meanings[0])?.name ?? "";
  return plainTown(name) === plainTown(onList) ? onList : name.length <= 3 ? name.toUpperCase() : withCapitals(name);
}

/**
 * The towns a note speaks of, each once, in their order. `named` are the people
 * of the note and of the log: whoever is called Austin is no town.
 */
export async function townsSaid(told: string, named: readonly string[]): Promise<TownSaid[]> {
  const people = new Set(named.flatMap((name) => [norm(name), words(name)[0] ?? ""]));
  const theirs = theyAreIn(named);
  const isSmall = !/(?<=[\p{L},]\s)\p{Lu}\p{Ll}/u.test(told);
  const found: { name: string; sentence: string; towards: string | null; isSure: boolean; hasThe: boolean }[] = [];
  for (const sentence of sentencesOf(told)) {
    const said = [...sentence.matchAll(isSmall ? IN_SMALL : SPOKEN_OF)]
      .filter(({ index }) => !NOT_GONE.test(sentence.slice(0, index)) && !BOOKED.test(sentence.slice(0, index)) && !SOMEBODY_IS.test(sentence.slice(0, index)) && !theirs.test(sentence.slice(0, index)))
      .flatMap(({ 0: match, 1: one, 2: other = "", 3: towards = null, index }) => {
        if (!isSmall) return [{ name: one || other, towards, isSure: true, hasThe: new RegExp(`\\b[Tt]he\\s+${literally(one || other)}$`, "u").test(match) }];
        const after = sentence.slice(index + match.length - other.length);
        return [3, 2, 1].flatMap((count) => {
          const name = other.split(" ").slice(0, count).join(" ");
          const [next] = words(/^\s+[\p{L}'’]+/u.exec(after.slice(name.length))?.[0] ?? "");
          return next === undefined || NAME_IS_OVER.has(next) || people.has(next) ? [{ name, towards, isSure: one !== undefined, hasThe: false }] : [];
        });
      });
    for (const { name, towards, isSure, hasThe } of said) {
      // "Flew to Denver Monday" ends with a day, and "to Denver." with a full stop.
      const its = name.replace(/[.'’]+$/u, "").split(" ");
      while (its.length > 1 && NO_TOWN.has(norm(its.at(-1) ?? ""))) its.pop();
      const town = its.join(" ");
      if (town.length > 1 && !NO_TOWN.has(norm(town)) && !SHOPS.has(norm(town)) && !(isSmall && isSomewhere(town, told)) && !people.has(norm(town)) && !found.some((other) => norm(other.name) === norm(town))) found.push({ name: town, sentence, towards, isSure, hasThe });
    }
  }
  const meanings = await townsCalled(found.map(({ name }) => name));
  // "All the way through the Bach" is no town in Germany. The Bronx and The Dalles are called that.
  const real = found.filter(({ name, isSure, hasThe }) => meanings.get(name)?.some((town) => town.isWellKnown || (hasThe ? /^the\s/i.test(town.name) : isSure)));
  const towns = real.filter(({ towards }) => towards === null || real.some(({ name }) => towards.startsWith(name)));
  const isRoute = (sentence: string, from: string, to: string) => new RegExp(`^(?:[^:]{0,40}:\\s*)?${literally(from)} to ${literally(to)}(?![\\p{L}'’-])`, "u").test(sentence);
  return towns.map(({ name, sentence }) => ({
    name: isSmall ? spelledOut(name, meanings.get(name) ?? []) : name,
    sentence,
    isOnTheWay: towns.some((other) => isRoute(sentence, name, other.name) || isRoute(sentence, other.name, name)),
  }));
}
