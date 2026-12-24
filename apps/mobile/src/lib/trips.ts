import type { TripAnswer, TripDTO } from "@forget-me-not/schema";

/** Where the trips that were found are kept. Under "log", so they are looked for again when an entry changes. */
export const TRIPS = ["log", "trips"];

/** Two trips never begin on the same day. */
export const isSameTrip = (one: Pick<TripDTO, "from">, other: Pick<TripDTO, "from">) => one.from === other.from;

/** What is going to be said about a trip: what to call it, and what does not belong to it. */
export interface TripChoice {
  name: string;
  without: readonly string[];
}

/** A trip you said something about. Without a tag you said that it was none. */
export interface AnsweredTrip {
  trip: TripDTO;
  tag: string | null;
  /** How many entries the tag was put on, and those that did not have it. */
  count: number;
  changed: string[];
}

export const belongingTo = ({ entries }: TripDTO, { without }: TripChoice): string[] => entries.flatMap(({ id }) => (without.includes(id) ? [] : [id]));

/** Takes back what was said about it, so that it is offered again. */
export const takenBack = ({ trip: { from, to }, tag, changed }: AnsweredTrip): TripAnswer => ({ from, to, on: false, ...(tag !== null && changed.length > 0 ? { tag, entries: changed } : {}) });
