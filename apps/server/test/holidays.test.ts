import { randomUUID } from "node:crypto";
import type { EntryDTO, EntrySave, HolidayDTO } from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";
import { type Person, person } from "./person.ts";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(() => ctx.cleanup());

let people = 0;
const somebody = () => person(ctx, `someone${++people}@example.com`);
/** What a day was, with whom, and what was read then. */
async function was(who: Person, date: string, title: string | null, { met = [], read = [], ...more }: Partial<EntrySave> & { met?: string[]; read?: string[] } = {}): Promise<EntryDTO> {
  const made = [...met.map((name) => ({ id: randomUUID(), kind: "person" as const, name, allowSameName: true })), ...read.map((name) => ({ id: randomUUID(), kind: "work" as const, name, data: { medium: "book" }, allowSameName: true }))];
  return who.entry({
    date,
    title,
    newThings: made,
    links: made.map(({ id, kind }) => (kind === "person" ? { thingId: id, role: "with" as const, detail: { medium: "in_person" as const } } : { thingId: id, role: "read" as const, detail: { progress: "finished" as const } })),
    ...more,
  });
}
const coming = async (who: Person, today: string) => (await who.get<HolidayDTO[]>(`/api/holidays?today=${today}`)).map(({ name, date, last }) => `${name} ${date}: ${last.year}, ${last.date}, ${last.said.join(" / ")}${last.more > 0 ? ` +${last.more}` : ""}`);

describe("holidays that are coming", () => {
  it("say what the log has of the last one, and are left out where it has nothing", async () => {
    const me = await somebody();
    await was(me, "2025-11-27", "Dinner at Grandma's", { met: ["Grandma"] });
    await was(me, "2025-11-26", "Baked a pie");
    await was(me, "2025-12-31", "Fireworks at the lake");
    expect(await coming(me, "2026-10-01")).toEqual(["Thanksgiving 2026-11-26: 2025, 2025-11-27, Dinner at Grandma's", "New Year's Eve 2026-12-31: 2025, 2025-12-31, Fireworks at the lake"]);
    // The day itself still counts, and the day after it is over.
    expect((await coming(me, "2026-11-26")).map((one) => one.slice(0, 12))).toEqual(["Thanksgiving", "New Year's E"]);
    expect((await coming(me, "2026-11-27")).map((one) => one.slice(0, 12))).toEqual(["New Year's E"]);
  });

  it("go back to the latest year that has something, also when the day moves", async () => {
    const me = await somebody();
    await was(me, "2019-04-21", "Egg hunt in the yard");
    await was(me, "2016-03-27", "Lamb at Nora's");
    // A Sunday in April, and no Easter.
    await was(me, "2025-04-13", "Brunch");
    expect(await coming(me, "2026-04-01")).toEqual(["Easter 2026-04-05: 2019, 2019-04-21, Egg hunt in the yard"]);
  });

  it("take in the days that belong to them", async () => {
    const me = await somebody();
    await was(me, "2024-12-24", "Tamales with everybody");
    await was(me, "2026-01-01", "Slept until noon");
    await was(me, "2026-05-23", "Up to the cabin");
    expect(await coming(me, "2026-12-20")).toEqual(["Christmas 2026-12-25: 2024, 2024-12-24, Tamales with everybody", "New Year's Eve 2026-12-31: 2025, 2026-01-01, Slept until noon"]);
    expect(await coming(me, "2027-05-20")).toEqual(["Memorial Day 2027-05-31: 2026, 2026-05-23, Up to the cabin"]);
  });

  it("are not about today, nor about a whole month or year", async () => {
    const me = await somebody();
    await was(me, "2024-12-24", "Tamales with everybody");
    // The first of January is where a month and a year begin, too.
    await was(me, "2026-01", "A cold month");
    await was(me, "2026", "The year of the new kitchen");
    await was(me, "2026-12-24", "Wrapping presents");
    expect(await coming(me, "2026-12-24")).toEqual(["Christmas 2026-12-25: 2024, 2024-12-24, Tamales with everybody"]);
  });

  it("name two things, with the holiday itself and people first, and count the rest", async () => {
    const me = await somebody();
    await was(me, "2025-12-25", "Shoveled the driveway");
    await was(me, "2025-12-25", "Movie on the couch");
    await was(me, "2025-12-25", "Lunch with the neighbors", { met: ["Theo", "Lena"] });
    await was(me, "2025-12-24", "Opened presents", { tags: ["Holiday"] });
    expect(await coming(me, "2026-12-24")).toEqual(["Christmas 2026-12-25: 2025, 2025-12-25, Opened presents / Lunch with the neighbors +2"]);
  });

  it("are not about a book finished that day, unless somebody was there", async () => {
    const me = await somebody();
    await was(me, "2025-10-31", "Finished a novel", { read: ["The Long Way Home"] });
    await was(me, "2021-10-31", "Read ghost stories out loud", { read: ["Ghost Stories"], met: ["Theo"] });
    await was(me, "2025-07-04", "Read all day", { read: ["The Long Way Back"], tags: ["holiday"] });
    expect(await coming(me, "2026-10-20")).toEqual(["Halloween 2026-10-31: 2021, 2021-10-31, Read ghost stories out loud"]);
    expect(await coming(me, "2026-07-01")).toEqual(["Fourth of July 2026-07-04: 2025, 2025-07-04, Read all day"]);
  });

  it("call an entry without a title by its words, or by who was there", async () => {
    const me = await somebody();
    await was(me, "2026-02-14", null, { body: "Made far too much pasta and we ate it on the floor of the new place, because the table comes in March." });
    await was(me, "2026-03-17", null, { met: ["Omar", "Nora"] });
    expect(await coming(me, "2027-02-01")).toEqual([
      "Valentine's Day 2027-02-14: 2026, 2026-02-14, Made far too much pasta and we ate it on the floor of the…",
      "St. Patrick's Day 2027-03-17: 2026, 2026-03-17, With Omar and Nora",
    ]);
  });

  it("are your own, and only for whoever is logged in", async () => {
    const [me, other] = [await somebody(), await somebody()];
    await was(other, "2025-11-27", "Turkey at the Lodge");
    await was(me, "2025-11", "A long month");
    expect(await coming(me, "2026-11-20")).toEqual([]);
    expect((await ctx.app.request("/api/holidays?today=2026-11-20", { headers: { origin: BASE_URL } })).status).toBe(401);
    await me.send("GET", "/api/holidays?today=soon", undefined, 400);
  });
});
