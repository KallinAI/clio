import type { TagStarter } from "@clio/schema";
import { describe, expect, it } from "vitest";
import { checkDetails, detailRequest, fullest, readDetails, type TagWithDetails, withDetails } from "../src/assist/details.ts";
import { type Assistant, AssistantProblem } from "../src/assist/provider.ts";

/** What a note says for the details of its tags: the model copies, and rules hold that against the note. */

const gift = withDetails("gift", []) as TagWithDetails;
const own = (name: string, details: Record<string, NonNullable<TagStarter["details"]>[number]["kind"]>): TagWithDetails => ({ name, details: Object.entries(details).map(([its, kind]) => ({ name: its, kind })) });
/** What is left of an answer, as short as it can be compared. */
const check = (text: string, answer: Record<string, string[]>, tag: TagWithDetails = gift) =>
  checkDetails(
    Object.entries(answer).map(([detail, said]) => ({ detail, said })),
    text,
    tag,
  ).map(({ detail, words }) => `${detail}: ${words}`);

describe("what a note says for the details of a tag", () => {
  it("is what the note has, without what is around it", () => {
    expect(check("Gave Mom the wool blanket for Christmas.", { "What it is": ["the wool blanket"], From: ["I"], To: ["Mom"], Occasion: ["for Christmas."] })).toEqual(["What it is: wool blanket", "From: me", "To: Mom", "Occasion: Christmas"]);
    expect(check("My parents sent a fruit basket for the housewarming", { "What it is": ["a fruit basket"], From: ["My parents"], To: ["us"], Occasion: ["the housewarming"] })).toEqual([
      "What it is: fruit basket",
      "From: parents",
      "To: us",
      "Occasion: housewarming",
    ]);
    // Capitals and accents are no difference, and the words are the note's own.
    expect(check("The symphony did Dvořák tonight", { "Who played": ["the Symphony"] }, own("concert", { "Who played": "words" }))).toEqual(["Who played: Symphony"]);
    expect(check("Secret Santa at the office. I got a cactus.", { Occasion: ["Secret Santa at the office"] })).toEqual(["Occasion: Secret Santa"]);
    expect(check("Ran 10k along the lake", { Where: ["along the lake"] }, own("running", { Where: "place" }))).toEqual(["Where: lake"]);
    expect(check("We stood by the speakers", { Seats: ["by the speakers"] }, own("concert", { Seats: "words" }))).toEqual(["Seats: by the speakers"]);
  });

  it("is never made up", () => {
    expect(check("Got Dana a teapot", { "What it is": ["a teapot"], From: ["Marcus"], To: ["Dana"], Occasion: ["birthday"] })).toEqual(["What it is: teapot", "To: Dana"]);
    // Words that are all there, but not together.
    expect(check("Got Dana a teapot and some green tea", { "What it is": ["green teapot"] })).toEqual([]);
    // For another tag, or for a detail there is none of.
    expect(check("Got Dana a teapot", { Colour: ["teapot"], "what it is": ["teapot"] })).toEqual(["What it is: teapot"]);
  });

  it("leaves out what says nothing", () => {
    expect(check("Chipped in for Karen's goodbye present, she cried", { "What it is": ["present"], From: ["everybody else", "she"], To: ["Karen"], Occasion: ["goodbye present"] })).toEqual(["To: Karen", "Occasion: goodbye present"]);
    expect(check("Opened presents at Grandma's", { Occasion: ["Grandma's"], "What it is": ["presents", "none", "", "nothing"] })).toEqual([]);
    expect(check("Found something for everybody. Presents for the kids too, a puzzle", { "What it is": ["something for everybody", "Presents for the kids", "a puzzle"] })).toEqual(["What it is: puzzle"]);
    // The whole note over again is no answer.
    const note = "The mechanic showed me something that looked like glitter in the fluid and said that is never good";
    expect(check(note, { "What was done": ["mechanic showed me something that looked like glitter in the fluid"] }, own("car", { "What was done": "words" }))).toEqual([]);
  });

  it("leaves out who brought it, and what is said about it", () => {
    const wine = own("wine", { Bottle: "words" });
    expect(check("The Barolo Eric brought", { Bottle: ["Barolo Eric"] }, wine)).toEqual(["Bottle: Barolo"]);
    expect(check("Opened the Malbec Hannah got us last year, so good", { Bottle: ["the Malbec Hannah"] }, wine)).toEqual(["Bottle: Malbec"]);
    expect(check("A blanket for Mom because she's always cold", { "What it is": ["blanket"], To: ["Mom"], Occasion: ["she's always cold"] })).toEqual(["What it is: blanket", "To: Mom"]);
    // Names that only look like that.
    const concert = own("concert", { "Who played": "words" });
    for (const [text, who] of [
      ["Big Thief played for two hours", "Big Thief"],
      ["The Black Keys brought the house down", "Black Keys"],
      ["Saw They Might Be Giants with Sam", "They Might Be Giants"],
      ["Taylor Swift brought out Phoebe", "Taylor Swift"],
    ] as const) expect(check(text, { "Who played": [who] }, concert)).toEqual([`Who played: ${who}`]);
  });

  it("takes several things apart, and says each once", () => {
    expect(check("Bought Marcus and Leah two wine glasses and a corkscrew", { "What it is": ["two wine glasses and a corkscrew"], To: ["Marcus", "Leah", "marcus"] })).toEqual([
      "What it is: two wine glasses",
      "What it is: corkscrew",
      "To: Marcus",
      "To: Leah",
    ]);
    expect(check("Got Leo mac and cheese socks", { "What it is": ["mac and cheese socks"] })).toEqual(["What it is: mac and cheese socks"]);
    // What only points back is not another thing, unless it is all there is.
    expect(check("Got Dana a kettle for her birthday, the red one", { "What it is": ["a kettle", "the red one"] })).toEqual(["What it is: kettle"]);
    expect(check("Two mugs for Leo, the ones with the foxes", { "What it is": ["Two mugs", "the ones with the foxes"] })).toEqual(["What it is: Two mugs"]);
    expect(check("Got Dana the red one", { "What it is": ["the red one"] })).toEqual(["What it is: red one"]);
    expect(check("Air Force Ones and a hat for Theo", { "What it is": ["Air Force Ones", "a hat"] })).toEqual(["What it is: Air Force Ones", "What it is: hat"]);
    expect(fullest(["blanket", "wool blanket", "Blanket", "Wool blanket", "scarf"])).toEqual(["wool blanket", "scarf"]);
  });

  it("knows whose day it was, and that whoever has a birthday is given something", () => {
    const said = { "What it is": ["tiny ceramic bird"], From: ["Aunt Carol"], To: ["me"], Occasion: ["Aunt Carol's birthday"] };
    expect(check("Aunt Carol's birthday, tiny ceramic bird from Brighton", said)).toEqual(["What it is: tiny ceramic bird", "From: me", "To: Aunt Carol", "Occasion: birthday"]);
    // Unless the note says that it went the other way.
    for (const text of ["Aunt Carol's birthday, and she gave me a tiny ceramic bird", "Aunt Carol's birthday. Aunt Carol brought a tiny ceramic bird", "Got a tiny ceramic bird from her at Aunt Carol's birthday"])
      expect(check(text, said), text).toEqual(["What it is: tiny ceramic bird", "From: Aunt Carol", "To: me", "Occasion: birthday"]);
    expect(check("O'Brien's 60th, a bottle of gin", { "What it is": ["a bottle of gin"], From: ["O'Brien"], To: ["me"], Occasion: ["O'Brien's 60th"] })).toEqual(["What it is: bottle of gin", "From: me", "To: O'Brien", "Occasion: 60th"]);
    // Whose it was only goes when that is said already.
    expect(check("Tessa + Omar's wedding, gave them the dutch oven", { "What it is": ["the dutch oven"], From: ["me"], To: ["Tessa", "Omar"], Occasion: ["Tessa + Omar's wedding"] })).toEqual(["What it is: dutch oven", "From: me", "To: Tessa", "To: Omar", "Occasion: wedding"]);
    expect(check("Mom gave me Grandma's ring", { "What it is": ["Grandma's ring"], From: ["Mom"], To: ["me"] })).toEqual(["What it is: Grandma's ring", "From: Mom", "To: me"]);
  });

  it("keeps the beginning of what was not copied word for word", () => {
    expect(check("Got the book from Chloe, the one with the faded blue cover.", { "What it is": ["the book with the faded blue cover"] })).toEqual(["What it is: book"]);
    expect(check("Got the book from Chloe", { "What it is": ["a record with songs on it", "gift from Chloe"] })).toEqual([]);
  });

  it("is no time and no place where something else is asked for", () => {
    expect(check("Leo's blue truck from Uncle Jerry last fall, at the lake house", { "What it is": ["blue truck"], Occasion: ["last fall", "at the lake house"] })).toEqual(["What it is: blue truck"]);
    const seats = own("concert", { Seats: "words", "Which year": "words" });
    expect(check("Sat at the very back, last year", { Seats: ["at the very back"], "Which year": ["last year"] }, seats)).toEqual(["Seats: at the very back", "Which year: last year"]);
  });

  it("is not whoever came along, where it came from, or what tells it from others", () => {
    const concert = own("concert", { "Who played": "words", Seats: "words" });
    expect(check("Mitski with Marcus at the Armory, row 4", { "Who played": ["Mitski", "Marcus"], Seats: ["row 4"] }, concert)).toEqual(["Who played: Mitski", "Seats: row 4"]);
    expect(check("Heard Marcus play with Mitski", { "Who played": ["Marcus", "Mitski"] }, concert)).toEqual(["Who played: Marcus"]);
    expect(check("For Uncle Pete, the clay bowl from the church market", { "What it is": ["clay bowl"], To: ["Uncle Pete"], Occasion: ["church market"] })).toEqual(["What it is: clay bowl", "To: Uncle Pete"]);
    expect(check("A lamp from the shop on the corner", { Thing: ["lamp"], Shop: ["shop on the corner"] }, own("find", { Thing: "words", Shop: "words" }))).toEqual(["Thing: lamp", "Shop: shop on the corner"]);
    expect(check("Bought Leo the paint box he wanted, the one with the gold lid", { "What it is": ["paint box", "gold lid"], To: ["Leo"] })).toEqual(["What it is: paint box", "To: Leo"]);
  });

  it("is nobody who was left out, and not everybody once there are names", () => {
    expect(check("Something for everybody now except Dad. A compass for Eric, mugs for Dana's kids.", { To: ["everybody", "Dad", "Eric", "Dana's kids"] })).toEqual(["To: Eric", "To: Dana's kids"]);
    expect(check("Baked cookies for everybody", { "What it is": ["cookies"], To: ["everybody"] })).toEqual(["What it is: cookies", "To: everybody"]);
  });

  it("knows the one who writes only as a person, and not at both ends", () => {
    expect(check("Ordered the necklace for our anniversary", { "What it is": ["the necklace"], From: ["me"], To: ["me"], Occasion: ["our anniversary"] })).toEqual(["What it is: necklace", "From: me", "Occasion: anniversary"]);
    expect(check("Dana left caramels on my desk, I gave her earrings", { "What it is": ["me", "caramels", "earrings"], From: ["Dana", "me"], To: ["me", "Dana"] })).toEqual(["What it is: caramels", "What it is: earrings", "From: Dana", "From: me", "To: me", "To: Dana"]);
  });
});

describe("asking for the details of a tag", () => {
  it("names each with what it is for, going by the log", () => {
    const { shape, text } = detailRequest("Got Dana a teapot", gift);
    expect(shape).toBe("details");
    expect(text).toContain(`<note tag="gift">\nGot Dana a teapot\n</note>`);
    expect(text).toContain("- From: who gave it");
    // Yours by now: with one of your own, and without one it came with.
    const mine = withDetails("gift", [{ name: "Gift", details: [{ name: "To", kind: "person" }, { name: "Shop", kind: "place" }] }]) as TagWithDetails;
    expect(detailRequest("Got Dana a teapot", mine).text).toMatch(/- To: who got it.*\n- Shop: the name of the place\n<\/details>/);
    expect(withDetails("gift", [{ name: "gift", details: [] }])).toBeNull();
    expect(withDetails("home", [])).toBeNull();
    expect(withDetails("garden", [{ name: "garden" }])).toBeNull();
  });

  it("goes on without them when nothing can be made of the answer", async () => {
    let asked = 0;
    const failing = (problem: AssistantProblem): Assistant => ({ provider: "test", model: "stand-in", extract: async () => Promise.reject((asked++, problem)) });
    expect(await readDetails(failing(new AssistantProblem("Unreadable.", { invalid: true })), "Got Dana a teapot", gift)).toEqual([]);
    expect(asked).toBe(2);
    await expect(readDetails(failing(new AssistantProblem("Away.", { away: true })), "Got Dana a teapot", gift)).rejects.toThrow("Away.");
  });
});
