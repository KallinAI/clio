import type { Reaction } from "./links.ts";

/** The first that fits counts, so "nothing special, fine" is fine and "so good" is not merely good. */
const JUDGED: [RegExp, Reaction][] = [
  [/\b(loved|amazing|incredible|unreal|fantastic|phenomenal|delicious|outstanding|so good|the best)\b/i, "loved"],
  [/\b(hated|awful|terrible|horrible|gross|disgusting|disappointing|let ?down)\b/i, "disliked"],
  [/\b(fine|okay|ok|alright|so-so|meh|nothing special)\b/i, "fine"],
  [/\b(liked|enjoyed|great|good|nice|tasty)\b/i, "liked"],
];
/** "Not good", "wasn't great", "could have been better": up to you to say what that comes to. */
const TURNED = /\b(not|never|hardly|could|should|would|than|but)\b|n['’]t\b/i;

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
