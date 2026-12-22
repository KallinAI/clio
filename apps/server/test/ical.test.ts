import { describe, expect, it } from "vitest";
import { calendarName, eventsOn, NotACalendar } from "../src/connect/ical.ts";

const CHICAGO = `BEGIN:VTIMEZONE
TZID:America/Chicago
X-LIC-LOCATION:America/Chicago
BEGIN:DAYLIGHT
TZOFFSETFROM:-0600
TZOFFSETTO:-0500
TZNAME:CDT
DTSTART:19700308T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:-0500
TZOFFSETTO:-0600
TZNAME:CST
DTSTART:19701101T020000
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE`;

/** A feed the way Google writes one. Each event is its lines, the rest is filled in. */
function feed(...events: string[]): string {
  const written = events.map((event, index) => `BEGIN:VEVENT\n${/^UID/m.test(event) ? "" : `UID:event-${index}@google.com\n`}DTSTAMP:20261222T120000Z\n${event}\nEND:VEVENT`);
  return `BEGIN:VCALENDAR
PRODID:-//Google Inc//Google Calendar 70.9054//EN
VERSION:2.0
CALSCALE:GREGORIAN
METHOD:PUBLISH
X-WR-CALNAME:pat@example.test
X-WR-TIMEZONE:America/Chicago
${CHICAGO}
${written.join("\n")}
END:VCALENDAR`.replace(/\n/g, "\r\n");
}

const on = (date: string, text: string, timezone = "America/Chicago") => eventsOn(text, date, timezone);
const titles = (date: string, text: string, timezone?: string) => on(date, text, timezone).map((event) => event.title);
/** "18:00 Dinner", or just the title for something that lasts all day. */
const brief = (date: string, text: string, timezone?: string) =>
  on(date, text, timezone).map((event) => (event.from ? `${event.from.slice(event.from.startsWith(date) ? 11 : 0, 16)} ${event.title}` : event.title));

describe("the events on a day", () => {
  it("come with their time by the clock of the place, title and location", () => {
    const text = feed("DTSTART:20261222T000000Z\nDTEND:20261222T020000Z\nSUMMARY:Dinner with Grandma\\, finally\nLOCATION:Joe's Diner\\, 12 Main St\\, Austin\\, TX\\n78701");
    expect(on("2026-12-21", text)).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f]{32}$/),
        title: "Dinner with Grandma, finally",
        location: "Joe's Diner, 12 Main St, Austin, TX 78701",
        from: "2026-12-21T18:00:00",
        to: "2026-12-21T20:00:00",
        startsAt: "2026-12-22T00:00:00.000Z",
        others: [],
      },
    ]);
    // The same moment is the next day further east.
    expect(titles("2026-12-22", text)).toEqual([]);
    expect(brief("2026-12-22", text, "Asia/Tokyo")).toEqual(["09:00 Dinner with Grandma, finally"]);
    expect(calendarName(text)).toBe("pat@example.test");
  });

  it("start with what lasts all day, then go by the clock", () => {
    const text = feed(
      "DTSTART:20261221T230000Z\nDTEND:20261222T000000Z\nSUMMARY:Later",
      "DTSTART;VALUE=DATE:20261220\nDTEND;VALUE=DATE:20261223\nSUMMARY:Trip",
      "DTSTART:20261221T150000Z\nDTEND:20261221T160000Z\nSUMMARY:Early",
      "DTSTART;VALUE=DATE:20261221\nSUMMARY:Birthday",
    );
    expect(brief("2026-12-21", text)).toEqual(["Birthday", "Trip", "09:00 Early", "17:00 Later"]);
    expect(titles("2026-12-20", text)).toEqual(["Trip"]);
    // An all-day event ends on the first day it is no longer on.
    expect(titles("2026-12-22", text)).toEqual(["Trip"]);
    expect(titles("2026-12-23", text)).toEqual([]);
  });

  it("are on every day they reach into, but not on one they end with", () => {
    const text = feed(
      "DTSTART;TZID=America/Chicago:20261220T230000\nDTEND;TZID=America/Chicago:20261221T013000\nSUMMARY:Party",
      "DTSTART;TZID=America/Chicago:20261220T200000\nDTEND;TZID=America/Chicago:20261221T000000\nSUMMARY:Until midnight",
      "DTSTART;TZID=America/Chicago:20261221T000000\nDURATION:PT45M\nSUMMARY:From midnight",
      "DTSTART;TZID=America/Chicago:20261221T120000\nSUMMARY:No end",
    );
    expect(brief("2026-12-21", text)).toEqual(["2026-12-20T23:00 Party", "00:00 From midnight", "12:00 No end"]);
    expect(titles("2026-12-20", text)).toEqual(["Until midnight", "Party"]);
  });

  it("leave out what was called off and what you declined", () => {
    const people = "ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=";
    const text = feed(
      "DTSTART:20261221T180000Z\nSUMMARY:Called off\nSTATUS:CANCELLED",
      `DTSTART:20261221T180000Z\nSUMMARY:Not going\n${people}DECLINED;CN=Pat;X-NUM-GUESTS=0:mailto:Pat@example.test`,
      `DTSTART:20261221T180000Z\nSUMMARY:Someone else is not going\n${people}DECLINED;CN=Sam:mailto:sam@example.test\n${people}ACCEPTED;CN=Pat:mailto:pat@example.test`,
    );
    expect(titles("2026-12-21", text)).toEqual(["Someone else is not going"]);
  });

  it("know who else was asked along, but not from a crowd", () => {
    const you = "ATTENDEE;PARTSTAT=ACCEPTED;CN=Pat Tester:mailto:PAT@example.test";
    const dana = 'ATTENDEE;PARTSTAT=NEEDS-ACTION;CN="Dana Whitfield":mailto:dana@example.test';
    const sam = "ATTENDEE;PARTSTAT=DECLINED;CN=Sam Okafor:mailto:sam@example.test";
    const unnamed = "ATTENDEE;PARTSTAT=ACCEPTED;CN=lee@example.test:mailto:lee@example.test\nATTENDEE:mailto:kim@example.test";
    const at = "DTSTART:20261221T180000Z\nDTEND:20261221T190000Z";
    const crowd = Array.from({ length: 13 }, (_, i) => `ATTENDEE;CN=Person ${i}:mailto:p${i}@example.test`).join("\n");
    const text = feed(`${at}\nSUMMARY:Lunch\n${you}\n${dana}\n${sam}\n${unnamed}`, `${at}\nSUMMARY:Town hall\n${you}\n${dana}\n${crowd}`);
    expect(on("2026-12-21", text).map((event) => [event.title, event.others])).toEqual([["Lunch", ["Dana Whitfield"]], ["Town hall", []]]);
  });

  it("leave out one that is written wrong, and keep the others", () => {
    const good = "DTSTART:20261221T180000Z\nDTEND:20261221T190000Z\nSUMMARY:Lunch";
    const text = feed("DTSTART:tomorrow-ish\nSUMMARY:Broken", good, "DTSTART:20261220T180000Z\nRRULE:FREQ=SOMETIMES\nSUMMARY:Broken rule", "SUMMARY:No time at all", "DTSTART:20261221T200000Z\nRECURRENCE-ID:whenever\nSUMMARY:Broken change");
    expect(titles("2026-12-21", text)).toEqual(["Lunch"]);
    expect(on("2026-12-21", feed("DTSTART:20261221T180000Z\nSUMMARY:Odd\u0000 one"))[0]?.title).toBe("Odd one");
  });

  it("do not pass on links to video calls, and name what has no title", () => {
    const text = feed("DTSTART:20261221T180000Z\nLOCATION:https://calls.example.test/j/123?pwd=secret");
    expect(on("2026-12-21", text)).toMatchObject([{ title: "Busy", location: null }]);
  });

  it("understand a time without a timezone, and a feed with its own name for one", () => {
    expect(brief("2026-12-21", feed("DTSTART:20261221T183000\nDTEND:20261221T193000\nSUMMARY:Local time"), "Asia/Tokyo")).toEqual(["18:30 Local time"]);
    // Outlook does not use the names everyone else does, but says what it means by its own.
    const outlook = feed("DTSTART;TZID=Central Standard Time:20260706T090000\nDTEND;TZID=Central Standard Time:20260706T093000\nSUMMARY:Standup")
      .replaceAll("TZID:America/Chicago", "TZID:Central Standard Time")
      .replace("X-LIC-LOCATION:America/Chicago\r\n", "");
    expect(brief("2026-07-06", outlook)).toEqual(["09:00 Standup"]);
    expect(brief("2026-07-06", outlook, "Europe/London")).toEqual(["15:00 Standup"]);
  });
});

describe("events that repeat", () => {
  const weekly = "UID:choir@google.com\nDTSTART;TZID=America/Chicago:20180102T190000\nDTEND;TZID=America/Chicago:20180102T203000\nRRULE:FREQ=WEEKLY;BYDAY=TU,TH\nSUMMARY:Choir";

  it("are found years later, at the same hour in summer and winter", () => {
    expect(brief("2026-12-22", feed(weekly))).toEqual(["19:00 Choir"]);
    expect(brief("2026-07-09", feed(weekly))).toEqual(["19:00 Choir"]);
    expect(titles("2026-12-21", feed(weekly))).toEqual([]);
    expect(titles("2017-12-28", feed(weekly))).toEqual([]);
  });

  it("keep their rhythm when it is every other week or every third day", () => {
    const text = feed(
      "DTSTART;TZID=America/Chicago:20240101T080000\nRRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;WKST=SU\nSUMMARY:Bins",
      "DTSTART;TZID=America/Chicago:20240101T070000\nRRULE:FREQ=DAILY;INTERVAL=3\nSUMMARY:Water the plants",
    );
    // Counted by hand from January 1, 2024: 154 weeks later is December 14, 2026, an "on" week.
    const days = Array.from({ length: 21 }, (_, index) => `2026-12-${String(index + 7).padStart(2, "0")}`);
    expect(days.filter((date) => titles(date, text).includes("Bins"))).toEqual(["2026-12-14", "2026-12-18"]);
    const watered = days.filter((date) => titles(date, text).includes("Water the plants")).map((date) => (Date.parse(date) - Date.parse("2024-01-01")) / 86_400_000);
    expect(watered).toHaveLength(7);
    expect(watered.every((since) => since % 3 === 0)).toBe(true);
  });

  it("stop when they were set to: at a date, or after a number of times", () => {
    const text = feed(
      "DTSTART;TZID=America/Chicago:20261201T080000\nRRULE:FREQ=DAILY;UNTIL=20261205T140000Z\nSUMMARY:Until the fifth",
      "DTSTART;TZID=America/Chicago:20261201T090000\nRRULE:FREQ=DAILY;COUNT=3\nSUMMARY:Three times",
    );
    expect(titles("2026-12-03", text)).toEqual(["Until the fifth", "Three times"]);
    expect(titles("2026-12-04", text)).toEqual(["Until the fifth"]);
    expect(titles("2026-12-05", text)).toEqual(["Until the fifth"]);
    expect(titles("2026-12-06", text)).toEqual([]);
  });

  it("follow monthly and yearly rules", () => {
    const text = feed(
      "DTSTART;TZID=America/Chicago:20200114T180000\nRRULE:FREQ=MONTHLY;BYDAY=2TU\nSUMMARY:Book club",
      "DTSTART;VALUE=DATE:19500314\nRRULE:FREQ=YEARLY\nSUMMARY:Grandma's birthday",
    );
    expect(titles("2026-12-08", text)).toEqual(["Book club"]);
    expect(titles("2026-12-15", text)).toEqual([]);
    expect(titles("2026-03-14", text)).toEqual(["Grandma's birthday"]);
  });

  it("skip the days taken out, and move the ones that were moved", () => {
    const text = feed(
      `${weekly}\nEXDATE;TZID=America/Chicago:20261217T190000`,
      "UID:choir@google.com\nRECURRENCE-ID;TZID=America/Chicago:20261222T190000\nDTSTART;TZID=America/Chicago:20261223T173000\nDTEND;TZID=America/Chicago:20261223T190000\nSUMMARY:Choir (carols)",
      "UID:choir@google.com\nRECURRENCE-ID;TZID=America/Chicago:20261224T190000\nDTSTART;TZID=America/Chicago:20261224T190000\nSUMMARY:Choir\nSTATUS:CANCELLED",
    );
    expect(titles("2026-12-15", text)).toEqual(["Choir"]);
    expect(titles("2026-12-17", text)).toEqual([]);
    expect(titles("2026-12-22", text)).toEqual([]);
    expect(brief("2026-12-23", text)).toEqual(["17:30 Choir (carols)"]);
    expect(titles("2026-12-24", text)).toEqual([]);
    expect(titles("2026-12-29", text)).toEqual(["Choir"]);
  });

  it("each have an id of their own that stays, also when one is moved", () => {
    const id = (date: string, text: string) => on(date, text)[0]?.id;
    expect(id("2026-12-22", feed(weekly))).not.toBe(id("2026-12-24", feed(weekly)));
    expect(id("2026-12-22", feed(weekly))).toBe(id("2026-12-22", feed("DTSTART:20200101T000000Z\nSUMMARY:Other", weekly)));
    const moved = feed(weekly, "UID:choir@google.com\nRECURRENCE-ID;TZID=America/Chicago:20261222T190000\nDTSTART;TZID=America/Chicago:20261223T173000\nSUMMARY:Choir");
    expect(id("2026-12-23", moved)).toBe(id("2026-12-22", feed(weekly)));
  });

  it("reach into the next day when they are long, and do not run away when they are endless", () => {
    const text = feed("DTSTART;TZID=America/Chicago:20200101T220000\nDTEND;TZID=America/Chicago:20200102T060000\nRRULE:FREQ=DAILY\nSUMMARY:Night shift");
    expect(brief("2026-12-22", text)).toEqual(["2026-12-21T22:00 Night shift", "22:00 Night shift"]);
    const started = performance.now();
    expect(titles("2026-12-22", feed("DTSTART:20200101T000000Z\nDTEND:20200101T000001Z\nRRULE:FREQ=SECONDLY\nSUMMARY:Every second"))).toEqual([]);
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe("something that is not a calendar", () => {
  it("is refused, whatever it is", () => {
    for (const text of ["", "<!doctype html><html><body>Sign in</body></html>", "BEGIN:VCARD\r\nFN:Pat\r\nEND:VCARD", "not a calendar: at all", "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nnonsense"]) {
      expect(() => eventsOn(text, "2026-12-21", "America/Chicago"), text.slice(0, 30)).toThrow(NotACalendar);
    }
    expect(eventsOn("\uFEFF\r\nBEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n", "2026-12-21", "America/Chicago")).toEqual([]);
  });
});
