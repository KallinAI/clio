import { plainTown, type TownCalled, townsCalled } from "../connect/towns.ts";
import { literally, norm, words } from "./match.ts";
import { isSomewhere, sentencesOf, withCapitals } from "./oldNoteRules.ts";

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

/** "Dana and I should go to Lisbon", "thinking about the job in Denver". */
const NOT_GONE = /\b(?:should|could|would|might|wants?|wanted|hop(?:e|es|ed|ing)|plan(?:s|ned|ning)?|dream\p{L}*|thinking|thought)\b[^.!?;:]*$/iu;

/** "Mom is still in Tucson", "she's in London that week". "Dinner was in Evanston" is something else. */
const SOMEBODY_IS = new RegExp(
  `(?:^|[.,;:!?–—(]\\s*|\\b(?:and|but|because|since|that|while|so|as|when|if)\\s+)(?:${anyOf("he she they mom mum dad")}|${anyOf("my our")}\\s\\p{L}+|(?!(?:It|This|That|There|Dinner|Lunch|Breakfast|Brunch|Today|Tonight|Everything|All|We|I)\\b)\\p{Lu}[\\p{L}]+(?:\\s(?:and\\s)?\\p{Lu}\\p{L}+)*)` +
    "(?:['’](?:s|re)|\\s(?:is|are|was|were|lives|lived))(?:\\s(?:still|back|now|again|currently|staying|living|stuck|off|away|out|up|down|over|both|all))*\\s$",
  "u",
);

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
  const isSmall = !/(?<=[\p{L},]\s)\p{Lu}\p{Ll}/u.test(told);
  const found: { name: string; sentence: string; towards: string | null; isSure: boolean }[] = [];
  for (const sentence of sentencesOf(told)) {
    const said = [...sentence.matchAll(isSmall ? IN_SMALL : SPOKEN_OF)]
      .filter(({ index }) => !NOT_GONE.test(sentence.slice(0, index)) && !SOMEBODY_IS.test(sentence.slice(0, index)))
      .flatMap(({ 0: match, 1: one, 2: other = "", 3: towards = null, index }) => {
        if (!isSmall) return [{ name: one || other, towards, isSure: true }];
        const after = sentence.slice(index + match.length - other.length);
        return [3, 2, 1].flatMap((count) => {
          const name = other.split(" ").slice(0, count).join(" ");
          const [next] = words(/^\s+[\p{L}'’]+/u.exec(after.slice(name.length))?.[0] ?? "");
          return next === undefined || NAME_IS_OVER.has(next) || people.has(next) ? [{ name, towards, isSure: one !== undefined }] : [];
        });
      });
    for (const { name, towards, isSure } of said) {
      // "Flew to Denver Monday" ends with a day, and "to Denver." with a full stop.
      const its = name.replace(/[.'’]+$/u, "").split(" ");
      while (its.length > 1 && NO_TOWN.has(norm(its.at(-1) ?? ""))) its.pop();
      const town = its.join(" ");
      if (town.length > 1 && !NO_TOWN.has(norm(town)) && !(isSmall && isSomewhere(town, told)) && !people.has(norm(town)) && !found.some((other) => norm(other.name) === norm(town))) found.push({ name: town, sentence, towards, isSure });
    }
  }
  const meanings = await townsCalled(found.map(({ name }) => name));
  const real = found.filter(({ name, isSure }) => meanings.get(name)?.some(({ isWellKnown }) => isWellKnown || isSure));
  const towns = real.filter(({ towards }) => towards === null || real.some(({ name }) => towards.startsWith(name)));
  const isRoute = (sentence: string, from: string, to: string) => new RegExp(`^(?:[^:]{0,40}:\\s*)?${literally(from)} to ${literally(to)}(?![\\p{L}'’-])`, "u").test(sentence);
  return towns.map(({ name, sentence }) => ({
    name: isSmall ? spelledOut(name, meanings.get(name) ?? []) : name,
    sentence,
    isOnTheWay: towns.some((other) => isRoute(sentence, name, other.name) || isRoute(sentence, other.name, name)),
  }));
}
