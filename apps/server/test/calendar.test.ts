import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { ConnectionsDTO, DayEventsDTO, EntryDTO, EntrySave, ThingDTO } from "@clio/schema";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createCalendars } from "../src/connect/calendars.ts";
import { FeedProblem } from "../src/connect/feed.ts";
import { type Named, namedIn } from "../src/connect/named.ts";
import { createUser } from "../src/users.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

const OWNER = "owner@example.com";
const OTHER = "other@example.com";
const HERE = "America/Chicago";

const event = (uid: string, lines: string) => `BEGIN:VEVENT\r\nUID:${uid}\r\nDTSTAMP:20261201T000000Z\r\n${lines.replace(/\n/g, "\r\n")}\r\nEND:VEVENT`;
const calendar = (name: string, ...events: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//EN", `X-WR-CALNAME:${name}`, ...events, "END:VCALENDAR", ""].join("\r\n");
const DINNER = event("dinner", "DTSTART:20261221T000000Z\nDTEND:20261221T020000Z\nSUMMARY:Dinner with Sam and Dana\nLOCATION:Joe's Diner\\, 12 Main St\\, Austin\\, TX");

/** What the stand-in calendar service answers, by path: a calendar, or a status. */
let pages: Record<string, string | number>;
let asked: string[] = [];
let host: string;
let ctx: TestContext;
let cookie: string;
let otherCookie: string;

const service = createServer((req, res) => {
  const page = pages[req.url ?? ""] ?? 404;
  asked.push(req.url ?? "");
  if (typeof page === "number") res.writeHead(page).end();
  else res.writeHead(200, { "content-type": "text/calendar" }).end(page);
});

beforeAll(async () => {
  await new Promise<void>((resolve) => service.listen(0, "127.0.0.1", resolve));
  host = `127.0.0.1:${(service.address() as AddressInfo).port}`;
  ctx = await createTestContext({ CALENDAR_LOCAL_HOSTS: host });
  await createUser(ctx.db, { email: OWNER, name: "Owner" });
  await createUser(ctx.db, { email: OTHER, name: "Other" });
  cookie = await ctx.login(OWNER);
  otherCookie = await ctx.login(OTHER);
});
afterAll(async () => {
  await ctx.cleanup();
  await new Promise<void>((resolve) => void service.close(() => resolve()));
});
beforeEach(async () => {
  pages = { "/pat-0123456789/basic.ics": calendar("pat@example.test", DINNER) };
  for (const as of [cookie, otherCookie]) for (const { id } of (await connections(as)).calendars) await send("DELETE", `/api/connections/calendars/${id}`, undefined, as);
  asked = [];
});

const send = (method: string, path: string, body?: unknown, as: string = cookie) =>
  ctx.app.request(path, { method, headers: { "content-type": "application/json", origin: BASE_URL, cookie: as }, body: body === undefined ? undefined : JSON.stringify(body) });
async function read<T>(path: string, as = cookie): Promise<T> {
  const res = await ctx.get(path, { cookie: as });
  expect(res.status, path).toBe(200);
  return (await res.json()) as T;
}
const connections = (as = cookie) => read<ConnectionsDTO>("/api/connections", as);
const add = (path = "/pat-0123456789/basic.ics", as = cookie, timezone = HERE) => send("POST", "/api/connections/calendars", { address: `http://${host}${path}`, timezone }, as);
const eventsOn = (date: string, as = cookie) => read<DayEventsDTO>(`/api/days/${date}/events`, as);
const save = (id: string, entry: EntrySave) => send("PUT", `/api/entries/${id}`, entry);

describe("connecting a calendar", () => {
  it("reads it once, says its name and never shows the address again", async () => {
    expect((await connections()).calendars).toEqual([]);
    expect(await eventsOn("2026-12-20")).toEqual({ state: "off", problem: null, events: [] });
    const res = await add();
    expect(res.status).toBe(200);
    const text = await res.text();
    expect((JSON.parse(text) as ConnectionsDTO).calendars).toEqual([{ id: expect.any(String), name: "pat@example.test" }]);
    expect(text).not.toContain("0123456789");
    const { rows } = await ctx.pool.query("select secret, data from connector_accounts where connector = 'calendar'");
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain("0123456789");
    // The same address again is the same calendar.
    expect(((await (await add()).json()) as ConnectionsDTO).calendars).toHaveLength(1);
  });

  it("is refused with what to do when it is not a calendar", async () => {
    pages["/embed"] = "<!doctype html><title>Calendar</title>";
    pages["/busy.ics"] = 503;
    for (const [path, status, says] of [["/embed", 400, "Secret address in iCal format"], ["/nothing.ics", 400, "Secret address in iCal format"], ["/busy.ics", 502, "did not answer"]] as const) {
      const res = await add(path);
      expect(res.status, path).toBe(status);
      expect(((await res.json()) as { error: string }).error, path).toContain(says);
    }
    const elsewhere = await send("POST", "/api/connections/calendars", { address: "https://192.168.1.10/calendar.ics", timezone: HERE });
    expect(elsewhere.status).toBe(400);
    expect((await add("/pat-0123456789/basic.ics", cookie, "Middle/Earth")).status).toBe(400);
    expect((await send("POST", "/api/connections/calendars", { address: "" })).status).toBe(400);
    expect((await connections()).calendars).toEqual([]);
  });

  it("belongs to whoever connected it", async () => {
    const { calendars } = (await (await add()).json()) as ConnectionsDTO;
    expect((await connections(otherCookie)).calendars).toEqual([]);
    expect((await eventsOn("2026-12-20", otherCookie)).state).toBe("off");
    expect((await send("DELETE", `/api/connections/calendars/${calendars[0]?.id}`, undefined, otherCookie)).status).toBe(200);
    expect((await connections()).calendars).toHaveLength(1);
    expect((await ctx.get("/api/days/2026-12-20/events")).status).toBe(401);
  });
});

describe("a day's events", () => {
  it("come with the places and people they name, and the entries made from them", async () => {
    const [joes, sam, dana] = [randomUUID(), randomUUID(), randomUUID()];
    await save(randomUUID(), {
      date: "2026-11-01",
      title: "Lunch",
      newThings: [{ id: joes, kind: "place", name: "Joe's Diner" }, { id: sam, kind: "person", name: "Sam Okafor" }, { id: dana, kind: "person", name: "Dana Whitfield" }],
      links: [{ thingId: joes, role: "at" }, ...[sam, dana].map((thingId) => ({ thingId, role: "with" as const, detail: { medium: "in_person" as const } }))],
    });
    await add();
    const day = await eventsOn("2026-12-20");
    expect(day).toEqual({
      state: "ready",
      problem: null,
      events: [
        {
          id: expect.stringMatching(/^[0-9a-f]{32}$/),
          title: "Dinner with Sam and Dana",
          location: "Joe's Diner, 12 Main St, Austin, TX",
          from: "2026-12-20T18:00:00",
          to: "2026-12-20T20:00:00",
          startsAt: "2026-12-21T00:00:00.000Z",
          calendar: null,
          places: [{ id: joes, kind: "place", name: "Joe's Diner" }],
          people: [{ id: sam, kind: "person", name: "Sam Okafor" }, { id: dana, kind: "person", name: "Dana Whitfield" }],
          usedIn: [],
        },
      ],
    });
    const [found] = day.events;
    if (!found) throw new Error("no event");

    const id = randomUUID();
    const from = { id: found.id, title: found.title, startsAt: found.startsAt };
    const saved = (await (await save(id, { date: "2026-12-20", title: "Dinner at Joe's", events: [from, from] })).json()) as EntryDTO;
    expect(saved.sources.events).toEqual([from]);
    expect((await eventsOn("2026-12-20")).events[0]?.usedIn).toEqual([{ id, title: "Dinner at Joe's", date: "2026-12-20" }]);

    // An older app does not send them at all. Sending none takes them off.
    const photo = { id: randomUUID(), kind: "photo" as const, takenAt: "2026-12-21T00:10:00Z", latitude: null, longitude: null };
    await save(id, { date: "2026-12-20", title: "Dinner", photos: [photo] });
    const kept = (await (await save(id, { date: "2026-12-20", title: "Dinner, edited" })).json()) as EntryDTO;
    expect([kept.sources.events, kept.sources.photos.map((one) => one.id)]).toEqual([[from], [photo.id]]);
    const none = (await (await save(id, { date: "2026-12-20", title: "Dinner", events: [], photos: [] })).json()) as EntryDTO;
    expect([none.sources.events, none.sources.photos]).toEqual([[], []]);
    expect((await save(id, { date: "2026-12-20", title: "Dinner", events: [{ ...from, id: "not one" }] })).status).toBe(400);
  });

  it("go by the clock where you were that day, as your quick notes have it", async () => {
    await add();
    expect((await eventsOn("2026-12-21")).events).toEqual([]);
    await send("PUT", `/api/notes/${randomUUID()}`, { text: "Landed", capturedAt: "2026-12-21T03:00:00Z", timezone: "Asia/Tokyo" });
    expect((await eventsOn("2026-12-21")).events.map((one) => one.from)).toEqual(["2026-12-21T09:00:00"]);
  });

  it("are read together from several calendars, and one that fails does not take the others with it", async () => {
    pages["/work.ics"] = calendar("Work", DINNER, event("standup", "DTSTART;VALUE=DATE:20261220\nSUMMARY:On call"));
    await add();
    await add("/work.ics");
    const both = await eventsOn("2026-12-20");
    expect(both.events.map((one) => [one.title, one.calendar])).toEqual([["On call", "Work"], ["Dinner with Sam and Dana", "pat@example.test"]]);
    // Fetched when they were connected, and not again for every look at a day.
    expect(asked).toEqual(["/pat-0123456789/basic.ics", "/work.ics"]);
    expect((await connections()).calendars.map((one) => one.name)).toEqual(["pat@example.test", "Work"]);
  });
});

describe("the calendars read lately", () => {
  const ADDRESS = "https://calendar.example.test/secret.ics";

  it("are read again after a while, once for everyone who asks at the same time", async () => {
    let clock = 0;
    const fetched = vi.fn(() => Promise.resolve(calendar("Mine", DINNER)));
    const calendars = createCalendars(fetched, () => clock);
    const look = () => calendars.eventsOn(ADDRESS, "2026-12-20", HERE);
    await Promise.all([look(), look(), calendars.check(ADDRESS)]);
    expect(fetched).toHaveBeenCalledTimes(1);
    clock += 9 * 60_000;
    await look();
    expect(fetched).toHaveBeenCalledTimes(1);
    clock += 2 * 60_000;
    expect(await look()).toHaveLength(1);
    expect(fetched).toHaveBeenCalledTimes(2);
    calendars.forget(ADDRESS);
    await look();
    expect(fetched).toHaveBeenCalledTimes(3);
  });

  it("stand in for a day when the calendar does not answer, but not when it is gone", async () => {
    let clock = 0;
    let trouble: FeedProblem | null = null;
    const calendars = createCalendars(() => (trouble ? Promise.reject(trouble) : Promise.resolve(calendar("Mine", DINNER))), () => clock);
    const look = () => calendars.eventsOn(ADDRESS, "2026-12-20", HERE);
    await look();
    clock += 3_600_000;
    trouble = new FeedProblem("away", "Away.");
    expect(await look()).toHaveLength(1);
    trouble = new FeedProblem("gone", "Gone.");
    await expect(look()).rejects.toThrow("Gone.");
    trouble = new FeedProblem("away", "Away.");
    clock += 24 * 3_600_000;
    await expect(look()).rejects.toThrow("Away.");
  });
});

describe("who and where an event names", () => {
  const thing = (kind: ThingDTO["kind"], name: string, aliases: string[] = [], data: Record<string, unknown> = {}): Named => ({ id: name, kind, name, aliases, placeId: null, data });
  const mine = [
    thing("person", "Grandma Jo", ["Grandma"]), thing("person", "Dana Whitfield"), thing("person", "Sam Okafor"), thing("person", "Sam Rivera", ["Sammy"]), thing("person", "Will Park"),
    thing("place", "Joe's Diner"), thing("place", "The Blue Door"), thing("place", "Home", [], { routine: true }), thing("place", "Austin", [], { category: "city" }),
  ];
  const find = (title: string, location: string | null = null, others: string[] = []) => {
    const { places, people } = namedIn({ title, location, others }, mine);
    return [places.map((one) => one.name).join(), people.map((one) => one.name).join()];
  };

  it("are found in the ways people write them", () => {
    expect(find("Dinner with Dana & Grandma at Joe's")).toEqual(["Joe's Diner", "Dana Whitfield,Grandma Jo"]);
    expect(find("Lunch w/ Dana @ The Blue Door")).toEqual(["The Blue Door", "Dana Whitfield"]);
    expect(find("Grandma's birthday")).toEqual(["", "Grandma Jo"]);
    expect(find("Joe's Diner, party of four")).toEqual(["Joe's Diner", ""]);
    expect(find("Dinner", "Joe's Diner, 12 Main St, Austin, TX")).toEqual(["Joe's Diner", ""]);
    expect(find("Dinner at Joe's", "The Blue Door")).toEqual(["The Blue Door", ""]);
    expect(find("Dinner at home")).toEqual(["Home", ""]);
    expect(find("Weekend away", "Austin, TX, USA")).toEqual(["Austin", ""]);
    expect(find("Catch up", null, ["Dana Whitfield", "Somebody Else"])).toEqual(["", "Dana Whitfield"]);
  });

  it("are left alone when it could be someone else, or is only an ordinary word", () => {
    expect(find("Lunch with Sam")).toEqual(["", ""]);
    expect(find("Lunch with Sam Okafor")).toEqual(["", "Sam Okafor"]);
    expect(find("Sammy's recital")).toEqual(["", "Sam Rivera"]);
    expect(find("Will call the plumber")).toEqual(["", ""]);
    expect(find("Work from home")).toEqual(["", ""]);
    expect(find("Story time", "Austin Public Library, Austin, TX")).toEqual(["", ""]);
    expect(find("Flight to Austin")).toEqual(["", ""]);
    expect(find("Samantha at 7", null, ["Sam"])).toEqual(["", ""]);
  });
});
