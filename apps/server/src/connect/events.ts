import { type calendarConnect, type DayEventsDTO, type EventDTO, formatEntryDate } from "@forget-me-not/schema";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import type { Db } from "../db/client.ts";
import { connectorAccounts, entries, entryEvents, notes, things } from "../db/schema.ts";
import { isNoStar } from "../things.ts";
import { type Connect, ConnectionProblem, calendarAccounts, calendarContext, lookAgain } from "./connections.ts";
import { FeedProblem } from "./feed.ts";
import { type CalendarEvent, NotACalendar } from "./ical.ts";
import { namedIn } from "./named.ts";

/** Every function here is scoped to one owner. Nothing reads or writes across accounts. */

const MAX_CALENDARS = 10;
const RECONNECT = "The address of your calendar no longer works. Connect it again.";
const WHICH_ADDRESS = 'Copy the one Google calls "Secret address in iCal format". It ends in .ics.';

function isTimezone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** Reads a calendar once to see that it is one, and keeps its address, locked. The same one again is not added twice. */
export async function connectCalendar(db: Db, connect: Connect, ownerId: string, input: z.output<typeof calendarConnect>): Promise<void> {
  if (!isTimezone(input.timezone)) throw new ConnectionProblem(400, "timezone: There is no timezone by that name");
  const before = await calendarAccounts(db, ownerId);
  const again = before.find((account) => connect.vault.open(account.secret, calendarContext(ownerId)) === input.address);
  if (!again && before.length >= MAX_CALENDARS) throw new ConnectionProblem(409, `You can connect up to ${MAX_CALENDARS} calendars. Remove one first.`);
  let name: string | null;
  try {
    name = await connect.calendars.check(input.address);
  } catch (error) {
    if (error instanceof NotACalendar) throw new ConnectionProblem(400, `That address does not lead to a calendar. ${WHICH_ADDRESS}`);
    if (error instanceof FeedProblem && error.reason === "gone") throw new ConnectionProblem(400, `There is no calendar at that address. ${WHICH_ADDRESS}`);
    throw error;
  }
  const data = { timezone: input.timezone };
  if (again) await db.update(connectorAccounts).set({ name, data }).where(eq(connectorAccounts.id, again.id));
  else {
    const secret = connect.vault.seal(input.address, calendarContext(ownerId));
    await db.insert(connectorAccounts).values({ ownerId, connector: "calendar", secret, name, data });
    await lookAgain(db, ownerId);
  }
}

/** Forgets a calendar's address. Entries keep what they say about the events they were built from. */
export async function disconnectCalendar(db: Db, connect: Connect, ownerId: string, id: string): Promise<void> {
  const [gone] = await db
    .delete(connectorAccounts)
    .where(and(eq(connectorAccounts.id, id), eq(connectorAccounts.ownerId, ownerId), eq(connectorAccounts.connector, "calendar")))
    .returning({ secret: connectorAccounts.secret });
  const address = gone && connect.vault.open(gone.secret, calendarContext(ownerId));
  if (address) connect.calendars.forget(address);
}

/** Where you were that day, going by its last quick note. */
async function timezoneOn(db: Db, ownerId: string, date: string): Promise<string | null> {
  const [note] = await db
    .select({ timezone: notes.timezone })
    .from(notes)
    .where(and(eq(notes.ownerId, ownerId), eq(notes.day, date)))
    .orderBy(desc(notes.capturedAt))
    .limit(1);
  return note && isTimezone(note.timezone) ? note.timezone : null;
}

/** What was in your calendars on a day. Not stored: a calendar changes, and only what an entry was built from is kept, with the entry. */
export async function dayEvents(db: Db, connect: Connect, ownerId: string, date: string): Promise<DayEventsDTO> {
  const accounts = await calendarAccounts(db, ownerId);
  if (accounts.length === 0) return { state: "off", problem: null, events: [] };
  const there = await timezoneOn(db, ownerId, date);
  const problems: string[] = [];
  const found = new Map<string, { event: CalendarEvent; calendar: string | null }>();
  const read = await Promise.all(
    accounts.map(async (account): Promise<{ events: CalendarEvent[]; problem: string | null }> => {
      const address = connect.vault.open(account.secret, calendarContext(ownerId));
      if (!address) return { events: [], problem: RECONNECT };
      try {
        return { events: await connect.calendars.eventsOn(address, date, there ?? account.data.timezone ?? "UTC"), problem: null };
      } catch (error) {
        if (error instanceof FeedProblem) return { events: [], problem: error.reason === "away" ? error.message : RECONNECT };
        if (error instanceof NotACalendar) return { events: [], problem: RECONNECT };
        throw error;
      }
    }),
  );
  read.forEach(({ events, problem }, index) => {
    const calendar = accounts.length > 1 ? (accounts[index]?.name ?? null) : null;
    if (problem) problems.push(calendar ? `${calendar}: ${problem}` : problem);
    // An invitation can be in two of them. It is still one event.
    for (const event of events) if (!found.has(event.id)) found.set(event.id, { event, calendar });
  });

  const mine =
    found.size === 0
      ? []
      : await db
          .select({ id: things.id, kind: things.kind, name: things.name, aliases: things.aliases, placeId: things.placeId, data: things.data })
          .from(things)
          .where(and(eq(things.ownerId, ownerId), inArray(things.kind, ["person", "place"]), isNoStar))
          .orderBy(asc(things.name), asc(things.id));
  const used =
    found.size === 0
      ? []
      : await db
          .select({ event: entryEvents.eventId, id: entries.id, title: entries.title, day: entries.day, precision: entries.datePrecision })
          .from(entryEvents)
          .innerJoin(entries, eq(entries.id, entryEvents.entryId))
          .where(and(eq(entries.ownerId, ownerId), inArray(entryEvents.eventId, [...found.keys()])))
          .orderBy(asc(entries.createdAt), asc(entries.id));

  return {
    state: problems.length > 0 ? "problem" : "ready",
    problem: problems.length > 0 ? problems.join(" ") : null,
    events: [...found.values()]
      .sort((a, b) => (a.event.from ?? "").localeCompare(b.event.from ?? "") || a.event.title.localeCompare(b.event.title))
      .map(({ event, calendar }): EventDTO => {
        const { others, ...rest } = event;
        return {
          ...rest,
          calendar,
          ...namedIn(event, mine),
          usedIn: used
            .filter((row) => row.event === event.id)
            .map((row) => ({ id: row.id, title: row.title, date: formatEntryDate(row.day, row.precision) })),
        };
      }),
  };
}
