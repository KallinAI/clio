import { randomUUID } from "node:crypto";
import type { BirthdayDTO, ListPageDTO, ThingPageDTO } from "@forget-me-not/schema";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";
import { type Person, person } from "./person.ts";

let ctx: TestContext;
let me: Person;
let other: Person;
beforeAll(async () => {
  ctx = await createTestContext();
  me = await person(ctx, "me@example.com");
  other = await person(ctx, "other@example.com");
});
afterAll(() => ctx.cleanup());

/** Someone in the log, put there by an entry, and what is known about them. */
async function known(who: Person, name: string, data: Record<string, unknown> = {}, aliases: string[] = []): Promise<string> {
  const id = randomUUID();
  await who.entry({ date: "2026-12-01", title: `Lunch with ${name}`, newThings: [{ id, kind: "person", name, allowSameName: true }], links: [{ thingId: id, role: "with", detail: { medium: "in_person" } }] });
  await who.send("PUT", `/api/things/${id}`, { name, aliases, tags: [], data, allowSameName: true });
  return id;
}

describe("birthdays", () => {
  it("are those of everyone in your log who has one, and of nobody else's", async () => {
    const grandma = await known(me, "Grandma Jo", { birthday: "1937-03-14", relationship: "grandmother" }, ["Grandma"]);
    const theo = await known(me, "Theo", { birthday: "03-09" });
    await known(me, "Omar", { notes: "born in the spring" });
    await known(other, "Nora", { birthday: "2001-01-02" });
    expect(await me.get<BirthdayDTO[]>("/api/birthdays")).toEqual([
      { id: grandma, name: "Grandma Jo", birthday: "1937-03-14" },
      { id: theo, name: "Theo", birthday: "03-09" },
    ]);
    expect((await other.get<BirthdayDTO[]>("/api/birthdays")).map(({ name }) => name)).toEqual(["Nora"]);
    expect((await ctx.app.request("/api/birthdays", { headers: { origin: BASE_URL } })).status).toBe(401);
  });
});

describe("what your lists say about someone", () => {
  /** "Gift ideas: Blanket for Mom, done 2026-12", as short as it can be compared. */
  const named = async (id: string, who = me) =>
    (await who.get<ThingPageDTO>(`/api/things/${id}`)).named.map(({ list, line, done }) => `${list.name}: ${line ?? "(all of it)"}${done ? `, done ${done}` : ""}`);
  const listOf = async (who: Person, name: string, lines: string[], more: { ticksOff?: boolean } = {}): Promise<ListPageDTO> => {
    let list = await who.list({ name, ...more });
    for (const line of lines) list = await who.put(list, { line });
    return list;
  };

  it("is every line that names them, on any list", async () => {
    const mom = await known(me, "Mom");
    const priya = await known(me, "Priya Shah");
    await listOf(me, "Gift ideas", ["Blanket for Mom", "Kite for Leo", "Something for mom's garden", "Moment of quiet"]);
    await listOf(me, "Calls", ["Priya about the roof", "The bank"]);
    await listOf(other, "Gift ideas", ["Scarf for Mom", "Teapot for Priya"]);
    expect((await named(mom)).sort()).toEqual(["Gift ideas: Blanket for Mom", "Gift ideas: Something for mom's garden"]);
    // A first name is enough while nobody else has it.
    expect(await named(priya)).toEqual(["Calls: Priya about the roof"]);
    await known(me, "Priya Nair");
    expect(await named(priya)).toEqual([]);
  });

  it("is all of a list that is called after them, said once", async () => {
    const dana = await known(me, "Dana Whitfield", {}, ["D"]);
    await listOf(me, "For Dana", ["Dana's favorite tea", "Socks"]);
    await listOf(me, "Errands", ["Bring back D's drill", "Dentist"]);
    expect(await named(dana)).toEqual(["For Dana: (all of it)", "Errands: Bring back D's drill"]);
  });

  it("has what is ticked off at the end, and says when that was", async () => {
    const leo = await known(me, "Leo");
    const list = await listOf(me, "To get", ["Lego for Leo", "Book for Leo", "Leo's shoes"], { ticksOff: true });
    const lego = list.items.find(({ thing }) => thing.name === "Lego for Leo");
    await me.change(list, lego?.id ?? "", { done: { date: "2026-12-20" } });
    const said = await named(leo);
    expect(said.at(-1)).toBe("To get: Lego for Leo, done 2026-12-20");
    expect(said).toContain("To get: Leo's shoes");
    expect(said.filter((line) => line.startsWith("To get"))).toHaveLength(3);
    // A list that ticks nothing off any more has nothing that is done.
    await me.send("PUT", `/api/lists/${list.id}`, { name: "To get", ticksOff: false });
    expect(await named(leo)).toContain("To get: Lego for Leo");
  });

  it("does not take a word for a name, and is only for people", async () => {
    const will = await known(me, "Will");
    await listOf(me, "House", ["Ask who will fix the door", "Will's ladder back", "Read the will"]);
    expect(await named(will)).toEqual(["House: Will's ladder back"]);
    const it = randomUUID();
    await me.entry({ date: "2026-12-02", title: "Read a bit", newThings: [{ id: it, kind: "work", name: "It", data: { medium: "book" } }], links: [{ thingId: it, role: "read" }] });
    await listOf(me, "Later", ["Sell it", "It"]);
    expect(await named(it)).toEqual([]);
  });
});
