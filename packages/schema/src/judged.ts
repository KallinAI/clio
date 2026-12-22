import type { Reaction } from "./links.ts";

/** What may stand behind a word of praise without taking it over. "Good wine" is about the wine, "a great meal" about whatever was eaten. */
const STILL_ABOUT_IT =
  "it|this|that|them|one|ones|thing|stuff|and|but|or|as|at|for|to|too|though|tho|again|overall|honestly|tbh|considering|in|on|with|w|from|all|by|if|when|because|since|so|now|today|tonight|meal|food|dish|place|spot|restaurant|dinner|lunch|brunch|breakfast|book|movie|film|show|read|watch|game|album|song|enough|even|actually|really|i|we|she|he|they|the|a|an|my|every|ever|lol|haha";
const said = (praise: string) => new RegExp(`\\b(?:${praise})\\b(?!\\s+(?!(?:${STILL_ABOUT_IT})\\b)\\p{L})`, "iu");
/** The first that fits counts, so "nothing special, fine" is fine and "so good" is not merely good. */
const JUDGED: [RegExp, Reaction][] = [
  [/^(?:still )?love$|\b(?:the best|love (?:it|this|that|them))\b/i, "loved"],
  [said("loved|amazing|incredible|unreal|fantastic|phenomenal|delicious|outstanding|excellent|brilliant|divine|heavenly|spectacular|perfect|perfection|epic|insane|stunning|superb|wonderful|unbelievable|mind[- ]?(?:blown|blowing)|obsessed|masterpiece|so good"), "loved"],
  [said("hated|awful|terrible|horrible|gross|disgusting|disappointing|let ?down|bland|boring|dull|overrated|overhyped"), "disliked"],
  [said("fine|okay|ok|alright|so-so|meh|nothing special|decent|average|mediocre|basic"), "fine"],
  [said("liked|enjoyed|great|good|nice|tasty|solid|lovely|not bad"), "liked"],
];
/** "Not good", "wasn't great", "could have been better", "solid, though a bit slow": up to you to say what that comes to. */
const TURNED = /\b(not(?! bad\b)|never|hardly|could|should|would|than|but|(?:al)?though(?=\s+\p{L}))\b|n['’]t\b/iu;

/**
 * How someone found something, in their own words about it: "loved it", "it was
 * amazing". Null when it says nothing of the kind, and "unclear" when it does
 * but the other way round or only half.
 */
export function judgedIn(about: string): Reaction | "unclear" | null {
  const found = JUDGED.find(([words]) => words.test(about));
  return found ? (TURNED.test(about) ? "unclear" : found[1]) : null;
}

const BEFORE = /^(?:(?:it|this|that|which)(?:\s+(?:was|is)|['’]s)?\s+|(?:i|we|really|absolutely|totally|pretty|just|very|kinda|honestly|actually|quite|such an?|an?)\s+)+/i;
const AFTER = /\s+(?:it|this|that|them|one|book|movie|film|show|read|watch|game|album|meal|food|place|spot|overall|again|all of it|every (?:minute|page|bite|second|word)(?: of it)?)$/i;

/**
 * The same for a remark in a list: "loved it, cried at the end". Only where that
 * is said of the thing itself, so "great patio" and "good for groups" do not count.
 */
export function judgedInRemark(remark: string): Reaction | null {
  if (TURNED.test(remark)) return null;
  for (const piece of remark.split(/\s*[,.;:!?()\n]+\s*|\s+[-–—]\s+/)) {
    const bare = piece.trim().replace(BEFORE, "").replace(AFTER, "");
    const found = JUDGED.find(([words]) => words.exec(bare)?.[0].length === bare.length);
    if (bare && found) return found[1];
  }
  return null;
}
