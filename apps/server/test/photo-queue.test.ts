import { randomUUID } from "node:crypto";
import { type AboutPhotos, bySet, type DayDTO, type EntryDTO, type ImportReport, type NoteUploadResult, type PhotoGroupDTO, type PhotoHistoryDTO, type PhotoQueueDTO, type ThingDTO } from "@forget-me-not/schema";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Save } from "../src/assist/change.ts";
import { goOver } from "../src/assist/night.ts";
import { asOne } from "../src/assist/withPhotos.ts";
import { createConnect } from "../src/connect/connections.ts";
import { queuePhotos } from "../src/connect/queue.ts";
import { notes } from "../src/db/schema.ts";
import { type FakePhoto, READ_ONLY, startFakeImmich } from "./fake-immich.ts";
import { answer, assistant, at, ctx, day, form, get, holdModel, known, lined, names, other, ownerId, plain, said, send, settings, valueOf, work } from "./note-bench.ts";

/** Old photos to write a few words about: which come up, and what becomes of what you write. */

const immich = await startFakeImmich();
settings.IMMICH_URL = immich.url;
immich.keys.set("with-albums", [...READ_ONLY, "album.read"]);
immich.state.userName = "Pat Tester";
afterAll(() => immich.close());

const GRANDMA = { id: randomUUID(), name: "Grandma" };
const SAM = { id: randomUUID(), name: "Sam Okafor" };
const PAT = { id: randomUUID(), name: "Pat" };
type Spot = [number, number];
const place = (name: string, state: string, spot: Spot) => (people: FakePhoto["people"] = []): Partial<FakePhoto> => ({ town: [name, state], spot, people });
const austin = place("Austin", "Texas", [30.2672, -97.7431]);
const joes = place("Chicago", "Illinois", [41.88, -87.63]);
const denver = place("Denver", "Colorado", [39.7392, -104.9903]);
const after = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

// At home in Austin through 2018 and 2019, with Grandma there once.
for (let n = 0; n < 50; n++) immich.add(`${after("2018-01-03", n * 14)}T12:00:00`, austin());
const [cake, candles] = [immich.add("2018-05-13T18:00:00", austin([GRANDMA, PAT])), immich.add("2018-05-13T18:05:00", austin())];
// Three days in Chicago, with an album of the first two.
const trip = ["10", "11", "12"].flatMap((date) => ["10:00", "14:00", "19:00"].map((time) => immich.add(`2018-08-${date}T${time}:00`, joes(date === "11" ? [SAM, GRANDMA, PAT] : []))));
immich.addAlbum("Chicago, 2018", trip.slice(0, 5));
// This morning, which is on the page of today.
immich.add(`${new Date().toISOString().slice(0, 10)}T05:00:00`, { ...austin([GRANDMA]), offset: 0 });
// Two days in Denver.
for (const date of ["2019-03-02", "2019-03-03"]) for (const time of ["10:00", "14:00", "19:00"]) immich.add(`${date}T${time}:00`, denver([GRANDMA]));

const queue = () => get<PhotoQueueDTO>("/api/photo-groups");
/** Looks through the photos and waits until that is done. */
async function look(again = true): Promise<PhotoQueueDTO> {
  await send("POST", "/api/photo-groups", { again });
  await vi.waitFor(async () => expect((await get<PhotoHistoryDTO>("/api/imports/photos")).state).toBe("ready"));
  return queue();
}
/** Writes about a group and waits until it was read. What is left out goes on the entry the way the page offers it. */
async function tell(group: PhotoGroupDTO, text: string | null, about: Partial<AboutPhotos> = {}): Promise<EntryDTO> {
  const photos: AboutPhotos = {
    group: group.id,
    people: group.people.map(({ immichId }) => immichId),
    newPeople: group.people.filter(({ person }) => !person).map(({ immichId }) => immichId),
    where: group.where.filter(({ on }) => on).map(({ key }) => key),
    tags: group.tag?.on ? [group.tag.name] : [],
    ...about,
  };
  const { note } = await send<NoteUploadResult>("PUT", `/api/notes/${randomUUID()}`, { capturedAt: new Date().toISOString(), timezone: "America/Chicago", day: group.date, text, photos }, 201);
  await ctx.settled();
  const entry = (await day(group.date)).entries.find(({ sources }) => sources.notes.some(({ id }) => id === note.id));
  if (!entry) throw new Error("the note is in no entry");
  return entry;
}
const dates = ({ groups }: PhotoQueueDTO) => groups.map(({ date }) => date);
const change = (group: PhotoGroupDTO | undefined, state: "skipped" | "later" | "waiting", all = false) => send<PhotoQueueDTO>("PUT", `/api/photo-groups/${group?.id}`, { state, all });
const first = async (date?: string): Promise<PhotoGroupDTO> => {
  const { groups } = await queue();
  const group = date ? groups.find((one) => one.date === date) : groups[0];
  if (!group) throw new Error(`nothing of ${date} is waiting`);
  return group;
};
/** Everything comes up again, as if nobody had written or skipped anything. */
async function startOver(key = "with-albums"): Promise<PhotoQueueDTO> {
  await ctx.pool.query("delete from photo_groups");
  await ctx.pool.query("delete from entries where day < '2019-05-01'");
  await ctx.pool.query("delete from thing_ids");
  await ctx.pool.query("update connector_accounts set data = data - 'leaveOut'");
  await ctx.pool.query("delete from list_items");
  await ctx.pool.query("delete from tagging_values");
  await ctx.pool.query("delete from things where not exists (select 1 from entry_links where thing_id = things.id)");
  await send("PUT", "/api/connections/immich", { key });
  return look();
}

describe("old photos to write about", () => {
  it("wait until your photos were looked through", async () => {
    expect(await queue()).toMatchObject({ state: "unconnected", groups: [] });
    await send("PUT", "/api/connections/immich", { key: "with-albums" });
    expect(await queue()).toMatchObject({ state: "idle", groups: [], left: 0 });
    const found = await look();
    expect(found).toMatchObject({ state: "ready", problem: null, left: 6, albums: true });
    // The album first, with the last day of the trip that is not in it, and then the other trip.
    expect(dates(found)).toEqual(["2018-08-10", "2018-08-11", "2018-08-12"]);

    // A look that is asked for again within the day reads nothing.
    const asked = immich.seen.length;
    await look(false);
    expect(immich.seen).toHaveLength(asked);
  });

  it("say when, where and with whom", async () => {
    const [, second] = (await startOver()).groups;
    expect(second).toMatchObject({
      from: "2018-08-11T10:00:00",
      to: "2018-08-11T19:00:00",
      album: "Chicago, 2018",
      part: { at: 2, of: 3 },
      // A comma would make two tags of it.
      tag: { name: "Chicago 2018", on: false },
      count: { photos: 3, videos: 0 },
      logged: [],
    });
    expect(second?.where).toEqual([
      { key: "Chicago, Illinois, United States", name: "Chicago, Illinois", on: true },
      { key: `place:${known["Joe's Diner"]}`, name: "Joe's Diner", on: true },
    ]);
    // Pat is you.
    expect(second?.people).toEqual([
      { immichId: GRANDMA.id, name: "Grandma", person: null, candidates: [] },
      { immichId: SAM.id, name: "Sam Okafor", person: null, candidates: [{ id: known["Sam Okafor"], kind: "person", name: "Sam Okafor" }] },
    ]);
    expect(second?.photos.map(({ id }) => id)).toEqual(trip.slice(3, 6).map(({ id }) => id));
    expect(second?.lead).toBe(trip[3]?.id);

    // Whom you leave out is asked about no more, here or in the groups to come.
    await send("PUT", `/api/photo-people/${GRANDMA.id}`, { leaveOut: true });
    const { groups } = await change(second, "later");
    expect(groups.flatMap(({ people }) => people.map(({ name }) => name))).toEqual([]);
    expect((await change(second, "waiting")).groups[1]?.people.map(({ name }) => name)).toEqual(["Sam Okafor"]);
  });

  it("offer the places around, and pick none when there are several", async () => {
    await startOver();
    const near = async (name: string, latitude: number, more: object = {}) => {
      const id = randomUUID();
      const thing = { id, kind: "place", name, data: { latitude, longitude: -87.63, ...more } };
      await send("PUT", `/api/entries/${randomUUID()}`, { date: "2019-06-01", title: name, newThings: [thing], links: [{ role: "at", thingId: id }] }, 201);
    };
    // Home and work are no answer to where you were.
    await near("The office", 41.8801, { routine: true });
    const where = async () => (await first("2018-08-11")).where.map(({ name, on }) => `${name}${on ? " on" : ""}`);
    expect(await where()).toEqual(["Chicago, Illinois on", "Joe's Diner on"]);
    await near("Blue Door", 41.8802);
    expect(await where()).toEqual(["Chicago, Illinois on", "Joe's Diner", "Blue Door"]);
    await ctx.pool.query("delete from entries where day = '2019-06-01'");
  });

  it("become an entry of that day with your words, the photos, who and where", async () => {
    await startOver();
    const group = await first("2018-08-11");
    await send("PUT", `/api/photo-people/${SAM.id}`, { personId: known["Sam Okafor"] });
    const entry = await tell(await first("2018-08-11"), "The day the boat broke down", { tags: ["Chicago 2018"] });
    // The assistant added nothing: the words are yours, and so is what you picked next to the photos.
    expect(entry).toMatchObject({ date: "2018-08-11", title: "The day the boat broke down", body: null, tags: ["Chicago 2018"], filledIn: false });
    expect(said(entry)).toEqual(["with Grandma in_person", "with Sam Okafor in_person", "at Joe's Diner", "at Chicago"]);
    expect(entry.sources.photos.map(({ id }) => id)).toEqual(trip.slice(3, 6).map(({ id }) => id));

    // It is done, whoever was new is known by now, and the tag is on for the rest of the album.
    const { groups, left } = await queue();
    expect(groups.map(({ id }) => id)).not.toContain(group.id);
    expect(left).toBe(5);
    expect(groups[0]).toMatchObject({ date: "2018-08-10", part: { at: 1, of: 3 }, tag: { on: true } });
    const denverGroup = groups.find(({ date }) => date === "2019-03-02");
    expect(denverGroup?.people).toMatchObject([{ name: "Grandma", person: { name: "Grandma" } }]);
    // The town is a town, so that nobody is asked later what sort of place it is.
    const town = (await get<ThingDTO[]>("/api/things")).find(({ name }) => name === "Chicago");
    expect(town?.data).toEqual({ category: "city", region: "Illinois", country: "United States", latitude: 41.88, longitude: -87.63 });

    // Looked through again, it does not come back.
    expect(dates(await look())).toEqual(["2018-08-10", "2018-08-12", "2019-03-02"]);
  });

  it("go with what your words say", async () => {
    await startOver();
    const group = await first("2018-08-11");
    await send("PUT", `/api/photo-people/${SAM.id}`, { personId: known["Sam Okafor"] });
    lined.notes.set("Lunch with Sam", [
      form("Lunch with Sam", { people: ["Sam"], place: at("Blue Fern"), ate: plain("pancakes") }),
      form("Watched Heat with Dana", { people: ["Dana"], works: [work("Heat", "movie")] }),
    ]);
    lined.tags.set("Lunch with Sam", ["travel"]);
    const text = "Lunch with Sam at Blue Fern, pancakes the size of plates.\nWatched Heat with Dana that night, she had flown in for it.";
    const entry = await tell(await first("2018-08-11"), text, { people: [SAM.id], newPeople: [] });
    // Two things happened, and it is one entry, since the photos are about both. There are two Sams, and only one of them is in the photos.
    expect((await day(group.date)).entries).toHaveLength(1);
    expect(entry).toMatchObject({ title: null, body: text, filledIn: true });
    expect(entry.tags).toEqual(["travel"]);
    expect(said(entry)).toEqual(["with Sam Okafor in_person", "with Dana Whitfield in_person", "at Blue Fern", "at Chicago", "ate Pancakes", "watched Heat"]);
    // You were there, so it does not ask how, or with whom, or how anything was. Only who "Dana" is, once.
    const { asked } = await day(group.date);
    expect(asked.map(({ text }) => text)).toEqual(['Is "Dana" Dana Whitfield?']);
    await answer(asked[0], known["Dana Whitfield"] ?? "");
    // Seen to once more like a note from before that was asked, it is the same, and the photos still say who "Sam" is.
    lined.named.set("Lunch with Sam", { people: ["Sam", "Dana"] });
    await ctx.db.update(notes).set({ namedVersion: 0 }).where(eq(notes.day, group.date));
    await ctx.settled();
    expect(await day(group.date)).toMatchObject({ asked: [], entries: [{ links: entry.links }] });
    // The words name another place than the one that is near.
    expect(entry.links.map(({ thing }) => thing.name)).not.toContain("Joe's Diner");
    // And that place learned where it is.
    const fern = (await get<ThingDTO[]>("/api/things")).find(({ name }) => name === "Blue Fern");
    expect(fern?.data).toEqual({ latitude: 41.88, longitude: -87.63 });
  });

  it("keep each present by itself when what your words say of them is one entry", async () => {
    await startOver();
    const group = await first("2018-08-11");
    lined.notes.set("Leah got her telescope", [form("Leah's telescope", { people: ["Leah"], how: "in_person" }), form("Dad's watch")]);
    lined.tags.set("Leah got her telescope", ["gift"]);
    lined.details.set("Leah got her telescope", { "What it is": ["telescope", "watch"], From: ["me", "Mom"], To: ["Leah", "Dad"] });
    lined.each.set("Leah got her telescope", [["Leah got her telescope from me", { From: ["me"], To: ["Leah"] }], ["Dad his watch from Mom", { From: ["Mom"], To: ["Dad"] }]]);
    const entry = await tell(group, "Leah got her telescope from me and Dad his watch from Mom", { newPeople: [], people: [] });
    expect(bySet(entry.tagValues).map((its) => its.map(({ name, thing, words }) => `${name}: ${thing?.name ?? words}`))).toEqual([["What it is: telescope", "From: me", "To: Leah"], ["What it is: watch", "From: Mom", "To: Dad"]]);
  });

  it("keep each thing by itself when several parts of a note tell of one, and one that two of them tell of is one", () => {
    const part = (title: string, ...said: [detail: string, words: string, set?: number][]): Save => ({ date: "2018-08-11", title, body: null, tags: ["boats"], links: [], newThings: [], mediaIds: [], noteIds: [], photoPeople: [], status: "confirmed", tagValues: said.map(([detail, words, set]) => ({ tag: "boats", detail, words, ...(set === undefined ? {} : { set }) })) });
    const { tagValues = [], tags, body } = asOne([part("Out on the canoe", ["Boat", "canoe"], ["With", "Dana"]), part("Then the raft", ["Boat", "raft"], ["With", "Sam"], ["Boat", "tube", 1]), part("The canoe again", ["Boat", "canoe"], ["With", "Dana"])], "Out on the canoe, then the raft");
    expect(tagValues.map(({ detail, words, set }) => `${set} ${detail}: ${words}`)).toEqual(["0 Boat: canoe", "0 With: Dana", "1 Boat: raft", "1 With: Sam", "2 Boat: tube"]);
    expect([tags, body]).toEqual([["boats"], null]);
  });

  it("keep who and where, however often the words change", async () => {
    await startOver();
    const entry = await tell(await first("2018-08-11"), "The day the boat broke down", { newPeople: [GRANDMA.id], people: [GRANDMA.id], tags: ["Chicago 2018"] });
    const both = ["with Grandma in_person", "at Joe's Diner", "at Chicago"];
    expect(said(entry)).toEqual(both);
    const noteId = entry.sources.notes[0]?.id;
    const now = async () => (await day("2018-08-11")).entries;

    const open = holdModel();
    await send("PATCH", `/api/notes/${noteId}`, { text: "Rained all day" });
    expect(said((await now())[0])).toEqual(both);
    open();
    await ctx.settled();
    expect(await now()).toMatchObject([{ id: entry.id, title: "Rained all day", tags: ["Chicago 2018"] }]);
    expect(said((await now())[0])).toEqual(both);
    expect((await now())[0]?.sources.photos).toHaveLength(3);

    // Just your words is about what the assistant made of them. The photos were your doing.
    await send("POST", `/api/notes/${noteId}/own-words`);
    expect(said((await now())[0])).toEqual(both);
    expect((await now())[0]?.sources.photos).toHaveLength(3);

    // A tag that was taken off stays off.
    const [entryNow] = await now();
    await send("POST", `/api/entries/${entryNow?.id}/tags/off`, { tag: "Chicago 2018" });
    await send("POST", `/api/notes/${noteId}/read`);
    await ctx.settled();
    expect((await now())[0]?.tags).toEqual([]);

    // Taken out of the log and put back, it is all there again.
    await send("PATCH", `/api/notes/${noteId}`, { status: "dismissed" });
    expect(await now()).toEqual([]);
    expect((await queue()).groups.map(({ date }) => date)).not.toContain("2018-08-11");
    await send("PATCH", `/api/notes/${noteId}`, { status: "inbox" });
    expect(said((await now())[0])).toEqual(both);
  });

  it("need no words", async () => {
    await startOver();
    const entry = await tell(await first("2018-08-11"), null);
    expect(entry).toMatchObject({ title: null, body: null, filledIn: false });
    expect(said(entry)).toEqual(["with Grandma in_person", "with Sam Okafor in_person", "at Joe's Diner", "at Chicago"]);
    // Someone new with a name that is there already is asked about before, so this is another Sam Okafor.
    expect((await names()).filter((name) => name === "Sam Okafor")).toHaveLength(2);
  });

  it("stay an entry when the note only wants something on a list", async () => {
    await startOver();
    lined.lists.set("Add Dune", [{ name: "Dune", list: "To read", kind: "work", workMedium: "book" }]);
    const entry = await tell(await first("2018-08-10"), "Add Dune to my to read list");
    expect(entry.sources.photos).toHaveLength(3);
    expect(said(entry)).toContain("at Chicago");

    // Nor does it go once a question about a list is answered.
    lined.newLists.set("places for", { name: "Places for the next trip", items: [], holds: "places" });
    const { id } = await tell(await first("2018-08-12"), "We should make a list of places for the next trip");
    const { asked } = await day("2018-08-12");
    expect(asked).toMatchObject([{ kind: "list" }]);
    await answer(asked[0], valueOf(asked[0], "Yes"));
    expect((await day("2018-08-12")).entries).toMatchObject([{ id }]);
  });

  it("are left out, or left for later, one or all that go together", async () => {
    const [one, two, three] = (await startOver()).groups;
    // Later goes behind everything else.
    expect(dates(await change(one, "later"))).toEqual(["2018-08-11", "2018-08-12", "2019-03-02"]);
    expect(dates(await change(one, "waiting"))[0]).toBe("2018-08-10");
    const later = await change(one, "later", true);
    expect(dates(later)).toEqual(["2019-03-02", "2019-03-03", "2018-05-13"]);
    expect(later.left).toBe(6);
    // The page does not come up with those by itself.
    expect(later.groups.map(({ later: off }) => off)).toEqual([false, false, false]);
    for (const group of later.groups) await change(group, "later");
    expect((await queue()).groups.map(({ date, later: off }) => [date, off])).toEqual([["2018-08-10", true], ["2018-08-11", true], ["2018-08-12", true]]);
    // Half a day on they are back where they were.
    await ctx.pool.query("update photo_groups set later_at = later_at - interval '13 hours'");
    expect(dates(await queue())[0]).toBe("2018-08-10");

    const skipped = await change(two, "skipped");
    expect(dates(skipped)).toEqual(["2018-08-10", "2018-08-12", "2019-03-02"]);
    expect(skipped.left).toBe(5);
    // Taking back "all of it" does not bring back what was left out before that.
    expect((await change(three, "skipped", true)).left).toBe(3);
    const back = await change(three, "waiting", true);
    expect(dates(back)).toEqual(["2018-08-10", "2018-08-12", "2019-03-02"]);
    expect(dates(await change(two, "waiting"))).toEqual(["2018-08-10", "2018-08-11", "2018-08-12"]);
    // First just this one, and then all of them after all: one step back brings back both.
    await change(two, "skipped");
    expect((await change(two, "skipped", true)).left).toBe(3);
    expect((await change(two, "waiting", true)).left).toBe(6);

    // What was left out does not come up again, and what was left for later still is.
    await change(two, "skipped");
    await change(one, "later");
    expect(dates(await look())).toEqual(["2018-08-12", "2019-03-02", "2019-03-03"]);
    // Nobody else can do any of that.
    await send("PUT", `/api/photo-groups/${three?.id}`, { state: "skipped" }, 200, other);
    expect(dates(await queue())[0]).toBe("2018-08-12");
    await send("PUT", `/api/photo-groups/${three?.id}`, { state: "gone" }, 400);
  });

  it("keep their place on a page while they are looked through again", async () => {
    const before = await startOver();
    await ctx.pool.query("update photo_groups set photo_ids = photo_ids[1:2], town = null where day = '2018-08-10'");
    const again = await look();
    expect(again.groups.map(({ id }) => id)).toEqual(before.groups.map(({ id }) => id));
    // With what is known by now.
    expect(again.groups[0]).toMatchObject({ count: { photos: 3 }, where: [{ name: "Chicago, Illinois" }, { name: "Joe's Diner" }] });
  });

  it("take the place of what the photo import brought in without words", async () => {
    await startOver();
    const { found } = await get<PhotoHistoryDTO>("/api/imports/photos");
    const choices = { from: 2018, people: [GRANDMA.id, SAM.id], towns: found?.towns.map(({ key }) => key) ?? [], places: [] };
    const decisions = { [`person:${SAM.id}`]: known["Sam Okafor"] };
    const report = await send<ImportReport>("PUT", `/api/imports/${randomUUID()}`, { format: "immich", choices, decisions });
    expect(report).toMatchObject({ ok: true, inserted: { entries: 6 } });
    const its = async (date: string) => (await day(date)).entries;
    expect((await its("2018-08-11")).map((entry) => said(entry).sort())).toEqual([["at Chicago", "with Grandma in_person", "with Sam Okafor in_person"]]);

    // They still wait for words, and the people and the town are the ones that came in.
    const group = await first("2018-08-11");
    expect(group.people.map(({ person }) => person?.name)).toEqual(["Grandma", "Sam Okafor"]);
    expect(group.logged).toEqual([]);
    const towns = async () => (await names()).filter((name) => name === "Chicago");
    expect(await towns()).toHaveLength(1);
    // By then it may be part of a trip.
    await send("POST", "/api/tags/Lake%20trip/entries", { entries: (await its("2018-08-11")).map(({ id }) => id), on: true });
    const { id, tags, sources } = await tell(group, "The day the boat broke down", { people: [SAM.id], tags: ["Chicago, 2018"] });
    expect(tags).toEqual(["Chicago, 2018", "Lake trip"]);
    // Whom you take off was not there after all.
    expect((await its("2018-08-11")).map(said)).toEqual([["with Sam Okafor in_person", "at Joe's Diner", "at Chicago"]]);
    // It stays part of that when the words change, under the name it has by then.
    await send("PUT", "/api/tags/lake%20trip", { name: "Lake Michigan" });
    await send("PATCH", `/api/notes/${sources.notes[0]?.id}`, { text: "The day the boat broke down again" });
    await ctx.settled();
    expect(await its("2018-08-11")).toMatchObject([{ id, title: "The day the boat broke down again", tags: ["Chicago, 2018", "Lake Michigan"] }]);
    await send("DELETE", "/api/tags/lake%20michigan");
    await send("POST", `/api/notes/${sources.notes[0]?.id}/read`);
    await ctx.settled();
    expect(await its("2018-08-11")).toMatchObject([{ id, tags: ["Chicago, 2018"] }]);
    expect(await towns()).toHaveLength(1);

    // One with a tag that says more about it is an answer already, and stays the way it is.
    const [told] = await its("2018-08-12");
    await ctx.pool.query("insert into tags (owner_id, name) values ($1, 'boat')", [ownerId]);
    await ctx.pool.query("insert into tag_details (tag_id, name, kind, position) select id, 'Which one', 'words', 0 from tags where name = 'boat'");
    await ctx.pool.query("insert into taggings (tag_id, target_type, target_id) select id, 'entry', $1 from tags where name = 'boat'", [told?.id]);
    await ctx.pool.query("insert into tagging_values (tag_id, target_type, target_id, detail_id, position, words) select tag_id, 'entry', $1, id, 0, 'the red one' from tag_details where name = 'Which one'", [told?.id]);
    await tell(await first("2018-08-12"), "Still on the boat");
    expect((await its("2018-08-12")).map(({ title, tagValues }) => [title, tagValues.map(({ words }) => words)])).toEqual([[null, ["the red one"]], ["Still on the boat", []]]);

    // One that says more than these photos do keeps that.
    const [entry] = await its("2019-03-02");
    await ctx.pool.query("insert into entry_links (entry_id, thing_id, role, detail) values ($1, $2, 'with', '{\"medium\": \"in_person\"}')", [entry?.id, known["Dana Whitfield"]]);
    await tell(await first("2019-03-02"), "Snow up to the windows");
    const left = await its("2019-03-02");
    expect(left.map(({ title }) => title)).toEqual([null, "Snow up to the windows"]);
    expect(left.map(({ sources }) => sources.photos.length)).toEqual([0, 3]);
  });

  it("are not asked about once an entry with words has them", async () => {
    await startOver();
    const ref = ({ id, local }: FakePhoto) => ({ id, kind: "photo", takenAt: `${local}.000Z`, latitude: null, longitude: null });
    const entryId = randomUUID();
    await send("PUT", `/api/entries/${entryId}`, { date: "2018-08-10", title: "Got in late", photos: trip.slice(0, 2).map(ref) }, 201);
    expect(dates(await queue())).toEqual(["2018-08-11", "2018-08-12", "2019-03-02"]);
    expect(dates(await look())).toEqual(["2018-08-11", "2018-08-12", "2019-03-02"]);
    // Something else that is known of a day is shown with it.
    await send("PUT", `/api/entries/${randomUUID()}`, { date: "2018-08-11", body: "Long walk along the lake, all the way up to the beach at Montrose and back" }, 201);
    expect((await first("2018-08-11")).logged).toMatchObject([{ title: "Long walk along the lake, all the way up to the beach at…" }]);
  });

  it("are claimed once, and no words get lost", async () => {
    await startOver();
    const group = await first("2018-08-10");
    const photos: AboutPhotos = { group: group.id, where: ["Chicago, Illinois, United States"] };
    const id = randomUUID();
    const note = { capturedAt: new Date().toISOString(), timezone: "America/Chicago", day: group.date, text: "Got in late", photos };
    await send("PUT", `/api/notes/${id}`, note, 201);
    await send("PUT", `/api/notes/${id}`, note);
    expect((await day(group.date)).entries).toHaveLength(1);
    // Written about on another device too: a note of that day, without the photos.
    await send("PUT", `/api/notes/${randomUUID()}`, { ...note, text: "It was so late" }, 201);
    const both = [["Got in late", 3], ["It was so late", 0]];
    const now = async () => (await day(group.date)).entries.map(({ title, sources }) => [title, sources.photos.length]);
    expect(await now()).toEqual(both);
    // The run each night does not make one of them.
    await ctx.settled();
    lined.together.set("It was so late", "Got in late");
    expect(await goOver(ctx.db, assistant, ownerId, group.date)).toMatchObject({ joined: 0 });
    expect(await now()).toEqual(both);

    // Somebody else's photos are nothing to them.
    const next = await first("2018-08-11");
    await send("PUT", `/api/notes/${randomUUID()}`, { ...note, day: next.date, photos: { group: next.id, people: [SAM.id], newPeople: [SAM.id] } }, 201, other);
    const theirs = await send<DayDTO>("GET", `/api/days/${next.date}`, undefined, 200, other);
    expect(theirs.entries).toMatchObject([{ title: "Got in late", links: [], sources: { photos: [] } }]);
    expect((await first("2018-08-11")).id).toBe(next.id);
    expect(await send<PhotoQueueDTO>("GET", "/api/photo-groups", undefined, 200, other)).toMatchObject({ state: "unconnected", groups: [] });
  });

  it("do without albums when the key does not show them", async () => {
    const found = await startOver("stand-in-key");
    expect(found.albums).toBe(false);
    // Both are trips then, the latest first.
    expect(found.groups.map(({ date, album, part }) => [date, album, part?.of])).toEqual([["2019-03-02", null, 2], ["2019-03-03", null, 2], ["2018-08-10", null, 3]]);
    // At home it is one group for the evening with Grandma, and none for a photo now and then.
    await change(found.groups[0], "skipped", true);
    await change(found.groups[2], "skipped", true);
    const home = await first();
    expect(home).toMatchObject({ date: "2018-05-13", album: null, part: null, tag: null, where: [], lead: cake.id });
    expect(home.photos.map(({ id }) => id)).toEqual([cake.id, candles.id]);
    expect((await queue()).left).toBe(1);
    await change(home, "skipped");
    expect(await queue()).toMatchObject({ state: "ready", groups: [], left: 0 });
  });

  it("say what is wrong, and go when it is another account", async () => {
    await startOver();
    // It was read with a key that has made way for another one since.
    await queuePhotos(ctx.db, createConnect(ctx.env), ownerId, { userId: randomUUID(), photos: [], albums: [] });
    expect((await queue()).left).toBe(6);

    immich.state.down = true;
    await send("POST", "/api/photo-groups", { again: true });
    // What is there already can still be written about.
    await vi.waitFor(async () => expect((await get<PhotoHistoryDTO>("/api/imports/photos")).state).toBe("problem"));
    expect(await queue()).toMatchObject({ state: "ready", left: 6 });
    await ctx.pool.query("delete from photo_groups");
    expect(await queue()).toMatchObject({ state: "problem", problem: expect.stringContaining("Immich") });
    immich.state.down = false;

    await look();
    await tell(await first(), "Got in late");
    await ctx.pool.query("update connector_accounts set data = jsonb_set(data, '{userId}', '\"someone-else\"')");
    await send("PUT", "/api/connections/immich", { key: "with-albums" });
    expect(await queue()).toMatchObject({ state: "idle", groups: [], left: 0 });
    // What was written stays what it is.
    expect((await day("2018-08-10")).entries[0]?.sources.photos).toHaveLength(3);
  });
});
