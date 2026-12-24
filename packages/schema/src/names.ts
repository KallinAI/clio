import { literally } from "./clean.ts";

/** "Dana", "Dana and Theo", "Dana, Theo and Omar". */
export const listed = (names: readonly string[]): string => [names.slice(0, -1).join(", "), names.at(-1)].filter(Boolean).join(" and ");

/** Names that are also words. In small letters they are most likely the word. */
const ALSO_WORDS = new Set(
  "amber april art august autumn bill chance chase daisy dawn dean drew eve faith frank gene ginger grace grant hope hunter ivy jack jay joy june lily mark may miles olive pat pearl penny ray rob robin rose ruby sue summer sunny violet will".split(" "),
);

export const isAlsoAWord = (name: string): boolean => ALSO_WORDS.has(name.toLowerCase());

/** Whom some words name, as it is written there. */
export function namedIn(text: string, names: readonly string[]): string[] {
  if (names.length === 0 || text.trim() === "") return [];
  // The longest first, so that "Sam Rivera" is not taken for Sam.
  const any = [...names].sort((a, b) => b.length - a.length).map(literally).join("|");
  const found = [...text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])(?:${any})(?![\\p{L}\\p{N}])`, "giu"))].map(([name]) => name).filter((name) => !ALSO_WORDS.has(name));
  return [...new Map(found.map((name) => [name.toLowerCase(), name])).values()];
}

/** Not what anybody is called by alone. */
const TITLES = new Set("aunt uncle auntie grandma grandpa granny cousin mr mrs ms miss dr the old big little".split(" "));

/** A name and the first name in it: "Sam Rivera" and "Sam", but not "Aunt". */
export function calledBy(name: string): string[] {
  const [first = ""] = name.trim().split(/\s+/);
  return first.length < 2 || TITLES.has(first.toLowerCase().replace(".", "")) ? [name.trim()] : [name.trim(), first];
}
