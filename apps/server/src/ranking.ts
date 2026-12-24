import { REACTIONS, type Reaction } from "@forget-me-not/schema";

/**
 * Where something belongs on a ranked list, worked out from how you found it
 * and from which of two was better. No database, no network.
 */

/** Something that has its place on the list. */
export interface Placed {
  id: string;
  /** How you last found it, when you said. */
  reaction: Reaction | null;
}

/** One answer about what is being placed: it was better than the other one, or not. */
export interface Answer {
  other: string;
  better: boolean;
}

/** The places it can still take: before `others[from]` at the earliest, and just before `others[to]` at the latest. */
export interface Range {
  from: number;
  to: number;
}

/**
 * The places that agree with what you said, the latest answer first. An answer
 * that contradicts a later one no longer counts, and neither does the reaction
 * when the answers put it somewhere else. So there is always a place.
 */
export function rangeOf(others: readonly Placed[], reaction: Reaction | null, answers: readonly Answer[]): Range {
  let range: Range = { from: 0, to: others.length };
  const narrow = ({ from, to }: Range) => {
    const both = { from: Math.max(range.from, from), to: Math.min(range.to, to) };
    if (both.from <= both.to) range = both;
  };
  for (const { other, better } of answers) {
    const at = others.findIndex(({ id }) => id === other);
    if (at >= 0) narrow(better ? { from: 0, to: at } : { from: at + 1, to: others.length });
  }
  if (reaction) narrow(among(others, reaction));
  return range;
}

/** The answers that no longer agree with how you found it, now that you said so. */
export function outdated<T extends Answer>(others: readonly Placed[], reaction: Reaction, answers: readonly T[]): T[] {
  const { from, to } = rangeOf(others, reaction, []);
  return answers.filter((answer) => {
    const its = rangeOf(others, null, [answer]);
    return its.from > to || its.to < from;
  });
}

/** The part of a list where things with a reaction are: under everything you liked more, above everything you liked less. */
function among(others: readonly Placed[], reaction: Reaction): Range {
  const mine = REACTIONS.indexOf(reaction);
  let [from, to] = [0, others.length];
  let [first, last] = [-1, -1];
  others.forEach((other, at) => {
    if (!other.reaction) return;
    const its = REACTIONS.indexOf(other.reaction);
    if (its < mine) from = at + 1;
    if (its > mine) to = Math.min(to, at);
    if (its === mine) [first, last] = [first < 0 ? at : first, at];
  });
  // Moved by hand, a list does not have to go from loved to disliked. All with the same reaction are in the range then.
  if (first >= 0) return { from: Math.min(from, first), to: Math.max(to, last + 1) };
  return from <= to ? { from, to } : { from: to, to: from };
}

/** The best guess: the middle of the places it can still take. */
export const middleOf = ({ from, to }: Range): number => Math.floor((from + to) / 2);

/** What to compare it with next, the most telling first. None when its place is settled. */
export function nextAgainst(others: readonly Placed[], range: Range): string[] {
  const middle = middleOf(range);
  return others
    .map(({ id }, at) => ({ id, at }))
    .slice(range.from, range.to)
    .sort((a, b) => Math.abs(a.at - middle) - Math.abs(b.at - middle))
    .map(({ id }) => id);
}
