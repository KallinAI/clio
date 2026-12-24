import { randomUUID } from "node:crypto";
import type { AskedDTO, EntryDTO, LogDTO, QuestionQueueDTO, ShareLookDTO, ThingDTO, ThingPageDTO } from "@forget-me-not/schema";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { answer, ctx, day, form, get, known, labels, lined, said, send, valueOf, write } from "./note-bench.ts";

/**
 * Whom a name in a note means: the assistant's best guess is on the entry at
 * once, and it asks whether that is right. The log knows Dana Whitfield, Sam
 * Okafor and Sam Reyes before the first note.
 */

/** A note that says who was there, and one that only names somebody. */
const withSome = (date: string, text: string, ...people: string[]) => {
  lined.notes.set(text, [form("", { people, how: "in_person", place: null })]);
  lined.named.set(text, { people });
  return write(date, text);
};
const naming = (date: string, text: string, ...people: string[]) => {
  lined.named.set(text, { people });
  for (const name of people) lined.company.set(name, "only named");
  return write(date, text);
};
/** The answer that names somebody, whether they are the guess or one of the others. */
const pick = (question: AskedDTO | undefined, name: string) => question?.choices.find(({ label }) => label.replace("Yes, ", "") === name)?.value ?? "";
const queue = () => get<QuestionQueueDTO>("/api/questions");
const entryOf = async (date: string, text: string): Promise<EntryDTO | undefined> => (await day(date)).entries.find(({ title, body }) => title === text || body === text);
const askedOn = async (date: string): Promise<AskedDTO[]> => (await day(date)).asked;
const people = async () => (await get<ThingDTO[]>("/api/things?kind=person")).map(({ name }) => name).sort();
const person = async (name: string) => (await get<ThingDTO[]>("/api/things?kind=person")).find((one) => one.name === name);

/** Puts two people of that first name in the log, so that a test has one nobody answered about yet. The second was seen last. */
const twoCalled = async (first: string) => {
  await withSome("2026-01-10", `${first} Alder came by`, `${first} Alder`);
  await withSome("2026-01-11", `${first} Birch came by`, `${first} Birch`);
};

describe("a first name that fits one person", () => {
  it("is them, and asks whether that is right", async () => {
    await naming("2026-03-02", "Mailed Dana the photos", "Dana");
    expect(said(await entryOf("2026-03-02", "Mailed Dana the photos"))).toEqual(["mentioned Dana Whitfield"]);
    const [question, ...more] = await askedOn("2026-03-02");
    expect(more).toEqual([]);
    expect(question).toMatchObject({ kind: "which", text: `Is "Dana" Dana Whitfield?`, typed: true });
    expect(labels(question)).toEqual(["Yes, Dana Whitfield", "Someone new", 'Leave out "Dana" from now on']);
    await answer(question, valueOf(question, "Yes"));
    expect(await askedOn("2026-03-02")).toEqual([]);
    expect(said(await entryOf("2026-03-02", "Mailed Dana the photos"))).toEqual(["mentioned Dana Whitfield"]);
  });

  it("is not asked again once you said yes", async () => {
    await withSome("2026-03-03", "Breakfast with Dana before work", "Dana");
    expect(said(await entryOf("2026-03-03", "Breakfast with Dana before work"))).toEqual(["with Dana Whitfield in_person"]);
    expect(await askedOn("2026-03-03")).toEqual([]);
  });

  it("may be short for the one they have in the log", async () => {
    await withSome("2026-03-06", "Margaret Sands showed us around", "Margaret Sands");
    await withSome("2026-03-07", "Tea with Mags", "Mags");
    expect(said(await entryOf("2026-03-07", "Tea with Mags"))).toEqual(["with Margaret Sands in_person"]);
    const [question, ...more] = await askedOn("2026-03-07");
    expect(more).toEqual([]);
    expect(question?.text).toBe(`Is "Mags" Margaret Sands?`);
    await answer(question, valueOf(question, "Someone new"));
    expect(said(await entryOf("2026-03-07", "Tea with Mags"))).toEqual(["with Mags in_person"]);
    // Next to somebody who is there by the whole name, it is somebody else's.
    await withSome("2026-03-08", "Margaret Sands and Maggie came over", "Margaret Sands", "Maggie");
    expect(said(await entryOf("2026-03-08", "Margaret Sands and Maggie came over"))).toEqual(["with Margaret Sands in_person", "with Maggie in_person"]);
    expect((await askedOn("2026-03-08")).map(({ text }) => text)).toEqual(["Who is Maggie?"]);
  });

  it("is not asked about by the whole name", async () => {
    await naming("2026-03-04", "Dana Whitfield is on the radio tonight", "Dana Whitfield");
    expect(said(await entryOf("2026-03-04", "Dana Whitfield is on the radio tonight"))).toEqual(["mentioned Dana Whitfield"]);
    expect(await askedOn("2026-03-04")).toEqual([]);
  });

  it("is nobody any more when you leave them out", async () => {
    await naming("2026-03-05", "Watered the plants for Okafor", "Okafor");
    const [question] = await askedOn("2026-03-05");
    expect(question?.text).toBe(`Is "Okafor" Sam Okafor?`);
    await answer(question, valueOf(question, "Leave out"));
    expect(said(await entryOf("2026-03-05", "Watered the plants for Okafor"))).toEqual([]);
    expect(await people()).toContain("Sam Okafor");
  });
});

describe("an answer that is no name", () => {
  const ask = async (date: string, name: string) => {
    await withSome(date, `Tea with ${name}`, name);
    return (await askedOn(date))[0];
  };
  const refused = (question: AskedDTO | undefined, said: string) => send<{ error: string }>("POST", `/api/questions/${question?.id}`, { answer: said }, 400);

  it("does not become somebody's name", async () => {
    await answer(await ask("2025-09-02", "Quill"), "no idea");
    expect(said(await entryOf("2025-09-02", "Tea with Quill"))).toEqual(["with Quill in_person"]);
    expect(await askedOn("2025-09-02")).toEqual([]);
    await answer(await ask("2025-09-03", "Nadia"), "Someone from work");
    expect(said(await entryOf("2025-09-03", "Tea with Nadia"))).toEqual(["with Nadia in_person"]);
    expect((await person("Nadia"))?.data.relationship).toBe("from work");
  });

  it("does not make one of two people", async () => {
    await answer(await ask("2025-09-04", "Gustav"), "idk");
    await answer(await ask("2025-09-05", "Fiona"), "idk");
    expect(await people()).toEqual(expect.arrayContaining(["Fiona", "Gustav"]));
    expect(await people()).not.toContain("idk");
  });

  it("is turned down when it says nothing, and the question stays", async () => {
    const question = await ask("2025-09-06", "Bertil");
    for (const answer of ["her", "yes", "Someone"]) expect((await refused(question, answer)).error).toContain("does not say who that is");
    expect((await askedOn("2025-09-06")).map(({ id }) => id)).toEqual([question?.id]);
    expect(await people()).toContain("Bertil");
  });

  it("goes by somebody the log has under just that", async () => {
    await withSome("2025-09-07", "Call with Mom", "Mom");
    await answer(await ask("2025-09-08", "Josefa"), "mom");
    expect(said(await entryOf("2025-09-08", "Tea with Josefa"))).toEqual(["with Mom in_person"]);
  });
});

describe("a first name that fits several", () => {
  it("is whoever you did the most with, and asks with the others to pick", async () => {
    await withSome("2026-03-10", "Hike with Sam Reyes and Dana Whitfield", "Sam Reyes", "Dana Whitfield");
    await withSome("2026-03-11", "Coffee with Sam", "Sam");
    expect(said(await entryOf("2026-03-11", "Coffee with Sam"))).toEqual(["with Sam Reyes in_person"]);
    const [question] = await askedOn("2026-03-11");
    expect(question?.text).toBe(`Is "Sam" Sam Reyes?`);
    expect(labels(question)).toEqual(["Yes, Sam Reyes", "Sam Okafor", "Someone new", 'Leave out "Sam" from now on']);
    await answer(question, pick(question, "Sam Okafor"));
    expect(said(await entryOf("2026-03-11", "Coffee with Sam"))).toEqual(["with Sam Okafor in_person"]);
  });

  it("goes by who else is on the entry", async () => {
    await withSome("2026-03-12", "Swimming with Sam Okafor and Dana Whitfield", "Sam Okafor", "Dana Whitfield");
    await withSome("2026-03-13", "Swimming with Sam Okafor again, and Dana Whitfield", "Sam Okafor", "Dana Whitfield");
    await withSome("2026-03-14", "Lunch with Dana Whitfield and Sam", "Dana Whitfield", "Sam");
    expect(said(await entryOf("2026-03-14", "Lunch with Dana Whitfield and Sam"))).toEqual(["with Dana Whitfield in_person", "with Sam Okafor in_person"]);
  });

  it("is settled by the rest of the day without asking", async () => {
    await withSome("2026-03-16", "Sam told me about the move", "Sam");
    expect((await askedOn("2026-03-16")).map(({ text }) => text)).toEqual([`Is "Sam" Sam Okafor?`]);
    await withSome("2026-03-16", "Dinner with Sam Reyes", "Sam Reyes");
    expect(said(await entryOf("2026-03-16", "Sam told me about the move"))).toEqual(["with Sam Reyes in_person"]);
    expect(await askedOn("2026-03-16")).toEqual([]);
  });

  it("is asked once a day, and one answer is for all of that day", async () => {
    await withSome("2026-03-17", "Sam picked me up", "Sam");
    await withSome("2026-03-17", "Sam dropped me off", "Sam");
    const [question, ...more] = await askedOn("2026-03-17");
    expect(more).toEqual([]);
    await answer(question, pick(question, "Sam Reyes"));
    expect(said(await entryOf("2026-03-17", "Sam picked me up"))).toEqual(["with Sam Reyes in_person"]);
    expect(said(await entryOf("2026-03-17", "Sam dropped me off"))).toEqual(["with Sam Reyes in_person"]);
    expect(await askedOn("2026-03-17")).toEqual([]);
  });

  it("can be someone new", async () => {
    await withSome("2026-03-18", "Met Sam at the bus stop", "Sam");
    const [question] = await askedOn("2026-03-18");
    await answer(question, "new");
    expect(said(await entryOf("2026-03-18", "Met Sam at the bus stop"))).toEqual(["with Sam in_person"]);
    expect(await people()).toEqual(expect.arrayContaining(["Sam", "Sam Okafor", "Sam Reyes"]));
    // Now one of them goes by just "Sam", and it may still be any of the three.
    await withSome("2026-03-19", "Sam came by", "Sam");
    const [next] = await askedOn("2026-03-19");
    expect(next?.text).toMatch(/^(Which Sam do you mean\?|Is "Sam" Sam (Okafor|Reyes)\?)$/);
    expect(labels(next)).toHaveLength(5);
  });
});

describe("a name nobody has yet", () => {
  it("is somebody new, and asks who that is", async () => {
    await naming("2026-04-01", "Lent Mirela the tent", "Mirela");
    expect(said(await entryOf("2026-04-01", "Lent Mirela the tent"))).toEqual(["mentioned Mirela"]);
    const [question] = await askedOn("2026-04-01");
    expect(question).toMatchObject({ text: "Who is Mirela?", typed: true });
    expect(labels(question)).toEqual(["Just Mirela", 'Leave out "Mirela" from now on']);
  });

  it("is asked about once, however many notes name them", async () => {
    await naming("2026-04-02", "Mirela painted her boat", "Mirela");
    await naming("2026-04-03", "Mirela is taking the tent north", "Mirela");
    expect((await queue()).questions.filter(({ text }) => text === "Who is Mirela?")).toHaveLength(1);
    // Each of these days has the question on its own page.
    expect(await askedOn("2026-04-03")).toHaveLength(1);
  });

  it("gets the whole name and who they are from one answer, everywhere", async () => {
    const [question] = await askedOn("2026-04-02");
    await answer(question, "Mirela Sands, my old roommate");
    expect(said(await entryOf("2026-04-01", "Lent Mirela the tent"))).toEqual(["mentioned Mirela Sands"]);
    expect(said(await entryOf("2026-04-03", "Mirela is taking the tent north"))).toEqual(["mentioned Mirela Sands"]);
    expect((await queue()).questions.filter(({ text }) => text.includes("Mirela"))).toEqual([]);
    expect(await person("Mirela Sands")).toMatchObject({ data: { relationship: "old roommate" } });
    expect(await people()).not.toContain("Mirela");
    // And from then on "Mirela" is them.
    await naming("2026-04-04", "Mirela has the good stove, too", "Mirela");
    expect(said(await entryOf("2026-04-04", "Mirela has the good stove, too"))).toEqual(["mentioned Mirela Sands"]);
    expect(await askedOn("2026-04-04")).toEqual([]);
  });

  it("keeps all that a whole sentence says of them", async () => {
    await naming("2026-04-27", "Kasia has the key to the attic", "Kasia");
    await answer((await askedOn("2026-04-27"))[0], "Kasia is Katarzyna Moll, our landlady. Everybody calls her Kaya. She has two parrots.");
    expect(said(await entryOf("2026-04-27", "Kasia has the key to the attic"))).toEqual(["mentioned Katarzyna Moll"]);
    expect(await person("Katarzyna Moll")).toMatchObject({ aliases: ["Kasia", "Kaya"], data: { relationship: "landlady", notes: "She has two parrots." } });
    await naming("2026-04-28", "Kaya is painting the stairs", "Kaya");
    expect(said(await entryOf("2026-04-28", "Kaya is painting the stairs"))).toEqual(["mentioned Katarzyna Moll"]);
    expect(await askedOn("2026-04-28")).toEqual([]);
  });

  it("can turn out to be somebody in the log already", async () => {
    await naming("2026-04-06", "Bee has the spare key", "Bee");
    await withSome("2026-04-07", "Walk with Bee", "Bee");
    const [question] = await askedOn("2026-04-06");
    expect(question?.text).toBe("Who is Bee?");
    await answer(question, "Dana Whitfield");
    expect(said(await entryOf("2026-04-06", "Bee has the spare key"))).toEqual(["mentioned Dana Whitfield"]);
    expect(said(await entryOf("2026-04-07", "Walk with Bee"))).toEqual(["with Dana Whitfield in_person"]);
    expect(await people()).not.toContain("Bee");
    expect((await person("Dana Whitfield"))?.aliases).toEqual(["Bee"]);
    await naming("2026-04-08", "Bee moved the sofa", "Bee");
    expect(await askedOn("2026-04-08")).toEqual([]);
  });

  it("stays just that name when you say so, and is not asked again", async () => {
    await naming("2026-04-09", "Ferran fixed the gate", "Ferran");
    const [question] = await askedOn("2026-04-09");
    await answer(question, valueOf(question, "Just Ferran"));
    await naming("2026-04-10", "Ferran painted the gate", "Ferran");
    expect(said(await entryOf("2026-04-10", "Ferran painted the gate"))).toEqual(["mentioned Ferran"]);
    expect(await askedOn("2026-04-10")).toEqual([]);
  });

  it("is left out for good when you say so", async () => {
    await naming("2026-04-11", "Watched Pinky run from the vet", "Pinky");
    const [question] = await askedOn("2026-04-11");
    await answer(question, valueOf(question, "Leave out"));
    expect(await people()).not.toContain("Pinky");
    await naming("2026-04-12", "Pinky is back", "Pinky");
    expect(said(await entryOf("2026-04-12", "Pinky is back"))).toEqual([]);
    expect(await askedOn("2026-04-12")).toEqual([]);
  });

  it("is not asked about with a whole name, or when the note says who that is", async () => {
    await naming("2026-04-13", "Marguerite Doyle signed the lease", "Marguerite Doyle");
    await naming("2026-04-13", "My cousin Thaddeus got a boat", "my cousin Thaddeus");
    await naming("2026-04-13", "Mom sent soup", "Mom");
    expect(await askedOn("2026-04-13")).toEqual([]);
    expect(await person("Thaddeus")).toMatchObject({ data: { relationship: "cousin" } });
  });

  it("is a slip of somebody's when it is nearly theirs", async () => {
    await naming("2026-04-14", "Dnaa forgot her scarf", "Dnaa");
    await naming("2026-04-15", "Danna Whitfield forgot a scarf", "Danna Whitfield");
    expect(said(await entryOf("2026-04-15", "Danna Whitfield forgot a scarf"))).toEqual(["mentioned Dana Whitfield"]);
    const [question] = await askedOn("2026-04-15");
    expect(question?.text).toBe(`Is "Danna Whitfield" Dana Whitfield?`);
    await answer(question, valueOf(question, "Yes"));
    expect((await person("Dana Whitfield"))?.aliases).toContain("Danna Whitfield");
  });

  it("is asked about again with other words only when you passed it over nowhere", async () => {
    await naming("2026-04-20", "Ravi has a new job", "Ravi");
    await naming("2026-04-21", "Ravi hates the new job", "Ravi");
    const [question] = await askedOn("2026-04-21");
    await send("POST", `/api/questions/${question?.id}`, { skip: true });
    expect((await queue()).questions.filter(({ text }) => text.includes("Ravi"))).toEqual([]);
    await naming("2026-04-22", "Ravi quit", "Ravi");
    expect(said(await entryOf("2026-04-22", "Ravi quit"))).toEqual(["mentioned Ravi"]);
    expect(await askedOn("2026-04-22")).toEqual([]);
  });
});

describe("somebody everyone has heard of", () => {
  it("is on the entry, and nobody asks who that is", async () => {
    lined.who.set("Octavia Butler", "famous");
    await naming("2026-05-01", "Octavia Butler wrote this in 1993", "Octavia Butler");
    expect(said(await entryOf("2026-05-01", "Octavia Butler wrote this in 1993"))).toEqual(["mentioned Octavia Butler"]);
    expect(await askedOn("2026-05-01")).toEqual([]);
    expect(await person("Octavia Butler")).toMatchObject({ data: { public: true } });
  });

  it("is never meant by a first name", async () => {
    await naming("2026-05-02", "Octavia lent me a ladder", "Octavia");
    expect(said(await entryOf("2026-05-02", "Octavia lent me a ladder"))).toEqual(["mentioned Octavia"]);
    expect((await askedOn("2026-05-02")).map(({ text }) => text)).toEqual(["Who is Octavia?"]);
  });

  it("goes by the last name, too", async () => {
    lined.who.set("Butler", "famous");
    await naming("2026-05-03", "More Butler tonight", "Butler");
    expect(said(await entryOf("2026-05-03", "More Butler tonight"))).toEqual(["mentioned Octavia Butler"]);
    expect(await askedOn("2026-05-03")).toEqual([]);
  });

  it("is not on the entry when they are made up, or an animal", async () => {
    lined.who.set("Knightley", "a character");
    lined.who.set("Pepper", "an animal");
    await naming("2026-05-04", "Walked Pepper and thought about Knightley", "Pepper", "Knightley");
    expect(said(await entryOf("2026-05-04", "Walked Pepper and thought about Knightley"))).toEqual([]);
    expect(await askedOn("2026-05-04")).toEqual([]);
  });
});

describe("a guess that is still one", () => {
  it("is on no shared page", async () => {
    await twoCalled("Ines");
    await withSome("2026-06-01", "Sunset with Ines", "Ines");
    expect(said(await entryOf("2026-06-01", "Sunset with Ines"))).toEqual(["with Ines Birch in_person"]);
    const look = () => send<ShareLookDTO>("POST", "/api/shares/look", { from: "2026-06-01", to: "2026-06-01" });
    expect((await look()).entries.map(({ who }) => who)).toEqual([[]]);
    const [question] = await askedOn("2026-06-01");
    await answer(question, pick(question, "Ines Alder"));
    expect((await look()).entries.map(({ who }) => who)).toEqual([["Ines Alder"]]);
  });

  it("is right when you say that the entry is", async () => {
    await twoCalled("Jory");
    await withSome("2026-06-02", "Chess with Jory", "Jory");
    const entry = await entryOf("2026-06-02", "Chess with Jory");
    expect(await askedOn("2026-06-02")).toHaveLength(1);
    await send("POST", `/api/entries/${entry?.id}/right`, {});
    expect(await askedOn("2026-06-02")).toEqual([]);
    expect(said(await entryOf("2026-06-02", "Chess with Jory"))).toEqual(said(entry));
  });

  it("is right for the other days too then, where nobody else can be meant", async () => {
    await withSome("2026-06-12", "Skating with Ulises", "Ulises");
    await withSome("2026-06-13", "Soup with Ulises", "Ulises");
    expect(await askedOn("2026-06-12")).toHaveLength(1);
    await send("POST", `/api/entries/${(await entryOf("2026-06-13", "Soup with Ulises"))?.id}/right`, {});
    expect(await askedOn("2026-06-13")).toEqual([]);
    expect(await askedOn("2026-06-12")).toEqual([]);
  });

  it("is not asked about once you put somebody else there", async () => {
    await twoCalled("Kit");
    await withSome("2026-06-03", "Tennis with Kit", "Kit");
    const entry = await entryOf("2026-06-03", "Tennis with Kit");
    expect(await askedOn("2026-06-03")).toHaveLength(1);
    await send("PUT", `/api/entries/${entry?.id}`, { date: "2026-06-03", title: entry?.title, body: entry?.body, noteIds: entry?.sources.notes.map(({ id }) => id), links: [{ role: "with", thingId: known["Dana Whitfield"], detail: { medium: "in_person" } }] });
    expect(await askedOn("2026-06-03")).toEqual([]);
  });

  it("is not asked about again when the note is read once more", async () => {
    await twoCalled("Lou");
    const note = await withSome("2026-06-04", "Museum with Lou", "Lou");
    const [question] = await askedOn("2026-06-04");
    await answer(question, pick(question, "Lou Alder"));
    await ctx.db.execute(sql`update notes set read_state = 'waiting', read_version = 0 where id = ${note.id}`);
    await ctx.settled();
    expect(said(await entryOf("2026-06-04", "Museum with Lou"))).toEqual(["with Lou Alder in_person"]);
    expect(await askedOn("2026-06-04")).toEqual([]);
  });

  it("follows the answer in what a tag says", async () => {
    await twoCalled("Moss");
    lined.tags.set("Gave Moss", ["gift"]);
    lined.details.set("Gave Moss", { What: ["a scarf"], From: ["me"], To: ["Moss"] });
    await withSome("2026-06-05", "Gave Moss a scarf", "Moss");
    const to = async () => (await entryOf("2026-06-05", "Gave Moss a scarf"))?.tagValues.find(({ name }) => name === "To");
    expect((await to())?.thing?.name).toBe("Moss Birch");
    const [question] = await askedOn("2026-06-05");
    await answer(question, pick(question, "Moss Alder"));
    expect((await to())?.thing?.name).toBe("Moss Alder");
  });

  it("leaves the name in what a tag says when they are nobody to keep", async () => {
    await twoCalled("Nell");
    lined.tags.set("Gave Nell", ["gift"]);
    lined.details.set("Gave Nell", { What: ["a bowl"], From: ["me"], To: ["Nell"] });
    await withSome("2026-06-06", "Gave Nell a bowl", "Nell");
    const [question] = await askedOn("2026-06-06");
    await answer(question, valueOf(question, "Leave out"));
    const entry = await entryOf("2026-06-06", "Gave Nell a bowl");
    expect(said(entry)).toEqual([]);
    expect(entry?.tagValues.find(({ name }) => name === "To")).toMatchObject({ thing: null, words: "Nell" });
  });
});

describe("a person, put right by hand", () => {
  it("can be made one with somebody else", async () => {
    await withSome("2025-10-02", "Lunch with Ysa", "Ysa");
    await withSome("2025-10-03", "Tea with Ysolde Brandt", "Ysolde Brandt");
    const [from, to] = [(await person("Ysa"))?.id, (await person("Ysolde Brandt"))?.id];
    expect((await askedOn("2025-10-02")).map(({ text }) => text)).toEqual(["Who is Ysa?"]);
    const page = await send<ThingPageDTO>("POST", `/api/things/${from}/same-as`, { id: to });
    expect(page).toMatchObject({ thing: { id: to, name: "Ysolde Brandt", aliases: ["Ysa"] }, times: 2 });
    expect(said(await entryOf("2025-10-02", "Lunch with Ysa"))).toEqual(["with Ysolde Brandt in_person"]);
    expect(await person("Ysa")).toBeUndefined();
    // What was asked about them is settled with that, and stays settled.
    expect(await askedOn("2025-10-02")).toEqual([]);
    await withSome("2025-10-04", "Swam with Ysa", "Ysa");
    expect(said(await entryOf("2025-10-04", "Swam with Ysa"))).toEqual(["with Ysolde Brandt in_person"]);
    expect(await askedOn("2025-10-04")).toEqual([]);
    // Nobody is somebody else than themselves, and no place is a person.
    await send("POST", `/api/things/${to}/same-as`, { id: to }, 400);
    await send("POST", `/api/things/${known["Joe's Diner"]}/same-as`, { id: to }, 400);
    await send("POST", `/api/things/${from}/same-as`, { id: to }, 404);
  });

  it("can be deleted once nothing is about them", async () => {
    const [id, entryId] = [randomUUID(), randomUUID()];
    const entry = { date: "2025-10-05", title: "Swam in the lake", newThings: [{ id, kind: "person", name: "Odalys" }], links: [{ thingId: id, role: "with", detail: { medium: "in_person" } }] };
    await send("PUT", `/api/entries/${entryId}`, entry, 201);
    const { error } = await send<{ error: string }>("DELETE", `/api/things/${id}`, undefined, 409);
    expect(error).toBe("Odalys is in 1 entry. Take them off that first.");
    await send("PUT", `/api/entries/${entryId}`, { ...entry, newThings: [], links: [] });
    expect((await person("Odalys"))?.id).toBe(id);
    await send("DELETE", `/api/things/${id}`);
    expect(await person("Odalys")).toBeUndefined();
    await send("DELETE", `/api/things/${id}`, undefined, 404);
    // A place goes by the dishes that belong to it, too.
    expect((await send<{ error: string }>("DELETE", `/api/things/${known["Joe's Diner"]}`, undefined, 409)).error).toContain("Joe's Diner is in ");
  });
});

describe("somebody who was there", () => {
  it("is on the entry once, whatever the note calls them", async () => {
    // By now "Bee" is another name of Dana's.
    await withSome("2026-06-20", "Rowed across the lake with Bee", "Bee");
    expect(said(await entryOf("2026-06-20", "Rowed across the lake with Bee"))).toEqual(["with Dana Whitfield in_person"]);
  });

  it("is on it once when another name in it is a slip of theirs", async () => {
    const text = "Cooked with Dana Whitfield, and Danna burned the rice";
    lined.notes.set(text, [form("", { people: ["Dana Whitfield"], how: "in_person" })]);
    lined.named.set(text, { people: ["Dana Whitfield", "Danna"] });
    lined.company.set("Danna", "only named");
    await write("2026-06-21", text);
    expect(said(await entryOf("2026-06-21", text))).toEqual(["with Dana Whitfield in_person"]);
    expect(await askedOn("2026-06-21")).toEqual([]);
  });
});

describe("the page of somebody who only comes up", () => {
  it("has the entries that name them, and no last time you saw them", async () => {
    await naming("2026-07-01", "Told Priscilla Vance about the leak", "Priscilla Vance");
    await naming("2026-07-03", "Priscilla Vance fixed the leak", "Priscilla Vance");
    const id = (await person("Priscilla Vance"))?.id;
    const page = await get<ThingPageDTO>(`/api/things/${id}`);
    expect(page.last).toBeNull();
    expect(page.entries.map(({ title }) => title)).toEqual(["Priscilla Vance fixed the leak", "Told Priscilla Vance about the leak"]);
    expect(page.mentioned).toEqual({ times: 2, last: { entryId: page.entries[0]?.id, date: "2026-07-03" } });
    expect((await get<ThingPageDTO>(`/api/things/${known["Sam Okafor"]}`)).mentioned?.times ?? 0).toBeLessThan(3);
  });

  it("comes after the people you saw, and before whoever everyone has heard of", async () => {
    const { things } = await get<LogDTO>("/api/log?kind=person");
    const at = (name: string) => things.findIndex((one) => one.name === name);
    expect(things[at("Priscilla Vance")]).toMatchObject({ times: 0, last: null, mentioned: { times: 2, last: { date: "2026-07-03" } } });
    expect(at("Dana Whitfield")).toBeLessThan(at("Priscilla Vance"));
    expect(at("Priscilla Vance")).toBeLessThan(at("Ferran"));
    expect(at("Ferran")).toBeLessThan(at("Octavia Butler"));
  });
});

describe("what is known about somebody everyone has heard of", () => {
  it("keeps that when an app from before saves them, until you say otherwise", async () => {
    const id = (await person("Octavia Butler"))?.id;
    const change = (data: object) => send<ThingPageDTO>("PUT", `/api/things/${id}`, { name: "Octavia Butler", aliases: [], data, tags: [] });
    expect((await change({ notes: "Kindred" })).thing.data).toEqual({ notes: "Kindred", public: true });
    expect((await change({ public: false })).thing.data).toEqual({});
    expect((await change({})).thing.data).toEqual({});
    expect((await change({ public: true })).thing.data).toEqual({ public: true });
  });
});

