import { randomUUID } from "node:crypto";
import type { DayDTO, EntryDTO, EntrySave, ListItemAdd, ListItemChange, ListItemDTO, ListPageDTO, ListSave, NewThing, RankOfferDTO, Reaction, ThingPageDTO } from "@forget-me-not/schema";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser } from "../src/users.ts";
import { BASE_URL, createTestContext, type TestContext } from "./helpers.ts";

const OWNER = "owner@example.com";
const OTHER = "other@example.com";

let ctx: TestContext;
let cookie: string;
let otherCookie: string;

beforeAll(async () => {
  ctx = await createTestContext();
  await createUser(ctx.db, { email: OWNER, name: "Owner" });
  await createUser(ctx.db, { email: OTHER, name: "Other" });
  cookie = await ctx.login(OWNER);
  otherCookie = await ctx.login(OTHER);
});
afterAll(() => ctx.cleanup());

const send = (method: string, path: string, body?: unknown, as: string = cookie) =>
  ctx.app.request(path, {
    method,
    headers: { "content-type": "application/json", origin: BASE_URL, cookie: as },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
async function ok<T>(res: Response | Promise<Response>): Promise<T> {
  const answer = await res;
  const text = await answer.text();
  expect(answer.status, text).toBeLessThan(300);
  return JSON.parse(text) as T;
}

const place = (name: string, category = "restaurant"): NewThing => ({ id: randomUUID(), kind: "place", name, data: category ? { category } : {} });
const newList = (save: ListSave, as = cookie) => ok<ListPageDTO>(send("PUT", `/api/lists/${randomUUID()}`, save, as));
const RESTAURANTS = { ranked: true, suggests: { kind: "place", category: "restaurant" } } as const;
const open = (list: { id: string }) => ok<ListPageDTO>(ctx.get(`/api/lists/${list.id}`, { cookie }));
const put = (list: { id: string }, item: ListItemAdd, id = randomUUID()) => ok<ListPageDTO>(send("PUT", `/api/lists/${list.id}/items/${id}`, item));
const change = (list: { id: string }, item: string, body: ListItemChange) => ok<ListPageDTO>(send("PATCH", `/api/lists/${list.id}/items/${item}`, body));
const names = (page: ListPageDTO) => page.items.map((item) => item.thing.name).join(" ");
function named(page: ListPageDTO, name: string): ListItemDTO {
  const item = page.items.find(({ thing }) => thing.name === name);
  if (!item) throw new Error(`${name} is not on ${page.name}`);
  return item;
}
/** The names of what something is to be compared with. */
const againstOf = (page: ListPageDTO, name: string) => named(page, name).against.map((id) => page.items.find((item) => item.id === id)?.thing.name);

/** A ranked list with these on it, in this order, each found the way it says after the colon: "A:loved B:liked C". */
async function ranking(name: string, order: string, save: Partial<ListSave> = {}): Promise<ListPageDTO> {
  let page = await newList({ name, ...RESTAURANTS, ...save });
  for (const [thing = "", reaction] of order.split(" ").map((one) => one.split(":"))) {
    const made = place(thing);
    page = await put(page, { thingId: made.id, newThings: [made], ...(reaction ? { found: { reaction: reaction as Reaction } } : {}) });
    // By hand, so that the order is this one, whatever would have been guessed.
    page = await change(page, named(page, thing).id, { before: null });
  }
  expect(names(page)).toBe(order.split(" ").map((one) => one.split(":")[0]).join(" "));
  expect(page.items.every(({ against }) => against.length === 0)).toBe(true);
  return page;
}

let days = 0;
/** A day nothing was logged on yet, long ago unless it says otherwise. */
const aDay = () => new Date(Date.UTC(2020, 0, ++days)).toISOString().slice(0, 10);
const day = (date: string) => ok<DayDTO>(ctx.get(`/api/days/${date}`, { cookie }));
const saveEntry = (entry: EntrySave, id = randomUUID()) => ok<EntryDTO>(send("PUT", `/api/entries/${id}`, entry));
/** You were there on a day of its own. */
async function visit(thing: NewThing | ListItemDTO["thing"], detail: { reaction?: Reaction } = {}, date = aDay(), more: Partial<EntrySave> = {}) {
  const entry = await saveEntry({ date, title: `At ${thing.name}`, newThings: "times" in thing ? [] : [thing], links: [{ thingId: thing.id, role: "at", detail }], ...more });
  return { date, entry };
}
const asks = ({ ranks }: DayDTO) => ranks.map((offer: RankOfferDTO) => `${offer.why} ${offer.thing.name} on ${offer.list.name}`);

describe("a place on a ranked list", () => {
  it("is at the end until something is known, and is not a guess then", async () => {
    const list = await ranking("The end", "A1 A2 A3");
    const made = place("A4");
    const page = await put(list, { thingId: made.id, newThings: [made] });
    expect(names(page)).toBe("A1 A2 A3 A4");
    expect(named(page, "A4")).toMatchObject({ against: [], reaction: null });
  });

  it("is among what you found the same, and a few answers settle it", async () => {
    const list = await ranking("Settled", "B1:loved B2:loved B3:loved B4:loved B5:loved B6:liked B7:fine");
    const made = place("B8");
    const id = randomUUID();
    let page = await put(list, { thingId: made.id, newThings: [made], found: { reaction: "loved" } }, id);
    // Halfway the five that were loved: it can be before the first and after the last of them.
    expect(names(page)).toBe("B1 B2 B8 B3 B4 B5 B6 B7");
    expect(named(page, "B8").reaction).toBe("loved");
    expect(againstOf(page, "B8")[0]).toBe("B3");
    // The same request again, because its answer got lost.
    expect(names(await put(list, { thingId: made.id, found: { reaction: "loved" } }, id))).toBe(names(page));

    page = await change(page, id, { compared: { with: named(page, "B3").id, was: "worse" } });
    expect(names(page)).toBe("B1 B2 B3 B4 B8 B5 B6 B7");
    expect(againstOf(page, "B8")).toEqual(["B5", "B4"]);
    page = await change(page, id, { compared: { with: named(page, "B5").id, was: "better" } });
    expect(againstOf(page, "B8")).toEqual(["B4"]);
    page = await change(page, id, { compared: { with: named(page, "B4").id, was: "better" } });
    expect(names(page)).toBe("B1 B2 B3 B8 B4 B5 B6 B7");
    expect(named(page, "B8").against).toEqual([]);
    // Nothing else moved, and nothing else is in question.
    expect(page.items.every(({ against }) => against.length === 0)).toBe(true);
  });

  it("takes an answer back when the same two are compared again", async () => {
    const list = await ranking("Slip", "C1:liked C2:liked C3:liked");
    const made = place("C4");
    let page = await put(list, { thingId: made.id, newThings: [made], found: { reaction: "liked" } });
    const id = named(page, "C4").id;
    page = await change(page, id, { compared: { with: named(page, "C2").id, was: "worse" } });
    expect(names(page)).toBe("C1 C2 C4 C3");
    page = await change(page, id, { compared: { with: named(page, "C2").id, was: "better" } });
    expect(names(page)).toBe("C4 C1 C2 C3");
    expect(againstOf(page, "C4")).toEqual(["C1"]);
    // You did not like it after all. That counts more than what you said before it.
    page = await change(page, id, { found: { reaction: "disliked" } });
    expect(names(page)).toBe("C1 C2 C3 C4");
    expect(named(page, "C4")).toMatchObject({ reaction: "disliked", against: [] });
  });

  it("is right after what it is about as good as", async () => {
    const list = await ranking("Same", "D1:liked D2:liked D3:liked D4:liked");
    const made = place("D5");
    let page = await put(list, { thingId: made.id, newThings: [made], found: { reaction: "liked" } });
    const id = named(page, "D5").id;
    page = await change(page, id, { compared: { with: named(page, "D1").id, was: "same" } });
    expect(names(page)).toBe("D1 D5 D2 D3 D4");
    expect(named(page, "D5").against).toEqual([]);
  });

  it("is settled when you move it by hand or say it is right", async () => {
    const list = await ranking("By hand", "E1:liked E2:liked E3:liked");
    const made = place("E4");
    let page = await put(list, { thingId: made.id, newThings: [made], found: { reaction: "liked" } });
    const id = named(page, "E4").id;
    expect(named(page, "E4").against.length).toBeGreaterThan(0);
    const shown = names(page);
    page = await change(page, id, { keep: true });
    expect(named(page, "E4").against).toEqual([]);
    expect(names(page)).toBe(shown);

    // Asked afresh it is a guess again, and stays where it is until there is an answer.
    page = await change(page, id, { afresh: true });
    expect(names(page)).toBe(shown);
    expect(named(page, "E4").against).toHaveLength(3);
    page = await change(page, id, { before: named(page, "E1").id });
    expect(names(page)).toBe("E4 E1 E2 E3");
    expect(named(page, "E4").against).toEqual([]);
  });

  it("moves up or down from what it was, and forgets what was answered before", async () => {
    const list = await ranking("Changed my mind", "F1:liked F2:liked F3:liked F4:liked F5:liked");
    const made = place("F6");
    let page = await put(list, { thingId: made.id, newThings: [made], found: { reaction: "liked" } });
    const id = named(page, "F6").id;
    for (const [other, was] of [["F3", "worse"], ["F4", "worse"], ["F5", "better"]] as const) page = await change(page, id, { compared: { with: named(page, other).id, was } });
    expect(names(page)).toBe("F1 F2 F3 F4 F6 F5");
    // Better than the one above it after all. That is one up, and maybe more: the old answers would not let it.
    page = await change(page, id, { afresh: true, compared: { with: named(page, "F4").id, was: "better" } });
    expect(names(page)).toBe("F1 F2 F3 F6 F4 F5");
    expect(againstOf(page, "F6")).toEqual(["F2", "F1", "F3"]);
    page = await change(page, id, { compared: { with: named(page, "F2").id, was: "worse" } });
    expect(names(page)).toBe("F1 F2 F6 F3 F4 F5");
    page = await change(page, id, { compared: { with: named(page, "F3").id, was: "worse" } });
    expect(names(page)).toBe("F1 F2 F3 F6 F4 F5");
    expect(named(page, "F6").against).toEqual([]);
    // And down again, where one place is all there is.
    page = await change(page, id, { afresh: true, compared: { with: named(page, "F5").id, was: "worse" } });
    expect(names(page)).toBe("F1 F2 F3 F4 F5 F6");
    expect(named(page, "F6").against).toEqual([]);
  });

  it("goes by how you found it the last time you were there", async () => {
    const list = await ranking("Last time", "G1:loved G2:liked G3:fine");
    const made = place("G4");
    await visit(made, { reaction: "loved" });
    await visit(made, { reaction: "fine" });
    let page = await put(list, { thingId: made.id });
    expect(named(page, "G4").reaction).toBe("fine");
    // Nobody asked for a place yet.
    expect(names(page)).toBe("G1 G2 G3 G4");
    page = await change(page, named(page, "G4").id, { afresh: true });
    expect(againstOf(page, "G4")).toEqual(["G3"]);
  });

  it("is only worked out on a list that is ranked", async () => {
    const plain = await newList({ name: "Plain", suggests: RESTAURANTS.suggests });
    const [one, two] = [place("H1"), place("H2")];
    await put(plain, { thingId: one.id, newThings: [one] });
    const page = await put(plain, { thingId: two.id, newThings: [two], found: { reaction: "liked" } });
    expect(names(page)).toBe("H2 H1");
    expect(page.items.every(({ against }) => against.length === 0)).toBe(true);
    const item = named(page, "H1").id;
    expect((await send("PATCH", `/api/lists/${plain.id}/items/${item}`, { compared: { with: named(page, "H2").id, was: "better" } })).status).toBe(409);
    // Things still to do can have an order, but there is nothing to say about them yet.
    const todo = await newList({ name: "To do in order", ...RESTAURANTS, ticksOff: true });
    const there = await put(todo, { thingId: one.id, found: { reaction: "liked" } });
    expect(there.items).toHaveLength(1);
    expect((await send("PATCH", `/api/lists/${todo.id}/items/${named(there, "H1").id}`, { found: { reaction: "liked" } })).status).toBe(409);
  });

  it("refuses what cannot be compared", async () => {
    const list = await ranking("Refused", "I1:liked I2:liked");
    const other = await ranking("Elsewhere", "J1:liked");
    const id = named(list, "I1").id;
    const patch = (body: unknown, as = cookie) => send("PATCH", `/api/lists/${list.id}/items/${id}`, body, as);
    expect((await patch({ compared: { with: id, was: "better" } })).status).toBe(409);
    expect((await patch({ compared: { with: named(other, "J1").id, was: "better" } })).status).toBe(409);
    expect((await patch({ compared: { with: named(list, "I2").id, was: "nicer" } })).status).toBe(400);
    expect((await patch({ found: { reaction: "meh" } })).status).toBe(400);
    expect((await patch({ found: { reaction: "liked", entryId: randomUUID() } })).status).toBe(400);
    expect((await patch({ keep: true }, otherCookie)).status).toBe(404);
    expect(names(await open(list))).toBe("I1 I2");
  });

  it("is found again from the answers when something comes back on the list", async () => {
    const list = await ranking("Back again", "K1:liked K2:liked K3:liked");
    const made = place("K4");
    let page = await put(list, { thingId: made.id, newThings: [made], found: { reaction: "liked" } });
    page = await change(page, named(page, "K4").id, { compared: { with: named(page, "K1").id, was: "better" } });
    expect(names(page)).toBe("K4 K1 K2 K3");
    await send("DELETE", `/api/lists/${list.id}/items/${named(page, "K4").id}`);
    page = await put(list, { thingId: made.id, found: { reaction: "liked" } });
    expect(names(page)).toBe("K4 K1 K2 K3");
    expect(named(page, "K4").against).toEqual([]);
  });

  it("shows on its own page, with whether it is a guess", async () => {
    const list = await ranking("Own page", "L1:liked L2:liked L3:liked");
    const made = place("L4");
    const page = await put(list, { thingId: made.id, newThings: [made], found: { reaction: "liked" } });
    const its = async (id: string) => (await ok<ThingPageDTO>(ctx.get(`/api/things/${id}`, { cookie }))).lists[0];
    expect(await its(made.id)).toMatchObject({ name: "Own page", rank: 2, provisional: true });
    expect(await its(named(page, "L1").thing.id)).toMatchObject({ rank: 1, provisional: false });
  });
});

describe("the four taps for something new", () => {
  it("give a place among fifteen exactly, and among a hundred nearly", async () => {
    for (const [name, size, most] of [["Fifteen", 15, 0], ["Hundred", 100, 7]] as const) {
      const list = await newList({ name, ...RESTAURANTS });
      const all = Array.from({ length: size }, (_, at) => place(`${name}${at + 1}`));
      await ctx.db.execute(sql`insert into things (id, owner_id, kind, name, data)
        select t.id, u.id, 'place', t.name, '{"category":"restaurant"}' from json_to_recordset(${JSON.stringify(all)}::json) as t(id uuid, name text), "user" u where u.email = ${OWNER}`);
      await ctx.db.execute(sql`insert into list_items (list_id, thing_id, position, reaction)
        select ${list.id}, t.id, t.at, 'loved' from json_to_recordset(${JSON.stringify(all.map(({ id }, at) => ({ id, at: at + 1 })))}::json) as t(id uuid, at int)`);

      const right = Math.round(size * 0.3);
      const made = place(`${name} new`);
      const id = randomUUID();
      let page = await put(list, { thingId: made.id, newThings: [made], found: { reaction: "loved" } }, id);
      for (let taps = 1; taps < (size === 15 ? 5 : 4); taps++) {
        const [other] = named(page, made.name).against;
        if (!other) break;
        const its = Number(page.items.find((item) => item.id === other)?.thing.name.slice(name.length));
        page = await change(page, id, { compared: { with: other, was: its <= right ? "worse" : "better" } });
      }
      const at = page.items.findIndex((item) => item.id === id);
      expect(Math.abs(at - right), `${name}: at ${at}, wanted ${right}`).toBeLessThanOrEqual(most);
      expect(named(page, made.name).against.length === 0).toBe(size === 15);
      expect(named(page, made.name).against.length).toBeLessThanOrEqual(4);
    }
  });
});

describe("questions about rankings on a day", () => {
  it("offer something new for the lists it fits, until it is on them or left out", async () => {
    const list = await newList({ name: "Best restaurants", ...RESTAURANTS });
    const cafes = await newList({ name: "Best cafes", ranked: true, suggests: { kind: "place", category: "cafe" } });
    await newList({ name: "Best of all places", ranked: true, suggests: { kind: "place" } });
    await newList({ name: "Restaurants, unranked", suggests: RESTAURANTS.suggests });
    await newList({ name: "Restaurants to rank and try", ...RESTAURANTS, ticksOff: true });
    const made = place("Tofu House");
    const { date, entry } = await visit(made);
    const [offer] = (await day(date)).ranks.filter(({ list: { id } }) => id === list.id);
    expect(offer).toMatchObject({ why: "new", thing: { id: made.id, name: "Tofu House" }, itemId: null, entryId: entry.id, reaction: null });
    expect(asks(await day(date))).not.toContain("new Tofu House on Best cafes");
    expect((await day(date)).ranks.every(({ list: { name } }) => !["Best of all places", "Restaurants, unranked", "Restaurants to rank and try"].includes(name))).toBe(true);

    // The answer goes with the entry as well, which then says how it was.
    const id = randomUUID();
    await put(list, { thingId: made.id, found: { reaction: "loved", entryId: entry.id } }, id);
    const after = await day(date);
    expect(after.entries[0]?.links[0]?.detail).toEqual({ reaction: "loved" });
    expect(after.ranks.some((one) => one.list.id === list.id)).toBe(false);
    // Said by mistake: the entry is put right along with it.
    await change(list, id, { found: { reaction: "fine", entryId: entry.id } });
    expect((await day(date)).entries[0]?.links[0]?.detail).toEqual({ reaction: "fine" });

    // Not for this list, and never asked again.
    const other = place("Bagel Counter", "cafe");
    const later = await visit(other);
    expect(asks(await day(later.date))).toEqual(["new Bagel Counter on Best cafes"]);
    await ok(send("POST", `/api/lists/${cafes.id}/leave-out`, { thingId: other.id }));
    await ok(send("POST", `/api/lists/${cafes.id}/leave-out`, { thingId: other.id }));
    expect(asks(await day(later.date))).toEqual([]);
    expect(asks(await day((await visit(other)).date))).toEqual([]);
    expect((await send("POST", `/api/lists/${cafes.id}/leave-out`, { thingId: other.id }, otherCookie)).status).toBe(404);
    expect((await send("POST", `/api/lists/${cafes.id}/leave-out`, {})).status).toBe(400);
  });

  it("do not ask about home, about what was only begun, or about a place of no known kind where nothing was eaten", async () => {
    await newList({ name: "Best shows and films", ranked: true, suggests: { kind: "work", medium: "movie" } });
    await newList({ name: "Best books", ranked: true, suggests: { kind: "work", medium: "book" } });
    const works = (["movie", "tv", "book"] as const).map((medium): NewThing => ({ id: randomUUID(), kind: "work", name: `A ${medium}`, data: { medium } }));
    const [film, show, book] = works as [NewThing, NewThing, NewThing];
    const date = aDay();
    await saveEntry({
      date,
      title: "On the couch",
      newThings: works,
      links: [
        { thingId: film.id, role: "watched", detail: { reaction: "liked" } },
        { thingId: show.id, role: "watched", detail: { episodes: "3" } },
        { thingId: book.id, role: "read", detail: { progress: "started" } },
      ],
    });
    const { ranks } = await day(date);
    expect(ranks).toMatchObject([{ why: "new", thing: { name: "A movie" }, reaction: "liked" }]);
    const end = await saveEntry({ date: aDay(), title: "Done", links: [{ thingId: show.id, role: "watched", detail: { progress: "finished" } }, { thingId: book.id, role: "read", detail: {} }] });
    expect(asks(await day(end.date))).toEqual(["new A book on Best books", "new A tv on Best shows and films"]);

    const list = await newList({ name: "Best eating", ...RESTAURANTS });
    const forIt = async (date: string) => (await day(date)).ranks.filter((offer) => offer.list.id === list.id).map(({ thing }) => thing.name);
    const home: NewThing = { ...place("Our kitchen"), data: { category: "restaurant", routine: true } };
    expect(await forIt((await visit(home)).date)).toEqual([]);
    const unknown = place("Some corner", "");
    expect(await forIt((await visit(unknown)).date)).toEqual([]);
    const dish: NewThing = { id: randomUUID(), kind: "dish", name: "Corner soup", placeId: unknown.id };
    const ate = await visit(unknown, {}, aDay(), {
      newThings: [dish],
      links: [
        { thingId: unknown.id, role: "at" },
        { thingId: dish.id, role: "ate" },
      ],
    });
    expect(await forIt(ate.date)).toEqual(["Some corner"]);
  });

  it("offer only what a list is about when that is a tag or a word", async () => {
    const list = await newList({ name: "Best ramen", ranked: true, suggests: { kind: "dish", tag: "Ramen" } });
    const at = place("Noodle bar");
    const dish = (name: string): NewThing => ({ id: randomUUID(), kind: "dish", name, placeId: at.id });
    const [ramen, tonkotsu, gyoza] = [dish("Spicy ramen"), dish("Tonkotsu"), dish("Gyoza")];
    const date = aDay();
    await saveEntry({
      date,
      title: "Noodles",
      newThings: [at, ramen, tonkotsu, gyoza],
      links: [ramen, tonkotsu, gyoza].map((one) => ({ thingId: one.id, role: "ate" as const })),
    });
    const forIt = async () => (await day(date)).ranks.filter((offer) => offer.list.id === list.id).map(({ thing }) => thing.name);
    expect(await forIt()).toEqual(["Spicy ramen"]);
    await ok(send("PUT", `/api/things/${tonkotsu.id}`, { name: "Tonkotsu", tags: ["ramen"] }));
    expect(await forIt()).toEqual(["Spicy ramen", "Tonkotsu"]);
    expect((await send("PUT", `/api/lists/${randomUUID()}`, { name: "x", suggests: { kind: "dish", tag: "  " } })).status).toBe(400);
  });

  it("ask whether something moves when you did it again", async () => {
    const list = await ranking("Again", "M1:loved M2:liked M3:fine");
    const item = named(list, "M2");
    const { date, entry } = await visit(item.thing, { reaction: "loved" });
    const offers = async (of = date) => (await day(of)).ranks.filter((offer) => offer.list.id === list.id);
    expect(await offers()).toEqual([
      { list: { id: list.id, name: "Again" }, thing: { id: item.thing.id, kind: "place", name: "M2" }, why: "again", itemId: item.id, entryId: entry.id, reaction: "loved" },
    ]);
    // It stays, and that visit is dealt with. The next one asks again.
    await change(list, item.id, { keep: true });
    expect(await offers()).toEqual([]);
    const next = await visit(item.thing);
    expect(await offers(next.date)).toHaveLength(1);
    // Up: better than the one above it. Both were loved now, so there is nothing left to ask.
    const page = await change(list, item.id, { afresh: true, compared: { with: named(list, "M1").id, was: "better" } });
    expect(names(page)).toBe("M2 M1 M3");
    expect(named(page, "M2").against).toEqual([]);
    expect(await offers(next.date)).toEqual([]);
    // One that is there by itself has nowhere to go.
    const alone = await ranking("Alone", "N1:liked");
    expect((await day((await visit(named(alone, "N1").thing)).date)).ranks.filter((offer) => offer.list.id === alone.id)).toEqual([]);
  });

  it("belong to one person", async () => {
    await newList({ name: "Theirs", ...RESTAURANTS }, otherCookie);
    const { date } = await visit(place("Mine only"));
    expect((await day(date)).ranks.every(({ list }) => list.name !== "Theirs")).toBe(true);
    expect((await ok<DayDTO>(ctx.get(`/api/days/${date}`, { cookie: otherCookie }))).ranks).toEqual([]);
  });

  it("now and then settle a provisional place, on a day that is about now", async () => {
    const now = new Date().toISOString().slice(0, 10);
    const settle = async (date = now) => (await day(date)).ranks.filter(({ why }) => why === "settle");
    const wait = (hours: number) => ctx.db.execute(sql`update list_items set placed_at = placed_at - make_interval(hours => ${hours})`);
    // Whatever the other tests left as a guess is out of the way.
    await ctx.db.execute(sql`update list_items set provisional = false`);

    const list = await ranking("Tie-breaker", "O1:liked O2:liked O3:liked");
    const [first, second] = [place("O4"), place("O5")];
    let page = await put(list, { thingId: first.id, newThings: [first], found: { reaction: "liked" } });
    await wait(1);
    page = await put(list, { thingId: second.id, newThings: [second], found: { reaction: "liked" } });
    // Not right after you were busy with it.
    expect(await settle()).toEqual([]);
    await wait(13);
    expect(await settle()).toEqual([{ list: { id: list.id, name: "Tie-breaker" }, thing: { id: first.id, kind: "place", name: "O4" }, why: "settle", itemId: named(page, "O4").id, entryId: null, reaction: null }]);
    expect(await settle(aDay())).toEqual([]);
    // Not now: the other one is next, and not on the same evening.
    await change(list, named(page, "O4").id, { later: true });
    expect(await settle()).toEqual([]);
    expect(named(await open(list), "O4").against.length).toBeGreaterThan(0);
    await wait(13);
    expect((await settle()).map(({ thing }) => thing.name)).toEqual(["O5"]);
    // One question a day at most, and none when there is something of the day itself to ask.
    await visit(place("Brand new"), {}, now);
    expect(await settle()).toEqual([]);
  });
});
