import type { ExtractedLink } from "@clio/schema";

/**
 * How you found something, when you said it right after naming it: "the short
 * rib, it was amazing". A small model now and then leaves that out, and it is
 * half of what the log is for. Anything less clear is left alone.
 */

type Reaction = NonNullable<ExtractedLink["reaction"]>;

/** The first that fits counts, so "nothing special, fine" is fine and "so good" is not merely good. */
const JUDGED: [RegExp, Reaction][] = [
  [/\b(loved|amazing|incredible|unreal|fantastic|phenomenal|delicious|outstanding|so good|the best)\b/i, "loved"],
  [/\b(hated|awful|terrible|horrible|gross|disgusting|disappointing|let ?down)\b/i, "disliked"],
  [/\b(fine|okay|ok|alright|so-so|meh|nothing special)\b/i, "fine"],
  [/\b(liked|enjoyed|great|good|nice|tasty)\b/i, "liked"],
];
/** "Not good", "wasn't great", "could have been better": up to you to say what that comes to. */
const TURNED = /\b(not|never|hardly|could|should|would|than|but)\b|n['’]t\b/i;
/** From here on it is about something else: "and the place was packed", "and she loved hers". */
const ANOTHER = /\b(and|then|while|with|which made)\s+(the|a|an|my|our|we|she|he|they|her|his)\b/i;
const GOES_ON = /^(it|loved|liked|hated|enjoyed|so good|was)\b/i;

/** `others` are the names of whatever and whoever else is in the day: past one of those, it is about them. */
export function reactionSaid(name: string, told: string, others: readonly string[]): Reaction | null {
  const wanted = name.trim().toLowerCase();
  if (wanted.length < 3) return null;
  const sentences = told.split(/(?<=[.!?])\s+|\n+/);
  for (const [index, sentence] of sentences.entries()) {
    const at = sentence.toLowerCase().indexOf(wanted);
    if (at < 0) continue;
    const next = sentences[index + 1] ?? "";
    const after = `${sentence.slice(at + wanted.length)}${GOES_ON.test(next) ? ` ${next}` : ""}`;
    const lower = after.toLowerCase();
    const ends = [ANOTHER.exec(after)?.index ?? -1, ...others.map((other) => lower.indexOf(other.toLowerCase()))].filter((end) => end >= 0);
    const about = after.slice(0, Math.min(after.length, ...ends));
    const found = JUDGED.find(([words]) => words.test(about));
    if (found) return TURNED.test(about) ? null : found[1];
  }
  return null;
}
