import { type TaggedDTO, valueText } from "@clio/schema";
import { norm } from "./draftThing";
import type { Trait } from "./facets";

/** The tags in what was typed, without the # some people put before them. */
export const typedTags = (typed: string): string[] =>
  typed
    .split(",")
    .map((tag) => tag.trim().replace(/^#/, "").trim())
    .filter(Boolean);

/** What a list that fills itself can be narrowed down by: each detail, and the year. */
export function traitsOf({ date, values }: TaggedDTO): Trait[] {
  const year = date.slice(0, 4);
  return [
    ...values.map((value) => ({ group: value.name, value: value.thing?.id ?? norm(value.words ?? ""), label: valueText(value) })),
    // "Year" could be a detail, like that of a wine.
    ...(/^\d{4}$/.test(year) ? [{ group: "When", value: year, label: year, latestFirst: true as const }] : []),
  ];
}
