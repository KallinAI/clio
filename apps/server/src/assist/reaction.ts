import { judgedIn, type Reaction } from "@clio/schema";

/**
 * How you found something, when you said it right after naming it: "the short
 * rib, it was amazing". A small model now and then leaves that out, and it is
 * half of what the log is for. Anything less clear is left alone.
 */

/** From here on it is about something else: "and the place was packed", "and she loved hers". */
const ANOTHER = /\b(and|then|while|with|which made)\s+(the|a|an|my|our|we|she|he|they|her|his)\b/i;
const GOES_ON = /^(it|loved|liked|hated|enjoyed|so good|was|still (love|like)d? (it|them))\b/i;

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
  }
  return null;
}
