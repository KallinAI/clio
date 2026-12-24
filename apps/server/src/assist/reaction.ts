import { judgedIn, type Reaction } from "@forget-me-not/schema";
import { literally, SMALL, words } from "./match.ts";

/**
 * How you found something, when you said it right after naming it: "the short
 * rib, it was amazing". A small model now and then leaves that out, and it is
 * half of what the log is for. Anything less clear is left alone.
 */

/** From here on it is about something else: "and the place was packed", "and she loved hers". */
const ANOTHER = /\b(and|then|while|with|which made)\s+(the|a|an|my|our|we|she|he|they|her|his)\b/i;
const GOES_ON = /^(it|loved|liked|hated|enjoyed|so good|was|still (love|like)d? (it|them))\b/i;

/** What you say of something named a sentence before: "I loved every minute of it". Not "she hated it". */
const OF_IT = /^\W*(?:(?:and|but|so|still|honestly|really|absolutely|just|totally|also|i|we)\s+)*(?:loved|hated|liked|enjoyed|adored|(?:can|could)(?:['’]?t|n['’]?t|not) stand)\b[^.;!?]*\bit\b/i;

const TASTED = /\btast(?:e[ds]?|ing)\b/i;
/** Whether some words name something, by any word of its name that says something: "Spicy ramen" is "ramen … the spicy one". */
const names = (said: string, name: string) => words(name).some((word) => word.length > 3 && !SMALL.has(word) && words(said).includes(word));
/** "Chowder at the Careys Bay Hotel, very good", "fish and chips from Leo Burdock's, nothing has ever tasted that good", "The Thing at the Savoy, loved it": of what you had or saw there, and not of where it was. */
export function isOfTheFood(place: string, told: string, had: readonly string[]): boolean {
  const wanted = place.trim().toLowerCase();
  const stands = told.split(/(?<=[.!?])\s+|\n+/).flatMap((sentence) => {
    const its = sentence.toLowerCase();
    const at = its.indexOf(wanted);
    return at < 0 ? [] : [{ before: its.slice(0, at), after: its.slice(at + wanted.length) }];
  });
  return had.length > 0 && stands.length > 0 && stands.every(({ before, after }) => TASTED.test(after) || had.some((one) => names(before, one)));
}

/** Words that say how something was, in one way or another. Only whether they do counts here, and not what they come to. */
const JUDGING =
  "good|great|better|bad|amazing|awesome|incredible|insane|unreal|fantastic|perfect|excellent|delicious|divine|heaven(?:ly)?|bliss|gorgeous|fabulous|spectacular|superb|stunning|brilliant|wonderful|beautiful|lovely|outstanding|phenomenal|unbelievable|sublime|epic|terrible|horrible|awful|gross|disgusting|tasty|yum(?:my)?|love[ds]?|like[ds]?|enjoyed|adored|hated|decent|fine|ok(?:ay)?|all ?right|so-so|meh|mid|average|mediocre|nothing special|nice|weird|bland|dry|soggy|greasy|burnt|salty|stale|chewy|rubbery|watery|bitter|overcooked|undercooked|underwhelming|solid|worth|overrated|overhyped|overpriced|predictable|boring|bored|dull|slow|funny|funnier|hilarious|gripping|disappoint\\p{L}*|let ?down|rec+om+end\\p{L}*|obsessed|masterpiece|treat|wow|fire|banger|slaps|slapped|killer|chef['’]?s kiss|can(?:not|['’]?t| not) stand|regret(?:t?ed)?|(?:one|two|three|four|five|\\d) stars?|\\d+ ?(?:\\/|out of) ?\\d+";
/** "The best fish I've eaten in years", and not "my best friend". */
const BEST = /\b(?:best|worst|favou?rite)\b(?!\s+(?:friends?|man|men|buddy|buddies|mates?|pals?|before|of luck|wishes|regards)\b)/i;
/** What may follow such a word without taking it over. "Good enough", "great movie", "great, though". */
const STILL_OF_IT = "and|but|or|for|as|at|too|though|tho|tbh|again|overall|to|with|it|one|ones|than|enough|lol|haha|ever|so|the|then|now|today|tonight|because|when|if|in|on|movie|film|show|book|read|game|album|song|music|podcast|episode|season|meal|food|dish|drink|stuff|thing";
const JUDGES = new RegExp(`(?<![\\p{L}\\p{N}])(?:${JUDGING})(?![\\p{L}\\p{N}])(?:\\s+(\\p{L}+))?`, "giu");
const isStillOfIt = new RegExp(`^(?:${STILL_OF_IT})$`, "i");
/** "The carbonara was cold", and not "cold enchiladas". */
export const cameCold = (name: string, told: string): boolean => new RegExp(`${literally(name.trim())}\\s+(?:was|were|came|arrived|got)\\s+(?:\\p{L}+\\s+){0,2}cold(?!\\p{L})`, "iu").test(told);
/** "The eel was great", "her lasagna is still the best", given what stands after the name. Who knows that has had it. */
export const isPraised = (after: string): boolean => judgedIn(/^\s+(?:was|were|is|are|tasted)\b(.*)/iu.exec(after)?.[1] ?? "") !== null;

/**
 * Whether some words of the note say how something was: "way too salty",
 * "honestly the best thing all week". "Got some of it on my good coat" does not,
 * and neither does "I cried", which may be praise or not.
 */
export function judgesIt(copied: string, name: string, told: string): boolean {
  const isThere = (said: string) => told.toLowerCase().includes(said.toLowerCase());
  const [best] = BEST.exec(copied) ?? [];
  if (best !== undefined && isThere(best)) return true;
  if (/\bcold\b/i.test(copied) && cameCold(name, told)) return true;
  return [...copied.matchAll(JUDGES)].some(({ 0: all, 1: next }) => isThere(next === undefined ? all : all.slice(0, -next.length).trim()) && (next === undefined || isStillOfIt.test(next) || words(name).includes(next.toLowerCase())));
}

/** `others` are the names of whatever and whoever else is in the day: past one of those, it is about them. */
export function reactionSaid(name: string, told: string, others: readonly string[]): Reaction | null {
  const wanted = name.trim().toLowerCase();
  if (wanted.length < 3) return null;
  const sentences = told.split(/(?<=[.!?])\s+|\n+/);
  for (const [index, sentence] of sentences.entries()) {
    const at = sentence.toLowerCase().indexOf(wanted);
    if (at < 0) continue;
    // "Amazing short rib", with nothing in between.
    const ahead = /(\p{L}+) $/u.exec(sentence.slice(0, at))?.[1];
    const praised = ahead && !/^(?:not|liked|loved|hated|enjoyed)$/i.test(ahead) ? judgedIn(ahead) : null;
    if (praised && praised !== "unclear" && !/\b(?:not|no|never)\s+(?:\p{L}+ )?$/iu.test(sentence.slice(0, at).replace(/\p{L}+ $/u, ""))) return praised;
    const next = sentences[index + 1] ?? "";
    const after = `${sentence.slice(at + wanted.length)}${GOES_ON.test(next) ? ` ${next}` : ""}`;
    const lower = after.toLowerCase();
    const another = Math.min(after.length, ...others.map((other) => lower.indexOf(other.toLowerCase())).filter((end) => end >= 0));
    // "Pasta, good wine": what is said right before the next one is about that.
    const before = another < after.length ? Math.max(after.lastIndexOf(",", another), after.lastIndexOf(";", another)) : -1;
    const found = judgedIn(after.slice(0, Math.min(before >= 0 ? before : another, ANOTHER.exec(after)?.index ?? after.length)));
    if (found) return found === "unclear" ? null : found;
    // "Gave The Goldfinch one last chance. I stopped on page ninety. I can't stand a single person in it."
    for (const later of another < after.length ? [] : sentences.slice(index + 1, index + 3)) {
      if (others.some((other) => later.toLowerCase().includes(other.toLowerCase()))) break;
      const its = OF_IT.test(later) ? judgedIn(later) : null;
      if (its && its !== "unclear") return its;
    }
  }
  return null;
}
