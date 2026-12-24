import type { ThingSummary } from "@forget-me-not/schema";
import { freshId, isShortFor, nearlyCalled, norm, words } from "../assist/match.ts";
import { isShortName } from "../assist/shortNames.ts";
import type { NamedThing } from "../things.ts";

/**
 * Who the people are that Immich recognizes in your photos: somebody in the
 * log, somebody new to it, or nobody to name. Where the name could be several,
 * or is only like that of one, it has to be asked.
 */
export type Face = { is: "known" | "new"; person: ThingSummary } | { is: "open"; candidates: ThingSummary[] } | null;

/** What there is to know them by. */
export interface FacesKnown {
  /** Who they are, as you said, by their id in Immich. */
  tied: ReadonlyMap<string, ThingSummary>;
  /** The ones you left out. */
  nobody: ReadonlySet<string>;
  /** Whose photos they are, by their name in Immich. */
  account: string | null;
  persons: readonly NamedThing[];
}

/** The person the assistant makes of somebody in your photos. Always the same one, so that they are made once. */
export const personOfFace = (ownerId: string, immichId: string) => freshId(ownerId, `face|${immichId}`);

export function whoIs(ownerId: string, { id, name }: { id: string; name: string }, { tied, nobody, account, persons }: FacesKnown): Face {
  const person = tied.get(id) ?? persons.find((other) => other.id === personOfFace(ownerId, id));
  if (person) return { is: "known", person: { id: person.id, kind: "person", name: person.name } };
  if (nobody.has(id) || isYou(name, account)) return null;
  const [same, another] = persons.filter((other) => [other.name, ...other.aliases].some((theirs) => norm(theirs) === norm(name)));
  const [first = "", ...last] = words(name);
  /** Your Mike is Michael Torres there. */
  const goesByShort = (other: string) => {
    const [short = "", ...more] = words(other);
    return isShortName(short, first) && (more.length === 0 || last.length === 0 || more.at(-1) === last.at(-1));
  };
  const near = [...nearlyCalled(persons, { kind: "person", name, placeId: null }), ...persons.filter((other) => isShortFor(name, other.name) || isShortFor(other.name, name) || [other.name, ...other.aliases].some(goesByShort))];
  const candidates = [...new Map([...goingBy(name, persons), ...near].map((other) => [other.id, { id: other.id, kind: "person" as const, name: other.name }])).values()];
  // "Sam" could still be any of them, "Sam Okafor" is Sam Okafor.
  if (same && !another && (candidates.length <= 1 || words(name).length > 1)) return { is: "known", person: { id: same.id, kind: "person", name: same.name } };
  if (candidates.length > 0) return { is: "open", candidates };
  return { is: "new", person: { id: personOfFace(ownerId, id), kind: "person", name: name.slice(0, 200) } };
}

/** People in the log who might be meant by a name in Immich: the same name, or one that holds the other. */
export function goingBy(name: string, persons: readonly NamedThing[]): ThingSummary[] {
  const wanted = words(name);
  if (wanted.length === 0) return [];
  const holds = (outer: string[], inner: string[]) => inner.length > 0 && inner.every((word) => outer.includes(word));
  return persons
    .filter((person) =>
      [person.name, ...person.aliases].some((other) => {
        const theirs = words(other);
        return holds(theirs, wanted) || holds(wanted, theirs);
      }),
    )
    .slice(0, 6)
    .map(({ id, kind, name }) => ({ id, kind, name }));
}

/** You are in every entry already. Immich has you down under your own account's name, or part of it. */
export function isYou(name: string, accountName: string | null): boolean {
  const own = words(accountName ?? "");
  const theirs = words(name);
  return theirs.length > 0 && theirs.every((word) => own.includes(word));
}
