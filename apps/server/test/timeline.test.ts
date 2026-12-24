import { randomUUID } from "node:crypto";
import { type EntryDTO, type EntrySave, type FoundInTimeline, type ImportReport, type ImportUndoneDTO, readTimeline, type ThingDTO, type Timeline, type TimelineChoices } from "@forget-me-not/schema";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type Known, momentsIn, tally } from "../src/connect/history.ts";
import { openTowns } from "../src/connect/towns.ts";
import { lookAround } from "../src/import/visits.ts";
import { createUser } from "../src/users.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";
import { day, madeUpTimeline, madeUpVisits, PLACES, visit } from "./made-up-timeline.ts";

const NOTHING: Known = { person: () => false, town: () => false, place: () => false };

function read(...texts: string[]): Timeline {
  const its = readTimeline(texts);
  if ("problem" in its) throw new Error(its.problem);
  return its.timeline;
}
const nameOf = (id: string) => Object.entries(PLACES).find(([, place]) => place.id === id)?.[0] ?? id;

async function around(timeline: Timeline) {
  const its = lookAround(timeline, await openTowns(), (at) => nameOf(timeline.spots[at]?.id ?? ""));
  const seen = tally(its.spots, NOTHING);
  const days = (map: Map<string, { days: number; first: string; last: string }>) => Object.fromEntries([...map].map(([key, { days, first, last }]) => [key.split(",")[0], [days, first, last]]));
  const usually = (name: string) => its.usually.get(timeline.spots.findIndex(({ id }) => nameOf(id) === name));
  return { ...its, seenTowns: days(seen.towns), seenPlaces: days(seen.places), usuallyAt: usually };
}

describe("years of visits", () => {
  it("know where you lived, by where you slept", async () => {
    const { homes } = await around(read(madeUpTimeline()));
    expect(homes).toEqual([
      { name: "Chicago, Illinois", from: 2018, to: 2019 },
      // The last night ends in January.
      { name: "Denver, Colorado", from: 2019, to: 2020 },
    ]);
  });

  it("take where you sleep for home, not where you spend your days", async () => {
    // Work in Chicago and nights in Milwaukee, and the weekends in Chicago as well.
    const weeks = Array.from({ length: 12 }, (_, week) => day("2018-01-01", week * 7)).flatMap((monday) => [
      ...[0, 1, 2, 3, 4].flatMap((n) => [
        visit("office", `${day(monday, n)}T09:00`, `${day(monday, n)}T17:00`),
        visit("milwaukee", `${day(monday, n)}T19:00`, `${day(monday, n + 1)}T07:00`),
      ]),
      visit("diner", `${day(monday, 5)}T10:00`, `${day(monday, 7)}T07:00`),
    ]);
    const { homes, seenTowns } = await around(read(JSON.stringify(weeks)));
    expect(homes).toEqual([{ name: "Milwaukee, Wisconsin", from: 2018, to: 2018 }]);
    expect(seenTowns).toEqual({ Chicago: [84, "2018-01-01", "2018-03-25"] });
  });

  it("know the towns you were in away from home, day by day", async () => {
    const { seenTowns } = await around(read(madeUpTimeline()));
    expect(seenTowns).toEqual({
      // Sintra is next to it, and the evenings were in Lisbon.
      Lisbon: [7, "2018-09-08", "2018-09-14"],
      // Naperville is no trip from Chicago, and it is one from Denver. The morning they left is not a day there.
      Naperville: [4, "2019-11-27", "2019-11-30"],
      Chicago: [1, "2019-11-29", "2019-11-29"],
      // One night on the way counts once, and lunch in Des Moines does not.
      Kearney: [1, "2019-06-01", "2019-06-01"],
      // A walk in the hills with forty minutes at the lodge, out and back in a day.
      Utica: [1, "2018-10-13", "2018-10-13"],
    });
  });

  it("know the places you went to, and leave out home and work", async () => {
    const { seenPlaces, usuallyAt } = await around(read(madeUpTimeline()));
    expect(Object.keys(seenPlaces).sort()).toEqual(["diner", "gas", "gym", "hotel", "lodge", "moms", "motel", "palace"]);
    // 35 Sundays and Thanksgiving. A stay over several days counts for each, but not for a morning.
    expect(seenPlaces.moms).toEqual([39, "2018-01-14", "2019-11-30"]);
    expect(seenPlaces.hotel).toEqual([6, "2018-09-08", "2018-09-13"]);
    expect(usuallyAt("moms")).toEqual({ weekday: 0, from: "12:00", minutes: 235 });
    expect(usuallyAt("gym")).toEqual({ weekday: 1, from: "18:00", minutes: 65 });
    expect(usuallyAt("diner")).toEqual({ weekday: 5, from: "19:00", minutes: 90 });
    expect(usuallyAt("hotel")).toEqual({ weekday: null, from: "19:30", minutes: 840 });
  });

  it("belong to the evening before when it was past midnight", async () => {
    const { spots } = await around(read(JSON.stringify([visit("bar", "2018-03-03T00:40", "2018-03-03T02:15"), visit("diner", "2018-03-03T04:30", "2018-03-03T05:00")])));
    expect(spots.map(({ date, place }) => [date, place])).toEqual([
      ["2018-03-02", "bar"],
      ["2018-03-03", "diner"],
    ]);
  });

  it("go by the clock of the place, also when the file only knows the one in London or the one at home", async () => {
    const one = await around(read(madeUpTimeline()));
    const [london, home] = ["Z", "-06:00"].map((zone) =>
      read(
        JSON.stringify(
          madeUpVisits().map(({ startTime, endTime, visit: its }) => {
            const written = (time: string) => new Date(Date.parse(time) - (zone === "Z" ? 0 : 6 * 3_600_000)).toISOString().replace("Z", zone);
            return { startTime: written(startTime), endTime: written(endTime), visit: its };
          }),
        ),
      ),
    ) as [Timeline, Timeline];
    expect([london.visits[0]?.[3], home.visits[0]?.[3]]).toEqual([null, -360]);
    for (const timeline of [london, home]) {
      const other = await around(timeline);
      expect([other.homes, other.seenTowns, other.seenPlaces]).toEqual([one.homes, one.seenTowns, one.seenPlaces]);
      expect(other.usuallyAt("hotel")).toEqual(one.usuallyAt("hotel"));
    }
  });

  it("trust the file next to the line between two timezones, where the nearest town may be on the other side", async () => {
    // Hammond in Indiana is on the clock of Chicago. Half an hour further it is an hour later.
    const its = read(JSON.stringify([{ ...visit("diner", "2018-03-03T19:00", "2018-03-03T21:00"), startTimeTimezoneUtcOffsetMinutes: -300, startTime: "2018-03-03T19:00:00.000-05:00" }]));
    expect((await around(its)).usuallyAt("diner")).toMatchObject({ from: "19:00" });
  });

  it("become one entry for each place of a day, and one for the rest of the town", async () => {
    const timeline = read(madeUpTimeline());
    const { spots } = await around(timeline);
    const towns = ["Lisbon, Lisbon, Portugal", "Chicago, Illinois, United States"];
    const chosen = momentsIn(spots, { people: [], towns, places: ["palace", "diner"] }, NOTHING);
    const inWords = chosen.filter(({ date }) => date === "2018-09-11" || date === "2018-09-12" || date === "2019-11-29" || date === "2018-02-02").map(({ date, town, place }) => `${date} ${place ?? town?.split(",")[0]}`);
    expect(inWords.sort()).toEqual(["2018-02-02 diner", "2018-09-11 Lisbon", "2018-09-11 palace", "2018-09-12 Lisbon", "2019-11-29 diner"]);
  });

  it("are read in a moment, ten years of them", async () => {
    const two = read(madeUpTimeline());
    const many: Timeline = { spots: two.spots, visits: Array.from({ length: 12 }, (_, n) => two.visits.map(([spot, from, to]) => [spot, from + n * 7 * 86_400 * 104, to + n * 7 * 86_400 * 104, null] as Timeline["visits"][number])).flat() };
    const begin = performance.now();
    await around(many);
    expect(many.visits.length).toBeGreaterThan(12_000);
    expect(performance.now() - begin).toBeLessThan(3000);
  });
});

describe("a Timeline", () => {
  const OWNER = "owner@example.com";
  const OTHER = "other@example.com";
  const YEARS = read(madeUpTimeline());
  const [LISBON, NAPERVILLE] = ["Lisbon, Lisbon, Portugal", "Naperville, Illinois, United States"];
  const { diner, moms, gym } = PLACES;
  let ctx: TestContext;
  let cookie: string;
  let otherCookie: string;

  function send(method: string, path: string, body?: unknown, as = cookie) {
    return ctx.app.request(path, { method, headers: { "content-type": "application/json", origin: BASE_URL, cookie: as }, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  async function answer<T>(res: Response | Promise<Response>): Promise<T> {
    const its = await res;
    expect(its.status).toBe(200);
    return (await its.json()) as T;
  }
  const look = (timeline = YEARS, from: number | null = null, as = cookie) => answer<FoundInTimeline>(send("POST", "/api/imports/timeline", { timeline, from }, as));
  const NOTHING_PICKED: TimelineChoices = { from: 2018, towns: [], places: [], spots: [] };
  const asked = (choices: Partial<TimelineChoices>, decisions: Record<string, string>, timeline: Timeline) => ({ format: "google-timeline", filename: "Timeline.json", timeline, choices: { ...NOTHING_PICKED, ...choices }, decisions });
  const would = (choices: Partial<TimelineChoices>, decisions: Record<string, string> = {}, timeline = YEARS) => answer<ImportReport>(send("POST", "/api/imports/look", asked(choices, decisions, timeline)));
  const bring = (choices: Partial<TimelineChoices>, decisions: Record<string, string> = {}, timeline = YEARS) => answer<ImportReport>(send("PUT", `/api/imports/${randomUUID()}`, asked(choices, decisions, timeline)));
  const things = () => answer<ThingDTO[]>(ctx.get("/api/things", { cookie }));
  const entries = () => answer<EntryDTO[]>(ctx.get("/api/entries?limit=500", { cookie }));
  const inWords = (all: EntryDTO[]) => all.map(({ date, links }) => `${date}: ${links.map(({ role, thing }) => `${role} ${thing.name}`).join(", ")}`).sort();
  /** A place of your own, on an entry of long ago so that it is in the log. */
  async function place(name: string, data: Record<string, unknown>): Promise<string> {
    const id = randomUUID();
    const entry: Partial<EntrySave> = { date: "2010-01-01", title: "Something", links: [{ thingId: id, role: "at" }], newThings: [{ id, kind: "place", name, data, allowSameName: true }] };
    expect((await send("PUT", `/api/entries/${randomUUID()}`, entry)).status).toBe(201);
    return id;
  }
  const near = ({ spot: [latitude, longitude] }: { spot: readonly [number, number] }, metres: number) => ({ latitude: latitude + metres / 111_320, longitude });

  beforeEach(async () => {
    await ctx?.cleanup();
    ctx = await createTestContext();
    await createUser(ctx.db, { email: OWNER, name: "Owner" });
    await createUser(ctx.db, { email: OTHER, name: "Other" });
    cookie = await ctx.login(OWNER);
    otherCookie = await ctx.login(OTHER);
  });
  afterAll(async () => {
    await ctx.cleanup();
  });

  it("says where you were, and which of it your log has a place for", async () => {
    const golden = await place("Golden Nugget", near(diner, 25));
    // Down the street from Mom's house, and not that.
    await place("The bakery", near(moms, 90));
    const found = await look();
    expect(found).toMatchObject({ visits: YEARS.visits.length, years: [2018, 2019], from: 2018, homes: [{ name: "Chicago, Illinois" }, { name: "Denver, Colorado" }] });
    expect(found.towns.map(({ name, days }) => [name, days])).toEqual([
      ["Lisbon", 7],
      ["Naperville, Illinois", 4],
      ["Chicago, Illinois", 1],
      ["Kearney, Nebraska", 1],
      ["Utica, Illinois", 1],
    ]);
    expect(found.places).toEqual([{ place: { id: golden, kind: "place", name: "Golden Nugget" }, days: 18, first: "2018-01-05", last: "2019-11-29", often: false }]);
    expect(found.named).toEqual([]);
    // The lodge, the motel, the gas station and the palace were only once.
    expect(found.unnamed.map(({ id, days }) => [nameOf(id), days])).toEqual([["gym", 73], ["moms", 39], ["hotel", 6]]);
    expect(found.unnamed[1]).toEqual({
      id: moms.id,
      name: null,
      address: null,
      town: "Naperville, Illinois",
      latitude: moms.spot[0],
      longitude: moms.spot[1],
      placeId: moms.id,
      maybe: [],
      usually: { weekday: 0, from: "12:00", minutes: 235 },
      days: 39,
      first: "2018-01-14",
      last: "2019-11-30",
      often: false,
    });

    const later = await look(YEARS, 2019);
    expect(later).toMatchObject({ years: [2018, 2019], from: 2019, homes: [{ name: "Chicago, Illinois", from: 2019 }, { name: "Denver, Colorado", from: 2019 }] });
    expect(later.towns.map(({ name }) => name)).toEqual(["Naperville, Illinois", "Chicago, Illinois", "Kearney, Nebraska"]);
    expect(later.unnamed.map(({ id }) => nameOf(id))).toEqual(["gym", "moms"]);
    expect(later.visits).toBeLessThan(found.visits);
    expect(await entries()).toHaveLength(2);
  });

  it("comes in as entries, and is taken out again", async () => {
    const golden = await place("Golden Nugget", near(diner, 25));
    const before = await things();
    const choices = { from: 2019, towns: [LISBON, NAPERVILLE], places: [golden], spots: [{ id: moms.id, name: " Mom's house " }] };
    const first = await would(choices);
    // 2019 only: ten Sundays and four days at Mom's, six evenings at the diner. Every hour in Naperville was at Mom's, so there is nothing more to say of the town.
    expect(first).toMatchObject({ ok: true, source: "google-timeline", inserted: { things: 1, entries: 20 }, matched: { things: 0 }, candidates: [], conflicts: [], errors: [] });
    expect(first.entries).toMatchObject({ dated: { first: "2019-01-04", last: "2019-11-30" }, undated: 0 });
    expect(await entries()).toHaveLength(1);

    const report = await bring(choices);
    expect(report).toMatchObject({ ok: true, inserted: { things: 1, entries: 20 } });
    const all = (await entries()).filter(({ date }) => date !== "2010-01-01");
    expect(inWords(all).slice(-5)).toEqual(["2019-11-27: at Mom's house", "2019-11-28: at Mom's house", "2019-11-29: at Golden Nugget", "2019-11-29: at Mom's house", "2019-11-30: at Mom's house"]);
    expect(all.every(({ title, body, status, precision, tags }) => title === null && body === null && status === "confirmed" && precision === "day" && tags.length === 0)).toBe(true);
    expect((await things()).find(({ name }) => name === "Mom's house")).toMatchObject({ kind: "place", data: { latitude: moms.spot[0], longitude: moms.spot[1], city: "Naperville", region: "Illinois", country: "United States" } });

    // The next time only what is new, also from a file that was exported later.
    expect(await would(choices)).toMatchObject({ inserted: { things: 0, entries: 0 }, conflicts: [], candidates: [] });
    const now = await look(YEARS, 2019);
    expect(now.places).toEqual([]);
    // Mom's house is in Naperville, so those days say that too.
    expect(now.towns.map(({ name }) => name)).toEqual(["Chicago, Illinois", "Kearney, Nebraska"]);
    expect(now.unnamed.map(({ id }) => nameOf(id))).toEqual(["gym"]);
    const later = read(madeUpTimeline([...madeUpVisits(), visit("moms", "2020-01-05T12:00", "2020-01-05T15:00")]));
    expect((await look(later, 2019)).places).toMatchObject([{ place: { name: "Mom's house" }, days: 1, first: "2020-01-05" }]);

    const undone = await answer<ImportUndoneDTO>(send("DELETE", `/api/imports/${report.batchId}`));
    expect(undone).toMatchObject({ removed: { things: 1, entries: 20 }, kept: [], imports: [] });
    expect(await things()).toEqual(before);
    expect(await entries()).toHaveLength(1);
    expect(await would(choices)).toMatchObject({ inserted: { things: 1, entries: 20 } });
  });

  it("makes the towns you were in, or takes the ones you have", async () => {
    const lisbon = await place("Lisbon", { category: "city" });
    // Another town of that name.
    await place("Naperville", { category: "city", region: "Ontario", country: "Canada" });
    // It is asked about, with the right answer picked already.
    const asks = await would({ towns: [LISBON, NAPERVILLE] });
    expect(asks.candidates).toMatchObject([{ id: `town:${NAPERVILLE}`, hint: "Illinois", existing: [{ hint: "Ontario" }], likely: "new" }]);
    const report = await bring({ towns: [LISBON, NAPERVILLE] }, { [`town:${NAPERVILLE}`]: "new" });
    expect(report).toMatchObject({ ok: true, inserted: { things: 1, entries: 11 } });
    const all = (await entries()).filter(({ date }) => date > "2018");
    expect(new Set(all.flatMap(({ links }) => links.filter(({ thing }) => thing.name === "Lisbon").map(({ thing }) => thing.id)))).toEqual(new Set([lisbon]));
    expect((await things()).filter(({ name }) => name === "Naperville").map(({ data }) => (data as { region?: string }).region).sort()).toEqual(["Illinois", "Ontario"]);
    expect((await look()).towns.map(({ name }) => name)).toEqual(["Chicago, Illinois", "Kearney, Nebraska", "Utica, Illinois"]);
  });

  it("asks about a name your log may have, and knows the place from then on", async () => {
    const mom = await place("Mom's", {});
    const choices = { spots: [{ id: moms.id, name: "Mom's house" }] };
    const asks = await would(choices);
    expect(asks.candidates).toMatchObject([{ id: `spot:${moms.id}`, name: "Mom's house", existing: [{ id: mom }], decided: null }]);
    expect((await bring(choices)).ok).toBe(false);

    const report = await bring(choices, { [`spot:${moms.id}`]: mom });
    expect(report).toMatchObject({ ok: true, inserted: { things: 0, entries: 39 }, matched: { things: 1 } });
    expect((await entries()).filter(({ links }) => links.some(({ thing }) => thing.id === mom))).toHaveLength(40);
    const later = read(madeUpTimeline([...madeUpVisits(), visit("moms", "2020-01-05T12:00", "2020-01-05T15:00")]));
    expect((await look(later)).places).toMatchObject([{ place: { id: mom, name: "Mom's" }, days: 1 }]);

    // Undone, it is a spot again that nobody has a name for.
    await answer(send("DELETE", `/api/imports/${report.batchId}`));
    expect((await things()).map(({ name }) => name)).toEqual(["Mom's"]);
    const again = await look(later);
    expect([again.places, again.unnamed.map(({ id }) => nameOf(id))]).toEqual([[], ["gym", "moms", "diner", "hotel"]]);
  });

  it("takes two spots next to each other for one place when you call them the same", async () => {
    const both = read(madeUpTimeline([...madeUpVisits(), visit("bar", "2018-02-10T19:00", "2018-02-10T21:00"), visit("bar", "2018-03-10T19:00", "2018-03-10T21:00"), visit("bar", "2018-04-06T21:00", "2018-04-06T22:00")]));
    const choices = { spots: [{ id: diner.id, name: "The diner" }, { id: PLACES.bar.id, name: "the diner " }, { id: gym.id, name: "The diner" }] };
    const asks = await would(choices, {}, both);
    // The gym is a kilometre and a half away, so that is another one. On one evening they were next door too.
    expect(asks.inserted).toMatchObject({ things: 2, entries: 18 + 2 + 73 });
    const report = await bring(choices, {}, both);
    expect(report.ok).toBe(true);
    expect((await things()).map(({ name }) => name)).toEqual(["The diner", "The diner"]);
    const again = await look(both);
    expect([again.places, again.unnamed.map(({ id }) => nameOf(id))]).toEqual([[], ["moms", "hotel"]]);
  });

  it("knows every spot of a place that turns out to be one of yours", async () => {
    const both = read(madeUpTimeline([...madeUpVisits(), visit("bar", "2018-02-10T19:00", "2018-02-10T21:00"), visit("bar", "2018-03-10T19:00", "2018-03-10T21:00"), visit("bar", "2018-04-07T19:00", "2018-04-07T22:00")]));
    const golden = await place("Golden Nugget", {});
    expect((await look(both)).unnamed.map(({ id }) => nameOf(id))).toEqual(["gym", "moms", "diner", "hotel", "bar"]);
    const choices = { spots: [diner, PLACES.bar].map(({ id }) => ({ id, name: "Golden Nugget" })) };
    const { candidates } = await would(choices, {}, both);
    expect(candidates).toMatchObject([{ id: `spot:${diner.id}`, existing: [{ id: golden }] }]);
    expect(await bring(choices, { [`spot:${diner.id}`]: golden }, both)).toMatchObject({ ok: true, inserted: { things: 0, entries: 18 + 3 } });
    const later = await look(both);
    expect([later.places, later.unnamed.map(({ id }) => nameOf(id))]).toEqual([[], ["gym", "moms", "hotel"]]);
  });

  describe("next to several places of yours", () => {
    const seen = ({ places, unnamed }: FoundInTimeline) => ({
      places: places.map(({ place, days }) => `${place.name} ${days}`),
      unnamed: unnamed.map(({ id, days, maybe }) => `${nameOf(id)} ${days}${maybe.length > 0 ? `: ${maybe.join(" or ")}` : ""}`),
    });
    const NIGHTS = [...madeUpVisits(), visit("bar", "2018-02-10T19:00", "2018-02-10T21:00"), visit("bar", "2018-03-10T19:00", "2018-03-10T21:00"), visit("bar", "2018-04-07T19:00", "2018-04-07T22:00")];

    it("is the one that is closest, whatever they are called", async () => {
      await place("Amber Cafe", near(gym, 50));
      await place("Zen Garden", near(gym, 1));
      await place("Attic", near(moms, 2));
      await place("Mom's house", near(moms, 40));
      expect(seen(await look())).toEqual({ places: ["Zen Garden 73", "Attic 39"], unnamed: ["diner 18", "hotel 6"] });
    });

    it("leaves each spot the place that is closest to it", async () => {
      // Both are nearer to the bar than to the diner, and only one of them can be the bar.
      await place("Alma's", near(PLACES.bar, -14));
      await place("Zed's", near(PLACES.bar, 2));
      expect(seen(await look(read(madeUpTimeline(NIGHTS)))).places).toEqual(["Alma's 18", "Zed's 3"]);
    });

    it("is asked about when it could be either, however often you were there", async () => {
      const [amber, zen] = [await place("Zen Garden", near(gym, 12)), await place("Amber Cafe", near(gym, -25))];
      await place("Castle", near(PLACES.palace, 30));
      await place("Another castle", near(PLACES.palace, -28));
      const found = await look();
      // Nobody asks about a place you saw once, unless it may be one of yours.
      expect(seen(found)).toEqual({ places: [], unnamed: ["gym 73: Zen Garden or Amber Cafe", "moms 39", "diner 18", "hotel 6", "palace 1: Another castle or Castle"] });
      expect(await would({ places: [amber, zen] })).toMatchObject({ inserted: { entries: 0 } });

      // Said once, it is known from then on.
      const choices = { spots: [{ id: gym.id, name: "Amber Cafe" }] };
      expect((await would(choices)).candidates).toMatchObject([{ id: `spot:${gym.id}`, existing: [{ id: zen }], likely: zen }]);
      expect(await bring(choices, { [`spot:${gym.id}`]: zen })).toMatchObject({ ok: true, inserted: { things: 0, entries: 73 } });
      expect(seen(await look()).unnamed).toEqual(["moms 39", "diner 18", "hotel 6", "palace 1: Another castle or Castle"]);
      const later = read(madeUpTimeline([...madeUpVisits(), visit("gym", "2020-01-06T17:45", "2020-01-06T18:50")]));
      expect(seen(await look(later)).places).toEqual(["Amber Cafe 1"]);
    });

    it("is asked about when one place could be either of two spots", async () => {
      const between = { latitude: (diner.spot[0] + PLACES.bar.spot[0]) / 2, longitude: (diner.spot[1] + PLACES.bar.spot[1]) / 2 };
      await place("Golden Nugget", between);
      expect(seen(await look(read(madeUpTimeline(NIGHTS))))).toEqual({ places: [], unnamed: ["gym 73", "moms 39", "diner 18: Golden Nugget", "hotel 6", "bar 3: Golden Nugget"] });
    });

    it("is not one that is known to be somewhere else", async () => {
      expect(await bring({ spots: [{ id: moms.id, name: "Mom's house" }] })).toMatchObject({ ok: true });
      const bakery = read(JSON.stringify(["2020-03-01", "2020-03-08", "2020-03-15"].map((date) => visit("bakery", `${date}T09:00`, `${date}T09:30`))));
      expect(seen(await look(bakery))).toEqual({ places: [], unnamed: ["bakery 3"] });
    });

    const e7 = (degrees: number) => Math.round(degrees * 1e7);
    const old = ({ id, spot }: { id: string; spot: readonly [number, number] }, name: string, date: string) => ({
      placeVisit: { location: { placeId: id, latitudeE7: e7(spot[0]), longitudeE7: e7(spot[1]), name, address: "Chicago" }, duration: { startTimestamp: `${date}T18:00:00Z`, endTimestamp: `${date}T19:30:00Z` } },
    });

    it("goes by the name first, and asks when two of yours have it", async () => {
      const file = read(JSON.stringify({ timelineObjects: [old(gym, "Corner Coffee", "2016-02-02"), old(diner, "Corner Coffee", "2016-02-03")] }));
      await place("Right there", near(gym, 1));
      const far = await place("Corner Coffee", near(gym, 200));
      await place("Corner Coffee", near(gym, 290));
      await place("Corner Coffee", near(diner, 100));
      await place("Corner Coffee", near(diner, -110));
      const found = await look(file);
      expect(found.places.map(({ place }) => place.id)).toEqual([far]);
      expect(found.named.map(({ id }) => nameOf(id))).toEqual(["diner"]);
      const asks = await would({ from: 2016, spots: [{ id: diner.id, name: "Corner Coffee" }] }, {}, file);
      expect(asks.candidates).toMatchObject([{ likely: null }]);
    });

    it("is the closer one of two spots with its name, and that before one without any name", async () => {
      // An old download knows the diner by its name. The phone's own file was at the bar next door, and has no names.
      const [names, none] = [JSON.stringify({ timelineObjects: [old(diner, "Night Owl", "2016-02-03")] }), JSON.stringify([visit("bar", "2018-02-10T19:00", "2018-02-10T21:00")])];
      const owl = await place("Night Owl", near(PLACES.bar, 1));
      expect((await look(read(names, none))).places).toMatchObject([{ place: { id: owl }, days: 1, first: "2016-02-03" }]);
      const twice = read(JSON.stringify({ timelineObjects: [old(gym, "Early Bird", "2016-02-03"), old({ id: "ChIJ_moved", spot: [gym.spot[0] + 20 / 111_320, gym.spot[1]] }, "Early Bird", "2016-02-04")] }));
      await place("Early Bird", near(gym, 6));
      const found = await look(twice);
      expect([found.places.map(({ first }) => first), found.named.map(({ first }) => first)]).toEqual([["2016-02-03"], ["2016-02-04"]]);
    });
  });

  it("leaves out what a day says already, and what you deleted", async () => {
    const golden = await place("Golden Nugget", near(diner, 25));
    const said: Partial<EntrySave> = { date: "2018-02-02", title: "Dinner", links: [{ thingId: golden, role: "at" }] };
    expect((await send("PUT", `/api/entries/${randomUUID()}`, said)).status).toBe(201);
    expect((await look()).places).toMatchObject([{ days: 17 }]);
    expect(await bring({ places: [golden] })).toMatchObject({ inserted: { things: 0, entries: 17 } });
    const one = (await entries()).find(({ date }) => date === "2018-03-02");
    await send("DELETE", `/api/entries/${one?.id}`);
    expect((await look()).places).toEqual([]);
    expect(await would({ places: [golden] })).toMatchObject({ inserted: { entries: 0 } });
  });

  it("says nothing of home, however it is known", async () => {
    // The office and the house are labelled, the flat is where the nights were. The gym is yours to leave out.
    const mine = await place("The gym", { ...near(gym, 0), routine: true });
    const found = await look();
    expect(found.unnamed.map(({ id }) => nameOf(id))).toEqual(["moms", "diner", "hotel"]);
    expect(found.places).toEqual([]);
    expect(await would({ places: [mine] })).toMatchObject({ inserted: { entries: 0 } });
    // As good as on the spot it is the gym. When it could be next door as well, that is all there is to ask.
    await place("Juice bar", near(gym, 15));
    expect((await look()).unnamed.map(({ id }) => nameOf(id))).toEqual(["moms", "diner", "hotel"]);
    await send("PUT", `/api/things/${mine}`, { name: "The gym", aliases: [], tags: [], data: { ...near(gym, -10), routine: true } });
    expect((await look()).unnamed.map(({ id, maybe }) => [nameOf(id), maybe])).toEqual([["gym", ["Juice bar"]], ["moms", []], ["diner", []], ["hotel", []]]);
  });

  it("knows names from an older file, and which of them you have", async () => {
    const e7 = (degrees: number) => Math.round(degrees * 1e7);
    const old = (at: { id: string; spot: readonly [number, number] }, name: string, address: string, date: string) => ({
      placeVisit: {
        location: { placeId: at.id, latitudeE7: e7(at.spot[0]), longitudeE7: e7(at.spot[1]), name, address },
        duration: { startTimestamp: `${date}T18:00:00Z`, endTimestamp: `${date}T19:30:00Z` },
      },
    });
    const file = read(
      JSON.stringify({
        timelineObjects: [
          old(diner, "Golden Nugget Pancake House", "3750 N Clark St\nChicago", "2016-02-02"),
          old(gym, "Fulton Gym", "500 W Fulton\nChicago", "2016-02-03"),
          old(PLACES.palace, "Pena Palace", "Sintra", "2016-05-05"),
        ],
      }),
    );
    // The log has it at the other end of the block, and something else right where the gym is.
    const golden = await place("golden nugget pancake house", near(diner, 200));
    await place("Coffee cart", near(gym, 5));
    const found = await look(file);
    expect(found.places).toMatchObject([{ place: { id: golden }, days: 1, first: "2016-02-02" }]);
    expect(found.named.map(({ name, address, days }) => [name, address, days])).toEqual([
      ["Pena Palace", "Sintra", 1],
      ["Fulton Gym", "500 W Fulton, Chicago", 1],
    ]);
    const report = await bring({ from: 2016, places: [golden], spots: found.named.map(({ id, name }) => ({ id, name: name ?? "" })) }, {}, file);
    expect(report).toMatchObject({ ok: true, inserted: { things: 2, entries: 3 } });
    expect((await things()).find(({ name }) => name === "Fulton Gym")?.data).toMatchObject({ address: "500 W Fulton, Chicago", city: "Chicago" });
  });

  it("is yours alone", async () => {
    const golden = await place("Golden Nugget", near(diner, 25));
    const theirs = await look(YEARS, null, otherCookie);
    expect([theirs.places, theirs.unnamed.map(({ id }) => nameOf(id))]).toEqual([[], ["gym", "moms", "diner", "hotel"]]);
    // A place of somebody else's is none of yours.
    const res = await answer<ImportReport>(send("POST", "/api/imports/look", asked({ places: [golden] }, {}, YEARS), otherCookie));
    expect(res.inserted.entries).toBe(0);
    expect((await ctx.app.request("/api/imports/timeline", { method: "POST", headers: { "content-type": "application/json", origin: BASE_URL }, body: "{}" })).status).toBe(401);
  });

  it("refuses what is no Timeline, and choices that make no sense", async () => {
    const { spots, visits } = YEARS;
    for (const timeline of [undefined, {}, { spots, visits: [] }, { spots: [], visits: visits.slice(0, 1) }, { spots: [{ ...spots[0], latitude: 91 }], visits: [[0, 1, 2, null]] }]) {
      expect((await send("POST", "/api/imports/timeline", { timeline })).status).toBe(400);
    }
    for (const choices of [undefined, {}, { ...NOTHING_PICKED, places: ["nowhere"] }, { ...NOTHING_PICKED, spots: [{ id: moms.id, name: " " }] }]) {
      expect((await send("POST", "/api/imports/look", { format: "google-timeline", timeline: YEARS, choices })).status).toBe(400);
    }
    // What is not in the file does nothing.
    expect(await would({ towns: ["Atlantis"], places: [randomUUID()], spots: [{ id: "ChIJ_nowhere", name: "Nowhere" }] })).toMatchObject({ ok: true, inserted: { things: 0, entries: 0 } });
  });
});
