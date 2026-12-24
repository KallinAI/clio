import { randomUUID } from "node:crypto";
import type { DayDTO, EntryDTO, TagDTO, TagPageDTO, TripDTO, TripsAnsweredDTO } from "@forget-me-not/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { entries, media } from "../src/db/schema.ts";
import { importText } from "../src/import/load.ts";
import { at, ctx, day, form, get, lined, other, ownerId, send, write } from "./note-bench.ts";

/** Trips found in a real log, from an import, from where notes were written and from words alone, and what an answer does. */

const TODAY = "2026-12-23";
const trips = async (year: string, today = TODAY) => (await get<TripDTO[]>(`/api/trips?today=${today}`)).filter(({ from }) => from.startsWith(year));
const answer = (...answers: object[]) => send<TripsAnsweredDTO>("POST", "/api/trips", { answers });
const yes = ({ from, to, entries }: TripDTO, tag: string) => ({ from, to, tag, entries: entries.map(({ id }) => id), on: true });
const byHand = (date: string, title: string | null, more: object = {}) => send<EntryDTO>("PUT", `/api/entries/${randomUUID()}`, { date, title, ...more }, 201);
const tagged = async (name: string) => (await get<TagPageDTO>(`/api/tags/${encodeURIComponent(name)}`)).items.map(({ date }) => date).sort();

const DULUTH = { latitude: 46.7833, longitude: -92.1066 };
const CHICAGO = { lat: 41.88, lng: -87.63 };
/** What the photo import brings in for some days in a town: who and where, and no words. */
function photosIn(town: string, data: object, ...dates: string[]) {
  const line = (record: object) => JSON.stringify(record);
  const photos = (date: string) => [9, 17].map((hour) => ({ id: randomUUID(), kind: "photo", takenAt: `${date}T${String(hour).padStart(2, "0")}:00:00Z`, ...DULUTH }));
  return [
    line({ type: "header", format: 1, source: "immich" }),
    line({ type: "thing", id: `town:${town}`, kind: "place", name: town, data: { category: "city", ...data } }),
    ...dates.map((date) => line({ type: "entry", id: `${date} ${town}`, date, links: [{ thing: `town:${town}`, role: "at" }], photos: photos(date) })),
  ].join("\n");
}
const MINNESOTA = { ...DULUTH, region: "Minnesota", country: "United States" };

describe("a trip in the log", () => {
  it("comes out of imported photos, with everything of those days", async () => {
    await importText(ctx.db, ownerId, photosIn("Duluth", MINNESOTA, "2018-11-03", "2018-11-04", "2018-11-05"));
    const mine = await byHand("2018-11-04", "Read all afternoon");
    await byHand("2018-11", "Got a new job");
    const [trip, ...others] = await trips("2018");
    expect(others).toEqual([]);
    expect(trip).toMatchObject({ name: "Duluth 2018", from: "2018-11-03", to: "2018-11-05", towns: ["Duluth"] });
    expect(trip?.entries.map(({ date, says }) => `${date} ${says}`)).toEqual(["2018-11-03 Duluth", "2018-11-04 Duluth", "2018-11-04 Read all afternoon", "2018-11-05 Duluth"]);
    expect(trip?.entries[2]?.id).toBe(mine.id);
    // From the first to the last of them.
    const its = (await get<DayDTO>("/api/days/2018-11-03")).entries[0]?.sources.photos ?? [];
    expect(trip?.photos).toHaveLength(4);
    expect(new Set(trip?.photos.map(({ id }) => id)).size).toBe(4);
    expect(trip?.photos[0]).toEqual(its[0]);
  });

  it("gets a tag, and is not offered again until you take that back", async () => {
    const [trip] = (await trips("2018")) as [TripDTO];
    const without = trip.entries.filter(({ says }) => says !== "Read all afternoon").map(({ id }) => id);
    expect(await answer({ ...yes(trip, "Duluth 2018"), entries: without })).toEqual({ answers: [{ tag: "Duluth 2018", changed: expect.arrayContaining(without) }] });
    expect(await tagged("Duluth 2018")).toEqual(["2018-11-03", "2018-11-04", "2018-11-05"]);
    expect(await trips("2018")).toEqual([]);

    // One more day of it, written about years later, is no reason to ask again.
    const cafe = { id: randomUUID(), kind: "place", name: "The lighthouse cafe", data: DULUTH };
    await byHand("2018-11-06", "Breakfast on the way home", { newThings: [cafe], links: [{ thingId: cafe.id, role: "at" }] });
    expect(await trips("2018")).toEqual([]);

    expect(await answer({ from: trip.from, to: trip.to, tag: "Duluth 2018", entries: without, on: false })).toEqual({ answers: [{ tag: "Duluth 2018", changed: expect.arrayContaining(without) }] });
    expect((await get<TagDTO[]>("/api/tags")).map(({ name }) => name)).toEqual([]);
    expect(await trips("2018")).toHaveLength(1);
  });

  it("gets a tag that the assistant leaves to you, and that goes again when you take it back", async () => {
    const [trip] = (await trips("2018")) as [TripDTO];
    const called = async (name: string) => (await get<TagDTO[]>("/api/tags")).find((tag) => tag.name === name);
    const back = (tag: string) => answer({ ...yes(trip, tag), on: false });
    // "Drove up north again" is another trip.
    await answer(yes(trip, "Up north"));
    expect(await called("Up north")).toMatchObject({ byHand: true, about: null, entries: trip.entries.length });
    await back("Up north");
    expect(await called("Up north")).toBeUndefined();

    // What was there before stays the way it was, and so does one that you did more with.
    await byHand("2018-01-01", "Slept late", { tags: ["days off"] });
    await answer(yes(trip, "Days off"));
    await back("days off");
    expect(await called("days off")).toMatchObject({ byHand: false, entries: 1 });
    const more: Record<string, (tag: string) => Promise<unknown>> = {
      "on another entry": (tag) => byHand("2018-01-02", "Slept late again", { tags: [tag] }),
      "a list by now": (tag) => send("PUT", `/api/lists/${randomUUID()}`, { name: "Our trips", tag }),
      "with a purpose": (tag) => send("PUT", `/api/tags/${encodeURIComponent(tag)}`, { about: "the summer at the lake" }),
    };
    for (const [tag, doIt] of Object.entries(more)) {
      await answer(yes(trip, tag));
      await doIt(tag);
      await back(tag);
      expect(await called(tag), tag).toMatchObject({ byHand: true, entries: tag === "on another entry" ? 1 : 0 });
    }
    // One you made that nothing has yet is no trip's either, and neither is what you put on entries you picked.
    await send("PUT", "/api/tags/planned", { byHand: true });
    await answer(yes(trip, "planned"));
    await back("planned");
    expect(await called("planned")).toMatchObject({ byHand: true, entries: 0 });
    await send("POST", "/api/tags/slow%20days/entries", { entries: [trip.entries[0]?.id], on: true });
    expect(await called("slow days")).toMatchObject({ byHand: false, entries: 1 });
    expect(await trips("2018")).toHaveLength(1);
  });

  it("is none when you say so, and one again when you take that back", async () => {
    const [trip] = (await trips("2018")) as [TripDTO];
    expect(await answer({ from: trip.from, to: trip.to, on: true })).toEqual({ answers: [{ tag: null, changed: [] }] });
    expect(await trips("2018")).toEqual([]);
    // That says nothing else about those days.
    expect(await get<DayDTO>("/api/days/2018-11-04")).toMatchObject({ status: "open", entries: [{}, {}] });
    await answer({ from: trip.from, to: trip.to, on: false });
    expect(await trips("2018")).toHaveLength(1);
  });

  it("gets its tag along with others in one go", async () => {
    await importText(ctx.db, ownerId, photosIn("Vienna", { latitude: 48.21, longitude: 16.37, region: "Vienna", country: "Austria" }, "2017-05-01", "2017-05-02"));
    const [duluth, vienna] = (await get<TripDTO[]>(`/api/trips?today=${TODAY}`)) as [TripDTO, TripDTO];
    expect([duluth.name, vienna.name]).toEqual(["Duluth 2018", "Vienna 2017"]);
    // One whose entries are gone since is left alone, and the rest are done.
    const gone = { from: "2017-06-01", to: "2017-06-02", tag: "Gone 2017", entries: [randomUUID()], on: true };
    const { answers } = await answer(yes(duluth, duluth.name), gone, yes(vienna, vienna.name));
    expect(answers.map((one) => one?.changed.length ?? null)).toEqual([5, null, 2]);
    expect((await get<TagDTO[]>("/api/tags")).map(({ name }) => name)).not.toContain("Gone 2017");
    expect(await get<TripDTO[]>(`/api/trips?today=${TODAY}`)).toEqual([]);
  });

  it("is yours alone", async () => {
    await importText(ctx.db, ownerId, photosIn("Oslo", { latitude: 59.91, longitude: 10.75, region: "Oslo", country: "Norway" }, "2016-05-01", "2016-05-02"));
    const [trip] = (await trips("2016")) as [TripDTO];
    expect(await send<TripDTO[]>("GET", `/api/trips?today=${TODAY}`, undefined, 200, other)).toEqual([]);
    expect(await send("POST", "/api/trips", { answers: [yes(trip, "stolen")] }, 200, other)).toEqual({ answers: [null] });
    const no = { from: trip.from, to: trip.to };
    await send("POST", "/api/trips", { answers: [{ ...no, on: true }] }, 200, other);
    expect(await trips("2016")).toEqual([trip]);
    // And what you take back is only yours.
    await answer({ ...no, on: true });
    await answer({ ...no, on: false });
    const settled = await ctx.pool.query("select owner_id = $1 as mine, trip_settled from days where day = $2 order by 1", [ownerId, trip.from]);
    expect(settled.rows).toEqual([{ mine: false, trip_settled: true }, { mine: true, trip_settled: false }]);
  });

  it("is refused when it makes no sense", async () => {
    const span = { from: "2016-05-01", to: "2016-05-02", on: true };
    for (const bad of [
      { ...span, tag: "one, two", entries: [randomUUID()] },
      { ...span, tag: "Oslo 2016" },
      { ...span, entries: [randomUUID()] },
      { ...span, to: "2016-04-30" },
      { ...span, to: "2026-05-02" },
      { ...span, from: "May" },
    ]) {
      await send("POST", "/api/trips", { answers: [bad] }, 400);
    }
    await send("POST", "/api/trips", { answers: [] }, 400);
    await send("GET", "/api/trips", undefined, 400);
    await send("GET", "/api/trips?today=today", undefined, 400);
  });
});

describe("where an entry was", () => {
  it("is known from where its note was written", async () => {
    for (const date of ["2026-02-03", "2026-02-10", "2026-02-17", "2026-02-24", "2026-03-03"]) await write(date, `Something at home on ${date}`, { location: CHICAGO });
    await write("2026-03-13", "The lake was still frozen", { location: { lat: 46.79, lng: -92.1 } });
    await write("2026-03-14", "Pancakes with a view", { location: { lat: 46.79, lng: -92.1 } });
    await write("2026-03-14", "Home, and to bed", { location: CHICAGO });
    const [trip, ...others] = await trips("2026-03");
    expect(others).toEqual([]);
    expect(trip).toMatchObject({ name: "Duluth 2026", towns: ["Duluth"], entries: [{ says: "The lake was still frozen" }, { says: "Pancakes with a view" }] });
    // Somebody else was there on the same days, and nothing in their log says where they live.
    for (const date of ["2026-03-13", "2026-03-14"]) {
      await send("PUT", `/api/notes/${randomUUID()}`, { capturedAt: `${date}T15:00:00Z`, timezone: "America/Chicago", text: "The lake", location: { lat: 46.79, lng: -92.1 } }, 201, other);
    }
    await ctx.settled();
    expect(await send<TripDTO[]>("GET", `/api/trips?today=${TODAY}`, undefined, 200, other)).toEqual([]);
  });

  it("is known from the photos on its note, wherever that was written, and called after the town most of them are from", async () => {
    // One of the capitol a bit further north, two of the lake, and the first one from the next town over.
    const spots = [[43.0436, -89.3337], [43.0747, -89.3841], [43.0641, -89.4012], [43.0661, -89.4043]] as const;
    for (const date of ["2026-03-20", "2026-03-21"]) {
      // At home again, where the spring of that year has shown that it is.
      const { media: files } = await write(date, `Looked through all of them, ${date}`, { location: CHICAGO, attachments: spots.map(() => ({ clientId: randomUUID(), kind: "photo", mimeType: "image/jpeg", byteSize: 1000 })) });
      expect(await trips("2026-03-20")).toEqual([]);
      for (const [at, [lat, lng]] of spots.entries()) await ctx.db.update(media).set({ takenAt: new Date(`${date}T18:00:00Z`), lat, lng }).where(eq(media.id, files[at]?.id ?? ""));
    }
    expect(await trips("2026-03-20")).toMatchObject([{ name: "Madison 2026", to: "2026-03-21", towns: ["Madison"], entries: [{}, {}] }]);
    await ctx.db.update(media).set({ lat: null, lng: null });
  });

  it("does not count when only its month is known, or when it was never more than suggested", async () => {
    const lodge = { id: randomUUID(), kind: "place", name: "The Ely Lodge", data: { category: "lodging", city: "Ely", region: "Minnesota" } };
    const links = [{ thingId: lodge.id, role: "at" }];
    await byHand("2025-10", "A cabin on the lake", { newThings: [lodge], links });
    await byHand("2025-10-02", "Loons all night", { links });
    expect(await trips("2025")).toEqual([]);
    const third = await byHand("2025-10-03", "Pancakes at the lodge", { links });
    expect(await trips("2025")).toMatchObject([{ name: "Ely 2025", from: "2025-10-02", to: "2025-10-03" }]);
    await ctx.db.update(entries).set({ status: "proposed" }).where(eq(entries.id, third.id));
    expect(await trips("2025")).toEqual([]);
    await ctx.db.delete(entries).where(eq(entries.id, third.id));
  });

  it("is known from the names of towns, when they are spoken of like one", async () => {
    // Its home is known from the notes of that spring.
    for (const [text, place] of [
      ["Drove up to Grand Marais with Dana", "Grand Marais"],
      ["Coffee and the harbor in Grand Marais", "Grand Marais"],
      ["Dinner at Kasama", "Kasama"],
      ["Kasama again, for the pork", "Kasama"],
    ] as const) lined.notes.set(text, [form(text, { place: at(place) })]);
    await write("2026-04-10", "Drove up to Grand Marais with Dana");
    await write("2026-04-11", "Coffee and the harbor in Grand Marais");
    expect(await trips("2026-04")).toMatchObject([{ name: "Grand Marais 2026", entries: [{}, {}] }]);
    // A restaurant that is called like a town in Japan.
    await write("2026-04-17", "Dinner at Kasama");
    await write("2026-04-18", "Kasama again, for the pork");
    expect(await trips("2026-04-17")).toEqual([]);
  });

  it("is known from what your places say", async () => {
    const place = (name: string, data: object) => ({ id: randomUUID(), kind: "place", name, data });
    const [inn, cafe, home, town, hall] = [
      place("The Lighthouse Inn", { category: "lodging", city: "Bayfield", region: "Wisconsin" }),
      place("Denver", { category: "cafe" }),
      place("Madison", { category: "home" }),
      place("Marquette", { category: "city" }),
      place("Savannah", {}),
    ];
    const here = (its: { id: string } | undefined, date: string, title: string, isNew = false) => byHand(date, title, { ...(isNew ? { newThings: [its] } : {}), links: [{ thingId: its?.id, role: "at" }] });
    for (const [its, month] of [[inn, "2026-05"], [cafe, "2026-06"], [home, "2026-07"], [town, "2026-08"], [hall, "2026-09"]] as const) {
      await here(its, `${month}-08`, `The first day at ${its?.name}`, true);
      await here(its, `${month}-09`, "The second day");
    }
    expect((await trips("2026")).map(({ name, towns }) => [name, towns])).toEqual([
      ["Marquette 2026", ["Marquette"]],
      ["Bayfield 2026", ["Bayfield"]],
      ["Grand Marais 2026", ["Grand Marais"]],
      ["Duluth 2026", ["Duluth"]],
    ]);
  });

  it("counts for the start page only when it was not long ago", async () => {
    const since = async (date: string) => (await get<TripDTO[]>(`/api/trips?today=2026-08-20&since=${date}`)).map(({ name }) => name);
    expect(await since("2026-08-09")).toEqual(["Marquette 2026"]);
    expect(await since("2026-08-10")).toEqual([]);
    // The names are the same as with all of them.
    expect(await since("2026-05-01")).toEqual(["Marquette 2026", "Bayfield 2026"]);
  });
});

describe("an answer about a trip", () => {
  it("changes nothing for the days themselves", async () => {
    const before = await day("2026-08-08");
    await send("POST", "/api/trips", { answers: [{ from: "2026-08-08", to: "2026-08-09", on: true }] });
    expect({ ...(await day("2026-08-08")), asOf: before.asOf }).toEqual(before);
    // A day with a note is still gone over at night, whatever was said about the trip.
    const due = await ctx.pool.query("select gone_over_at from days where day = '2026-08-08'");
    expect(due.rows).toEqual([{ gone_over_at: null }]);
  });
});
