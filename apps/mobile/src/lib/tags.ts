import { TAG_STARTERS, type TagDTO, type TaggedDTO, type TagStarter, valueText } from "@forget-me-not/schema";
import { norm } from "./draftThing";
import type { Trait } from "./facets";

/** The tags in what was typed, without the # some people put before them. */
export const typedTags = (typed: string): string[] =>
  typed
    .split(",")
    .map((tag) => tag.trim().replace(/^#/, "").trim())
    .filter(Boolean);

/** One of the tags the assistant knows from the start. What it is for is written for the model, which reads about "the writer". */
export function starterCalled(name: string): TagStarter | undefined {
  const its = TAG_STARTERS.find((starter) => norm(starter.name) === norm(name));
  return its && { ...its, about: its.about.replace(/\bthe writer['’]s\b/g, "your").replace(/\bthe writer\b/g, "you") };
}

/** What a tag is for: what you said, or else what the assistant takes it to be for. Nothing, when nobody said. */
export const whatFor = ({ name, about }: Pick<TagDTO, "name" | "about">): string => asSentence(about ?? starterCalled(name)?.about ?? "");

const asSentence = (words: string) => (words ? `${words[0]?.toUpperCase() ?? ""}${words.slice(1)}${/[.!?…]$/.test(words) ? "" : "."}` : "");

/** A tag that nothing has any more and nothing is said about is only left over. */
export const isInUse = ({ entries, others, about, byHand, details }: TagDTO) => entries + others > 0 || about !== null || byHand || details.length > 0;

/** What a list that fills itself can be narrowed down by: each detail, and the year. */
export function traitsOf({ date, values }: TaggedDTO): Trait[] {
  const year = date.slice(0, 4);
  return [
    ...values.map((value) => ({ group: value.name, value: value.thing?.id ?? norm(value.words ?? ""), label: valueText(value) })),
    // "Year" could be a detail, like that of a wine.
    ...(/^\d{4}$/.test(year) ? [{ group: "When", value: year, label: year, latestFirst: true as const }] : []),
  ];
}
