import { FeedProblem, type FeedReader } from "./feed.ts";
import { type CalendarEvent, calendarName, eventsOn } from "./ical.ts";

/**
 * The calendars read lately, held in memory by their address. A calendar comes
 * whole, ten years of it for one day, so looking at a few days in a row should
 * not fetch it every time. No database, and nothing is written down.
 */
export interface Calendars {
  /** Reads a calendar and says what it calls itself. Throws when there is none at that address. */
  check(address: string): Promise<string | null>;
  eventsOn(address: string, date: string, timezone: string): Promise<CalendarEvent[]>;
  forget(address: string): void;
}

/** For this long a copy is as good as the calendar itself. */
const FRESH_MS = 10 * 60_000;
/** And for this long it is better than nothing, when the calendar does not answer. */
const KEEP_MS = 24 * 3_600_000;

interface Copy {
  text: string;
  name: string | null;
  readAt: number;
  /** What was already worked out from it, by day and timezone. */
  days: Map<string, CalendarEvent[]>;
}

export function createCalendars(read: FeedReader, now: () => number = Date.now): Calendars {
  const copies = new Map<string, Copy>();
  /** Reads that are under way. Two screens asking at once share one. */
  const asked = new Map<string, Promise<Copy>>();

  async function fetchCopy(address: string): Promise<Copy> {
    const text = await read(address);
    const copy: Copy = { text, name: calendarName(text), readAt: now(), days: new Map() };
    copies.set(address, copy);
    return copy;
  }

  async function open(address: string): Promise<Copy> {
    for (const [other, copy] of copies) if (now() - copy.readAt > KEEP_MS) copies.delete(other);
    const kept = copies.get(address);
    if (kept && now() - kept.readAt < FRESH_MS) return kept;
    let reading = asked.get(address);
    if (!reading) {
      reading = fetchCopy(address).finally(() => asked.delete(address));
      asked.set(address, reading);
    }
    try {
      return await reading;
    } catch (error) {
      if (kept && error instanceof FeedProblem && error.reason === "away") return kept;
      throw error;
    }
  }

  return {
    check: async (address) => (await open(address)).name,
    async eventsOn(address, date, timezone) {
      const copy = await open(address);
      const key = `${date} ${timezone}`;
      const known = copy.days.get(key) ?? eventsOn(copy.text, date, timezone);
      copy.days.set(key, known);
      return known;
    },
    forget: (address) => void copies.delete(address),
  };
}
