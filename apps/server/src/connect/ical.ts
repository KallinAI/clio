import { createHash } from "node:crypto";
import ICAL from "ical.js";

/**
 * Reads a calendar feed: which events there were on a day. No network, no
 * database. The library knows the format, its repeats and its timezones; what
 * is added here is getting to one day without walking through ten years of a
 * daily event, and leaving out what did not happen.
 */
export interface CalendarEvent {
  /** The same every time the calendar is read. Each event of a series has its own. */
  id: string;
  title: string;
  location: string | null;
  /** When it starts and ends as the clock reads there: "2026-12-21T18:00:00". Null when it lasts all day. */
  from: string | null;
  to: string | null;
  startsAt: string | null;
  /** Who else was asked along and did not say no, by the names the calendar has for them. */
  others: string[];
}

/** The text is not a calendar, or not one that can be read. */
export class NotACalendar extends Error {}

const DAY_MS = 86_400_000;
const MAX_EVENTS = 60;
/** With more people than this asked along, it says nothing about who you were with. */
const MAX_OTHERS = 12;
/** More repeats than this between its start and the day, after jumping ahead, and it is left out. */
const MAX_STEPS = 5_000;

/** Also takes out the invisible characters some programs leave in, which the database will not store. */
const clean = (text: string) => text.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim();

const ONE_EVENT = /^BEGIN:VEVENT\r?\n[\s\S]*?^END:VEVENT\r?$/gim;

function parse(text: string): unknown[] {
  try {
    return ICAL.parse(text);
  } catch {
    // A single event written wrong makes the whole file unreadable. So each is tried on its own, and the bad ones go.
    const readable = text.replace(ONE_EVENT, (event) => {
      try {
        ICAL.parse(event);
        return event;
      } catch {
        return "";
      }
    });
    return ICAL.parse(readable);
  }
}

function calendarsIn(text: string): ICAL.Component[] {
  let parsed: unknown[];
  try {
    parsed = parse(text.replace(/^\uFEFF/, "").trimStart());
  } catch {
    throw new NotACalendar("It could not be read.");
  }
  // One calendar comes as itself, several as a list of them.
  const all = typeof parsed[0] === "string" ? [parsed] : (parsed as unknown[][]);
  const found = all.map((jCal) => new ICAL.Component(jCal as [string, unknown[], unknown[]])).filter((component) => component.name === "vcalendar");
  if (found.length === 0) throw new NotACalendar("There is no calendar in it.");
  return found;
}

function textOf(component: ICAL.Component, property: string): string | null {
  const value = component.getFirstPropertyValue(property);
  return typeof value === "string" && clean(value) ? clean(value) : null;
}

/** What a calendar calls itself. Google puts your address here for your own calendar. */
export function calendarName(text: string): string | null {
  return textOf(calendarsIn(text)[0] as ICAL.Component, "x-wr-calname")?.slice(0, 200) ?? null;
}

/** Days since 1970 of the date a time falls on, by its own clock. */
const dayNumber = (time: ICAL.Time) => Date.UTC(time.year, time.month - 1, time.day) / DAY_MS;

/** A time with no timezone: it means that hour on the clock, wherever you are. */
const isFloating = (time: ICAL.Time) => !time.isDate && time.zone === ICAL.Timezone.localTimezone;

const sameMoment = (a: ICAL.Time, b: ICAL.Time) => (a.isDate || b.isDate ? dayNumber(a) === dayNumber(b) : a.toUnixTime() === b.toUnixTime());

/** Every value of a property that can be there more than once, each with one or more times in it. */
function timesOf(component: ICAL.Component, property: string): ICAL.Time[] {
  return component.getAllProperties(property).flatMap((one) =>
    one.getValues().flatMap((value): ICAL.Time[] => (value instanceof ICAL.Time ? [value] : value instanceof ICAL.Period ? [value.start] : [])),
  );
}

/**
 * Where to start counting a series from. Every so many days or weeks looks the
 * same from any of its starts, so a long one can be joined shortly before the
 * day. Not when it ends after a number of times: that has to be counted.
 */
function startNear(start: ICAL.Time, rule: ICAL.Recur, day: number): ICAL.Time {
  const days = rule.freq === "DAILY" ? 1 : rule.freq === "WEEKLY" ? 7 : 0;
  if (days === 0 || rule.count) return start;
  const step = days * Math.max(1, rule.interval);
  const skip = (Math.floor((day - dayNumber(start)) / step) - 1) * step;
  if (skip <= 0) return start;
  const near = start.clone();
  near.adjust(skip, 0, 0, 0);
  return near;
}

/** The starts of a series that fall from one day up to and with another. */
function repeatsBetween(event: ICAL.Event, first: number, last: number): ICAL.Time[] {
  const { component, startDate } = event;
  const found: ICAL.Time[] = [];
  const take = (time: ICAL.Time) => {
    if (dayNumber(time) >= first && dayNumber(time) <= last && !found.some((other) => sameMoment(other, time))) found.push(time.clone());
  };
  for (const property of component.getAllProperties("rrule")) {
    const rule = property.getFirstValue() as ICAL.Recur;
    if (rule.until && dayNumber(rule.until) + 1 < first) continue;
    const repeats = rule.iterator(startNear(startDate, rule, first));
    for (let step = 0; step < MAX_STEPS; step++) {
      const next = repeats.next() as ICAL.Time | null;
      if (!next || dayNumber(next) > last) break;
      take(next);
    }
  }
  // The first one counts, also when it does not fit its own rule.
  take(startDate);
  for (const extra of timesOf(component, "rdate")) take(extra);
  const left = timesOf(component, "exdate");
  return found.filter((time) => !left.some((other) => sameMoment(other, time)));
}

interface Asked {
  name: string;
  isYou: boolean;
  declined: boolean;
}

/** Everyone who was sent the invitation. `owner` is what the calendar calls itself, which for your own is your address. */
function askedAlong(component: ICAL.Component, owner: string | null): Asked[] {
  return component.getAllProperties("attendee").map((attendee) => ({
    name: clean(String(attendee.getParameter("cn") ?? "")),
    isYou: owner !== null && String(attendee.getFirstValue()).replace(/^mailto:/i, "").toLowerCase() === owner.toLowerCase(),
    declined: String(attendee.getParameter("partstat")).toUpperCase() === "DECLINED",
  }));
}

/** An event nobody can make sense of is left out, and the rest of the day with it is not. */
function leaveOutBroken(read: () => void): void {
  try {
    read();
  } catch {
    // Written wrong by whatever program made it. There is nothing to be done about it here.
  }
}

function clockIn(timezone: string): (time: ICAL.Time) => string {
  const format = new Intl.DateTimeFormat("sv-SE", {
    timeZone: timezone,
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  return (time) => (isFloating(time) ? time.toString().slice(0, 19) : format.format(time.toUnixTime() * 1000).replace(" ", "T"));
}

const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10);

/** The events on one day of a calendar, by the clock of a timezone: all-day ones first, then in the order they start. */
export function eventsOn(text: string, date: string, timezone: string): CalendarEvent[] {
  const clock = clockIn(timezone);
  const day = Date.parse(`${date}T00:00:00Z`) / DAY_MS;
  const [midnight, nextMidnight] = [`${date}T00:00:00`, `${nextDay(date)}T00:00:00`];
  const found: CalendarEvent[] = [];

  for (const calendar of calendarsIn(text)) {
    const owner = textOf(calendar, "x-wr-calname");

    /** Adds it when it touches the day. `at` tells one event of a series from the others. */
    const add = (component: ICAL.Component, start: ICAL.Time, end: ICAL.Time, at: ICAL.Time | null) => {
      const asked = askedAlong(component, owner);
      // Called off, or you said you would not be there.
      if (textOf(component, "status")?.toUpperCase() === "CANCELLED" || asked.some((who) => who.isYou && who.declined)) return;
      const others = asked.filter((who) => !who.isYou && !who.declined);
      let when: Pick<CalendarEvent, "from" | "to" | "startsAt">;
      if (start.isDate) {
        // The end is the first day it is no longer on. Without one it is on for a day.
        if (dayNumber(start) > day || Math.max(dayNumber(end), dayNumber(start) + 1) <= day) return;
        when = { from: null, to: null, startsAt: null };
      } else {
        const [from, to] = [clock(start), clock(end)];
        if (from >= nextMidnight || (to <= midnight && from < midnight)) return;
        when = { from, to, startsAt: isFloating(start) ? null : new Date(start.toUnixTime() * 1000).toISOString() };
      }
      const uid = textOf(component, "uid") ?? `${textOf(component, "summary")} ${start.toString()}`;
      const which = at ? (at.isDate ? at.toString() : String(at.toUnixTime())) : "";
      const location = textOf(component, "location");
      found.push({
        id: createHash("sha256").update(`${uid}\n${which}`).digest("hex").slice(0, 32),
        title: (textOf(component, "summary") ?? "Busy").slice(0, 300),
        // A link to a video call is no place, and can hold a passcode.
        location: location && !/^https?:\/\//i.test(location) ? location.slice(0, 300) : null,
        ...when,
        others: others.length > MAX_OTHERS ? [] : others.map((who) => who.name).filter((name) => name !== "" && !name.includes("@")),
      });
    };

    const events = calendar.getAllSubcomponents("vevent");
    /** By series: the events of it that were moved, changed or called off on their own. */
    const changed = new Map<string, ICAL.Time[]>();
    for (const component of events) {
      leaveOutBroken(() => {
        const instead = component.getFirstPropertyValue("recurrence-id");
        const uid = textOf(component, "uid");
        if (instead instanceof ICAL.Time && uid) changed.set(uid, [...(changed.get(uid) ?? []), instead]);
      });
    }

    const addOn = (component: ICAL.Component) => {
      // As written in the file, before anything is worked out: most of the thousands are nowhere near the day.
      const written = (name: string) => (component.jCal[1] as [string, unknown, string, unknown][]).find((property) => property[0] === name)?.[3];
      const series = component.hasProperty("rrule") || component.hasProperty("rdate");
      const starts = String(written("dtstart") ?? "").slice(0, 10);
      if (!starts || Date.parse(starts) / DAY_MS > day + 1) return;
      const ends = String(written("dtend") ?? "").slice(0, 10);
      if (!series && ends && Date.parse(ends) / DAY_MS < day - 1) return;

      // Left to itself it would go through all the others for changes to this one, and trip over any that is broken.
      const event = new ICAL.Event(component, { exceptions: [] });
      const instead = component.getFirstPropertyValue("recurrence-id");
      if (!series || instead) {
        add(component, event.startDate, event.endDate, instead instanceof ICAL.Time ? instead : null);
        return;
      }
      const lasts = Math.ceil(event.duration.toSeconds() / 86_400);
      const moved = changed.get(event.uid) ?? [];
      for (const start of repeatsBetween(event, day - lasts - 1, day + 1)) {
        if (moved.some((other) => sameMoment(other, start))) continue;
        const end = start.clone();
        end.addDuration(event.duration);
        add(component, start, end, start);
      }
    };
    for (const component of events) leaveOutBroken(() => addOn(component));
  }
  return found
    .sort((a, b) => (a.from ?? "").localeCompare(b.from ?? "") || a.title.localeCompare(b.title))
    .slice(0, MAX_EVENTS);
}
