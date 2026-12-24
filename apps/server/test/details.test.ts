import type { ReadDetail, ReadLink, TagStarter } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { checkDetails, detailRequest, readDetails, tieDetails, withDetails } from "../src/assist/details.ts";
import { onlyGetsSomething, overlookedPresents } from "../src/assist/given.ts";
import { fullest, type TagWithDetails } from "../src/assist/held.ts";
import { type Assistant, AssistantProblem, type AssistantRequest } from "../src/assist/provider.ts";
import { detailParts } from "../src/assist/tagParts.ts";
import type { OwnTag } from "../src/assist/tagging.ts";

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
    expect(check("Chipped in for Karen's goodbye present, she cried", { "What it is": ["present"], From: ["everybody else", "she"], To: ["Karen"], Occasion: ["goodbye present"] })).toEqual(["To: Karen", "Occasion: goodbye"]);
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
    // One of them is a thing of its own when it says what it is.
    expect(check("Cardinals, a wren and one confused gull at the feeder", { Bird: ["Cardinals", "a wren", "one confused gull"] }, own("birds", { Bird: "words" }))).toEqual(["Bird: Cardinals", "Bird: wren", "Bird: one confused gull"]);
    expect(check("A hat for Theo, one with a pompom, and ones for the kids", { "What it is": ["A hat", "one with a pompom", "ones"] })).toEqual(["What it is: hat"]);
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
    expect(check("She got us tickets, Big Thief, May. Soup.", { "What it is": ["tickets", "May"], From: ["She"], To: ["us"] })).toEqual(["What it is: tickets", "To: us"]);
    expect(check("Dana has my drill until Sunday", { What: ["my drill"], "Back by": ["Sunday"] }, own("lent", { What: "words", "Back by": "words" }))).toEqual(["What: drill", "Back by: Sunday"]);
    const seats = own("concert", { Seats: "words", "Which year": "words" });
    expect(check("Sat at the very back, last year", { Seats: ["at the very back"], "Which year": ["last year"] }, seats)).toEqual(["Seats: at the very back", "Which year: last year"]);
  });

  it("is no occasion when it only says what was done", () => {
    for (const said of ["dinner", "Traded gifts", "opened presents with the kids", "presents", "got presents"]) expect(check(`${said} early, a scarf for Mom`, { "What it is": ["a scarf"], To: ["Mom"], Occasion: [said] }), said).toEqual(["What it is: scarf", "To: Mom"]);
    expect(check("Birthday presents for Leo, a kite", { "What it is": ["a kite"], To: ["Leo"], Occasion: ["Birthday presents"] })).toEqual(["What it is: kite", "To: Leo", "Occasion: Birthday"]);
    expect(check("Gift exchange at work, got a candle", { "What it is": ["a candle"], Occasion: ["Gift exchange"] })).toEqual(["What it is: candle"]);
    // How somebody is, is none either.
    expect(check("A blanket for Mom because she's always cold", { "What it is": ["A blanket"], To: ["Mom"], Occasion: ["always cold"] })).toEqual(["What it is: blanket", "To: Mom"]);
    expect(check("It's Christmas! A blanket for Mom", { "What it is": ["A blanket"], To: ["Mom"], Occasion: ["Christmas"] })).toEqual(["What it is: blanket", "To: Mom", "Occasion: Christmas"]);
    // "Every year" is a when, and only answers where one is asked for.
    expect(check("Grandma gave us socks, like every year", { "What it is": ["socks"], Occasion: ["every year"] })).toEqual(["What it is: socks"]);
    expect(check("Changed the filter, needs it every year", { "How often": ["every year"] }, own("house", { "How often": "words" }))).toEqual(["How often: every year"]);
    // Where nobody asks for an occasion, dinner is an answer like any other.
    expect(check("Made dinner for Nora", { What: ["dinner"] }, own("cooked", { What: "words" }))).toEqual(["What: dinner"]);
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

  it("says whom it means where the note leaves out apostrophes", () => {
    for (const [text, name, right] of [
      ["omars bday! got him a kite", "omars", "omar"],
      ["cookies at nanas. got her a scarf", "nanas", "nana"],
      ["got ravis new baby a blanket", "ravis", "ravi"],
      // Names that end that way, and words for several people.
      ["marcus bday, got him a kite", "marcus", "marcus"],
      ["iris last day, got her a plant", "iris", "iris"],
      ["the twins birthday, two kites", "the twins", "twins"],
      ["kids bday party, brought a kite", "kids", "kids"],
      ["ross birthday, a kite", "ross", "ross"],
      // Whoever writes "Dana's" elsewhere would have written "Omar's" here.
      ["Dana's coming. Omars birthday, a kite", "Omars", "Omars"],
      ["dana's coming. omars birthday, a kite", "omars", "omar"],
      ["our omars birthday, a kite", "omars", "omars"],
      ["got omars a kite", "omars", "omars"],
    ] as const)
      expect(check(text, { To: [name] }), text).toEqual([`To: ${right}`]);
    // Whose day it was is said already.
    expect(check("omars bday! got him a kite", { "What it is": ["a kite"], From: ["me"], To: ["omars"], Occasion: ["omars bday"] })).toEqual(["What it is: kite", "From: me", "To: omar", "Occasion: bday"]);
    expect(check("the twins party, two kites", { "What it is": ["two kites"], To: ["the twins"], Occasion: ["the twins party"] })).toEqual(["What it is: two kites", "To: twins", "Occasion: party"]);
    expect(check("marcus bday, a kite from omar", { "What it is": ["a kite"], From: ["omar"], Occasion: ["marcus bday"] })).toEqual(["What it is: kite", "From: omar", "Occasion: marcus bday"]);
    // And where the model has put them right.
    expect(check("cousin danas wedding, gave them a kettle", { "What it is": ["a kettle"], From: ["me"], Occasion: ["cousin dana's wedding"] })).toEqual(["What it is: kettle", "From: me", "Occasion: cousin danas wedding"]);
    expect(check("cousin danas wedding, gave her a kettle", { "What it is": ["a kettle"], To: ["Dana"], Occasion: ["cousin dana's wedding"] })).toEqual(["What it is: kettle", "To: Dana", "Occasion: wedding"]);
    expect(check("Got the kettle", { "What it is": ["the kettle"], From: ["Dana"], Occasion: ["dana's wedding"] })).toEqual(["What it is: kettle"]);
  });

  it("has a sum the way the note does", () => {
    for (const said of ["$200", "200", "200 dollars", "200 bucks"]) expect(check("From Ruth: $200", { "What it is": [said], From: ["Ruth"] }), said).toEqual(["What it is: $200", "From: Ruth"]);
    expect(check("Ruth sent a $25 card for the diner", { "What it is": ["25 card for the diner"], From: ["Ruth"] })).toEqual(["What it is: $25 card for the diner", "From: Ruth"]);
    expect(check("Ruth sent £12.50 and 30 stamps", { "What it is": ["12.50", "30 stamps"], From: ["Ruth"] })).toEqual(["What it is: £12.50", "What it is: 30 stamps", "From: Ruth"]);
    // The one is not part of the other.
    expect(check("Ruth sent $2000", { "What it is": ["200"], From: ["Ruth"] })).toEqual(["From: Ruth"]);
    expect(check("Ruth sent $2000 and 200 stamps", { "What it is": ["200 stamps"], From: ["Ruth"] })).toEqual(["What it is: 200 stamps", "From: Ruth"]);
  });

  it("is a jam when it was somebody's jam, and what it was when it is called a present", () => {
    expect(check("Nora gave me a jar of her grandmother's jam", { "What it is": ["a jar of her grandmother's jam"], From: ["Nora"], To: ["me"] })).toEqual(["What it is: jar of her grandmother's jam", "From: Nora", "To: me"]);
    expect(check("Nora gave me a jar of Nora's jam", { "What it is": ["a jar of Nora's jam"], From: ["Nora"], To: ["me"] })).toEqual(["What it is: jar of Nora's jam", "From: Nora", "To: me"]);
    expect(check("Uncle Theo's birthday, a kite", { "What it is": ["a kite"], To: ["Uncle Theo"], Occasion: ["Uncle Theo's birthday"] })).toEqual(["What it is: kite", "To: Uncle Theo", "Occasion: birthday"]);
    expect(check("Dana brought my birthday present, a kite", { "What it is": ["my birthday present", "a kite"], From: ["Dana"], To: ["me"] })).toEqual(["What it is: kite", "From: Dana", "To: me"]);
    expect(check("Dana brought my birthday present", { "What it is": ["my birthday present"], From: ["Dana"], To: ["me"] })).toEqual(["From: Dana", "To: me"]);
    for (const said of ["A parcel", "An envelope", "A box", "Two bags"]) expect(check(`${said} from Ruth`, { "What it is": [said.replace("Two ", "")], From: ["Ruth"] }), said).toEqual(["From: Ruth"]);
    // "Dana got us tickets. May. Steak after."
    expect(check("Dana got us tickets. May. Steak after.", { "What it is": ["tickets", "May"], From: ["Dana"] })).toEqual(["What it is: tickets", "From: Dana"]);
    expect(check("A box of dates from Ruth", { "What it is": ["A box of dates"], From: ["Ruth"] })).toEqual(["What it is: box of dates", "From: Ruth"]);
    expect(check("Mittens from Grandma. Mine are green.", { "What it is": ["Mittens", "green"], From: ["Grandma"], To: ["me"] })).toEqual(["What it is: Mittens", "From: Grandma", "To: me"]);
  });

  it("knows the one who writes only as a person, and not at both ends", () => {
    expect(check("Ordered the necklace for our anniversary", { "What it is": ["the necklace"], From: ["me"], To: ["me"], Occasion: ["our anniversary"] })).toEqual(["What it is: necklace", "From: me", "Occasion: anniversary"]);
    expect(check("Dana left caramels on my desk, I gave her earrings", { "What it is": ["me", "caramels", "earrings"], From: ["Dana", "me"], To: ["me", "Dana"] })).toEqual(["What it is: caramels", "What it is: earrings", "From: Dana", "From: me", "To: me", "To: Dana"]);
    // Whoever got it is not whoever it is from.
    expect(check("I got a desk lamp and nobody says who from", { "What it is": ["a desk lamp"], From: ["me"], To: ["me"] })).toEqual(["What it is: desk lamp", "To: me"]);
    for (const nobody of ["who from", "no idea", "no idea who from", "whoever", "who knows"]) expect(check(`I got a desk lamp from ${nobody}`, { "What it is": ["a desk lamp"], From: [nobody], To: ["me"] }), nobody).toEqual(["What it is: desk lamp", "To: me"]);
    expect(check("I got the necklace for our anniversary", { "What it is": ["the necklace"], From: ["me"], To: ["me"] })).toEqual(["What it is: necklace", "From: me"]);
    for (const all of ["for every one of us", "for all of us", "for us both", "for the two of us"]) expect(check(`Grandma knit mittens ${all}`, { "What it is": ["mittens"], From: ["Grandma"], To: [all.replace("for ", "")] }), all).toEqual(["What it is: mittens", "From: Grandma", "To: us"]);
  });
});

/** What goes with one thing, by what a model says: the words of the note that tell of it, and its details. */
type Each = [words: string, details: Record<string, string[]>];

/** What is read of a note about several things, when a model says this about all of them and that about each. Asked once more about some of them, it says what is in `later`. */
async function readEach(text: string, all: Record<string, string[]>, each: Each[] | AssistantProblem, tag: TagWithDetails = gift, numbers = (at: number) => at + 1, later: Each[][] = []) {
  const asked: AssistantRequest[] = [];
  const as = (details: Record<string, string[]>) => Object.entries(details).map(([detail, said]) => ({ detail, said }));
  const extract: Assistant["extract"] = async (request) => {
    asked.push(request);
    if (request.shape === "details") return { value: { details: as(all) }, model: null, usage: null };
    if (each instanceof AssistantProblem) throw each;
    const round = asked.filter(({ shape }) => shape === "each").length;
    return { value: { each: (round === 1 ? each : (later[round - 2] ?? [])).map(([words, details], at) => ({ number: numbers(at), words, details: as(details) })) }, model: null, usage: null };
  };
  const said = await readDetails({ provider: "test", model: "stand-in", extract }, text, tag);
  const [first = "", ...rest] = tag.details.map(({ name }) => name);
  /** "scarf: me > Mom, Christmas", or for any other tag every answer after the first. */
  const line = (its: readonly ReadDetail[]) => {
    const of = (detail: string) => its.flatMap((one) => (one.detail === detail ? [one.words] : [])).join(" + ");
    return `${of(first)}: ${tag === gift ? `${of("From") || "?"} > ${of("To") || "?"}${of("Occasion") ? `, ${of("Occasion")}` : ""}` : rest.map(of).join(", ")}`;
  };
  return { asked, said, lines: [...Map.groupBy(said, ({ set = 0 }) => set).values()].map(line) };
}

describe("a note that tells of several things with one tag", () => {
  const christmas = "Christmas at Mom's. I gave her the scarf, she gave me a cookbook, and Dad got socks from Nora.";
  const all = { "What it is": ["the scarf", "a cookbook", "socks"], From: ["me", "Mom", "Nora"], To: ["Mom", "me", "Dad"], Occasion: ["Christmas"] };
  const scarf: Each = ["I gave her the scarf", { From: ["me"], To: ["Mom"], Occasion: ["Christmas"] }];
  const cookbook: Each = ["she gave me a cookbook", { From: ["Mom"], To: ["me"], Occasion: ["Christmas"] }];
  const socks: Each = ["Dad got socks from Nora", { From: ["Nora"], To: ["Dad"], Occasion: ["Christmas"] }];

  it("says for each what goes with it", async () => {
    const { lines, said, asked } = await readEach(christmas, all, [scarf, cookbook, socks]);
    expect(lines).toEqual(["scarf: me > Mom, Christmas", "cookbook: Mom > me, Christmas", "socks: Nora > Dad, Christmas"]);
    // The first is what it always was, and the others are counted on from there.
    expect(said.map(({ set }) => set)).toEqual([undefined, undefined, undefined, undefined, 1, 1, 1, 1, 2, 2, 2, 2]);
    expect(asked.map(({ shape }) => shape)).toEqual(["details", "each"]);
  });

  it("is asked about them by number, with what the other details are for", async () => {
    const [, request] = (await readEach(christmas, all, [scarf, cookbook, socks])).asked;
    expect(request?.text).toContain(`<note tag="gift">\n${christmas}\n</note>\n<things>\n1. scarf\n2. cookbook\n3. socks\n</things>\n<details>\n- From: `);
    expect(request?.text).not.toContain("- What it is");
    // Told "in a few words", a small model copies just that.
    const wine = own("wine", { Bottle: "words", Grape: "words", "Who brought it": "person" });
    const [, other] = (await readEach("Eric brought a Barolo and Nora a Riesling", { Bottle: ["a Barolo", "a Riesling"] }, [], wine)).asked;
    expect(other?.text).toContain("<details>\n- Grape\n- Who brought it: who, by name\n</details>");
  });

  it("is not asked about one thing, or where there is nothing else to say", async () => {
    expect((await readEach("Got Dana a teapot", { "What it is": ["a teapot"], To: ["Dana"] }, [])).asked).toHaveLength(1);
    expect((await readEach("Got Dana something", { To: ["Dana"] }, [])).asked).toHaveLength(1);
    const birds = own("birds", { Bird: "words" });
    expect(await readEach("A heron and two owls", { Bird: ["A heron", "two owls"] }, [], birds)).toMatchObject({ asked: { length: 1 }, lines: ["heron + two owls: "] });
  });

  it("stays as it was told all at once when the answer is none, or leaves one out", async () => {
    const [together] = (await readEach(christmas, all, new AssistantProblem("Unreadable.", { invalid: true }))).lines;
    expect(together).toBe("scarf + cookbook + socks: me + Mom + Nora > Mom + me + Dad, Christmas");
    for (const some of [[], [scarf], [scarf, cookbook]] as Each[][]) expect((await readEach(christmas, all, some)).lines, String(some.length)).toEqual([together]);
    expect((await readEach(christmas, all, [scarf, cookbook, socks], gift, (at) => at)).lines).toEqual([together]);
    await expect(readEach(christmas, all, new AssistantProblem("Away.", { away: true }))).rejects.toThrow("Away.");
  });

  it("asks again about the ones that were left out, by themselves, and not for ever", async () => {
    const { lines, asked } = await readEach(christmas, all, [scarf], gift, undefined, [[cookbook], [socks]]);
    expect(lines).toEqual(["scarf: me > Mom, Christmas", "cookbook: Mom > me, Christmas", "socks: Nora > Dad, Christmas"]);
    expect(asked.slice(1).map(({ text }) => /<things>\n([\s\S]*?)\n<\/things>/.exec(text)?.[1])).toEqual(["1. scarf\n2. cookbook\n3. socks", "1. cookbook\n2. socks", "1. socks"]);
    // One after the other would take all night with a note that has eight.
    const eight = ["scarf", "kite", "mug", "drum", "sled", "lamp", "bowl", "rug"];
    const note = `Christmas. ${eight.map((one) => `a ${one} for Mom`).join(", ")}.`;
    const one: Each = ["for Mom", { From: ["me"], To: ["Mom"] }];
    const slow = await readEach(note, { "What it is": eight, To: ["Mom"] }, [one], gift, undefined, eight.map(() => [one]));
    expect(slow.asked).toHaveLength(1 + 3);
    expect(slow.lines).toEqual([`${eight.join(" + ")}: ? > Mom`]);
    // Nothing more comes of asking again when nothing came of it.
    expect((await readEach(christmas, all, [scarf], gift, undefined, [[], [cookbook, socks]])).asked).toHaveLength(1 + 2);
  });

  it("goes by the numbers, not by the order of the answers", async () => {
    expect((await readEach(christmas, all, [socks, cookbook, scarf], gift, (at) => 3 - at)).lines).toEqual(["scarf: me > Mom, Christmas", "cookbook: Mom > me, Christmas", "socks: Nora > Dad, Christmas"]);
  });

  it("puts what all the same goes with on one line", async () => {
    const both = { From: ["me"], To: ["Marcus", "Leah"], Occasion: ["wedding"] };
    const text = "Bought Marcus and Leah two wine glasses and a corkscrew for their wedding, and Leah's mom a plant";
    const glasses: Each = ["Bought Marcus and Leah two wine glasses", both];
    const corkscrew: Each = ["a corkscrew for their wedding", { ...both, To: ["Leah", "Marcus"] }];
    expect((await readEach(text, { "What it is": ["two wine glasses", "a corkscrew"], ...both }, [glasses, corkscrew])).lines).toEqual(["two wine glasses + corkscrew: me > Marcus + Leah, wedding"]);
    // One in between that something else goes with does not part them.
    const plant: Each = ["Leah's mom a plant", { From: ["me"], To: ["Leah's mom"], Occasion: [] }];
    expect((await readEach(text, { "What it is": ["two wine glasses", "a plant", "a corkscrew"], ...both }, [glasses, plant, corkscrew])).lines).toEqual(["two wine glasses + corkscrew: me > Marcus + Leah, wedding", "plant: me > Leah's mom"]);
  });

  it("turns round what the words say the other way", async () => {
    const text = "Traded gifts with Dana: I got a linen apron, she got the earrings";
    const flat = { "What it is": ["a linen apron", "the earrings"], From: ["me", "Dana"], To: ["Dana", "me"] };
    const wrong: Each[] = [["I got a linen apron", { From: ["me"], To: ["Dana"] }], ["she got the earrings", { From: ["me"], To: ["Dana"] }]];
    expect((await readEach(text, flat, wrong)).lines).toEqual(["linen apron: Dana > me", "earrings: me > Dana"]);
    // What is right stays, however it is said.
    for (const [words, from, to] of [
      ["I gave Dana the kite", "me", "Dana"],
      ["the kite from Dana", "Dana", "me"],
      ["Dana got the kite from me", "me", "Dana"],
      ["Dana got me the kite", "Dana", "me"],
      ["Dana loved the kite", "me", "Dana"],
      ["We sent Dana the kite", "us", "Dana"],
      ["Dana - the kite", "me", "Dana"],
    ] as const) {
      const note = `${words}. And a mug for Theo`;
      const its = { "What it is": ["the kite", "a mug"], From: [from], To: [to, "Theo"] };
      expect((await readEach(note, its, [[words, { From: [from], To: [to] }], ["a mug for Theo", { From: ["me"], To: ["Theo"] }]])).lines[0], words).toBe(`kite: ${from} > ${to}`);
    }
    // And what is not is put right.
    for (const [words, from, to] of [
      ["Dana loved the kite", "Dana", "me"],
      ["the kite from Dana", "me", "Dana"],
      ["the kite for Dana", "Dana", "me"],
      ["Dana beamed when I unwrapped the kite", "me", "Dana"],
      ["Dana came by, she got the kite", "Dana", "me"],
      ["Dana beamed when we got the kite", "us", "Dana"],
    ] as const) {
      const note = `${words}. And a mug for Theo`;
      expect((await readEach(note, { "What it is": ["the kite", "a mug"], From: [from], To: [to, "Theo"] }, [[words, { From: [from], To: [to] }], ["a mug for Theo", { From: ["me"], To: ["Theo"] }]])).lines[0], words).toBe(`kite: ${to} > ${from}`);
    }
  });

  it("knows who drew a name, and does not read on past a comma", async () => {
    const text = "Drew names at Mom's. Dana had me, a teapot and a mug. I had Omar, got him a kite.";
    const flat = { "What it is": ["a teapot", "a mug", "a kite"], From: ["Dana", "me"], To: ["me", "Omar"] };
    // A small model reads "had" the other way round.
    const wrong: Each[] = [["Dana had me, a teapot", { From: ["me"], To: ["Dana"] }], ["Dana had me, a teapot and a mug", { From: ["me"], To: ["Dana"] }], ["I had Omar, got him a kite", { From: ["me"], To: ["Omar"] }]];
    expect((await readEach(text, flat, wrong)).lines).toEqual(["teapot + mug: Dana > me", "kite: me > Omar"]);
    const right = wrong.map(([words, details], at): Each => [words, at < 2 ? { From: ["Dana"], To: ["me"] } : details]);
    expect((await readEach(text, flat, right)).lines).toEqual(["teapot + mug: Dana > me", "kite: me > Omar"]);
    // Copied by itself, the mug is still in the words about the teapot.
    const short: Each[] = [["Dana had me, a teapot and a mug", { From: ["me"], To: ["Dana"] }], ["a mug", { From: ["me"], To: ["Dana"] }], ["I had Omar, got him a kite", { From: ["me"], To: ["Omar"] }]];
    expect((await readEach(text, flat, short)).lines).toEqual(["teapot + mug: Dana > me", "kite: me > Omar"]);
    // What has words of its own goes by those, wherever else it comes up.
    const twice = "Omar gave me a kite, I gave Omar a mug with a kite on it";
    expect((await readEach(twice, { "What it is": ["a kite", "a mug"], From: ["Omar", "me"], To: ["me", "Omar"] }, [["Omar gave me a kite", { From: ["Omar"], To: ["me"] }], ["I gave Omar a mug with a kite on it", { From: ["me"], To: ["Omar"] }]])).lines).toEqual(["kite: Omar > me", "mug: me > Omar"]);
    // "Me, gave me a teapot" does not say that I gave.
    const boss = "Secret Santa: Dana had me, gave me a teapot. I had Omar and gave him a kite";
    const its: Each[] = [["Dana had me, gave me a teapot", { From: ["Dana"], To: ["me"] }], ["I had Omar and gave him a kite", { From: ["me"], To: ["Omar"] }]];
    expect((await readEach(boss, { ...flat, "What it is": ["a teapot", "a kite"] }, its)).lines.map((one) => one.replace(/, .*/, ""))).toEqual(["teapot: Dana > me", "kite: me > Omar"]);
    const swap = "Office swap: Dana had me, gave me a teapot. I had Omar and gave him a kite";
    expect((await readEach(swap, { ...flat, "What it is": ["a teapot", "a kite"] }, its)).lines).toEqual(["teapot: Dana > me", "kite: me > Omar"]);
    const omar = "Drew names again, had Omar this year, a kite. A mug from Dana";
    expect((await readEach(omar, { "What it is": ["a kite", "a mug"], From: ["Dana", "Omar"], To: ["me", "Omar"] }, [["had Omar this year, a kite", { From: ["Omar"], To: ["me"] }], ["A mug from Dana", { From: ["Dana"], To: ["me"] }]])).lines).toEqual(["kite: me > Omar", "mug: Dana > me"]);
    // Where no names were drawn, whoever had somebody over gave them nothing.
    const over = "Dana had me over, a kite and a mug from me";
    expect((await readEach(over, { "What it is": ["a kite", "a mug"], From: ["me"], To: ["Dana"] }, [["Dana had me over, a kite", { From: ["me"], To: ["Dana"] }], ["a mug from me", { From: ["me"], To: ["Dana"] }]])).lines).toEqual(["kite + mug: me > Dana"]);
  });

  it("turns round what was told the other way when all was told at once", async () => {
    // The words say neither, and the first answer has everybody at the other end.
    const text = "Gifts so far. Omar: gloves. Dana + Lou: a toaster";
    const flat = { "What it is": ["gloves", "a toaster"], From: ["me"], To: ["Omar", "Dana", "Lou"] };
    const wrong: Each[] = [["Omar: gloves", { From: ["Omar"], To: ["me"] }], ["Dana + Lou: a toaster", { From: ["Dana", "Lou"], To: ["me"] }]];
    expect((await readEach(text, flat, wrong)).lines).toEqual(["gloves: me > Omar", "toaster: me > Dana + Lou"]);
    // With somebody at both ends, or somebody it does not have, it is the second answer that knows.
    expect((await readEach(text, { ...flat, From: ["me", "Omar"], To: ["Omar", "Dana", "Lou", "me"] }, wrong)).lines[0]).toBe("gloves: Omar > me");
    expect((await readEach("Gifts so far. Omar: gloves. A toaster from Dana + Lou", { "What it is": ["gloves", "a toaster"], From: ["Dana", "Lou"], To: ["me"] }, [["Omar: gloves", { From: ["Omar"], To: ["me"] }], ["A toaster from Dana + Lou", { From: ["Dana", "Lou"], To: ["me"] }]])).lines).toEqual(["gloves: Omar > me", "toaster: Dana + Lou > me"]);
    // Somebody the first answer read past is at neither end of it.
    expect((await readEach("Gifts so far. Dana: a toaster. Gloves for Omar", { "What it is": ["a toaster", "Gloves"], To: ["Omar"] }, [["Dana: a toaster", { From: ["Dana"], To: ["me"] }], ["Gloves for Omar", { From: ["me"], To: ["Omar"] }]])).lines).toEqual(["toaster: Dana > me", "Gloves: me > Omar"]);
    // Words that say it are believed more than the first answer.
    const said: Each[] = [["Omar gave me gloves", { From: ["Omar"], To: ["me"] }], ["a toaster for Dana", { From: ["me"], To: ["Dana"] }]];
    expect((await readEach("Omar gave me gloves, a toaster for Dana", { "What it is": ["gloves", "a toaster"], From: ["me"], To: ["Omar", "Dana"] }, said)).lines).toEqual(["gloves: Omar > me", "toaster: me > Dana"]);
  });

  it("leaves out what somebody got for themselves", async () => {
    for (const mine of ["me - a case of root beer", "and a case of root beer for myself", "treated us to a case of root beer"]) {
      const text = `Shopping done. Omar - gloves, Dana - a kite, ${mine}`;
      const its: Each[] = [["Omar - gloves", { From: ["me"], To: ["Omar"] }], ["Dana - a kite", { From: ["me"], To: ["Dana"] }], [mine, { From: ["me"], To: ["me"] }]];
      expect((await readEach(text, { "What it is": ["gloves", "a kite", "a case of root beer"], From: ["me"], To: ["Omar", "Dana"] }, its)).lines, mine).toEqual(["gloves: me > Omar", "kite: me > Dana"]);
    }
    // Got from nobody one knows, it was a present all the same.
    const lamp = "Swap at work: I got a desk lamp and nobody says who from. Dana got a kite from me";
    const both: Each[] = [["I got a desk lamp and nobody says who from", { From: ["me"], To: ["me"] }], ["Dana got a kite from me", { From: ["me"], To: ["Dana"] }]];
    expect((await readEach(lamp, { "What it is": ["a desk lamp", "a kite"], From: ["me"], To: ["me", "Dana"] }, both)).lines).toEqual(["desk lamp: ? > me", "kite: me > Dana"]);
    // And bought for somebody it does not name, it is from the one who writes.
    const necklace = "Found the necklace at last. Dana - a kite";
    expect((await readEach(necklace, { "What it is": ["the necklace", "a kite"], From: ["me"], To: ["Dana"] }, [["Found the necklace at last", { From: ["me"], To: ["me"] }], ["Dana - a kite", { From: ["me"], To: ["Dana"] }]])).lines).toEqual(["necklace: me > ?", "kite: me > Dana"]);
  });

  it("names people the way they were found, one by one", async () => {
    const text = "Mugs for Marcus and Leah, and Grandma Jo gave us a quilt";
    const flat = { "What it is": ["Mugs", "a quilt"], From: ["me", "Grandma Jo"], To: ["Marcus", "Leah", "us"] };
    expect((await readEach(text, flat, [["Mugs for Marcus and Leah", { From: ["me"], To: ["Marcus and Leah"] }], ["Grandma Jo gave us a quilt", { From: ["Grandma Jo"], To: ["me", "us"] }]])).lines).toEqual(["Mugs: me > Marcus + Leah", "quilt: Grandma Jo > us"]);
    // The one who writes is one of them.
    const both = "Dad got socks from Dana and me, and Mom gloves from both of us";
    const together: Each[] = [["Dad got socks from Dana and me", { From: ["Dana and me"], To: ["Dad"] }], ["Mom gloves from both of us", { From: ["both of us"], To: ["Mom"] }]];
    expect((await readEach(both, { "What it is": ["socks", "gloves"], From: ["Dana", "me", "us"], To: ["Dad", "Mom"] }, together)).lines).toEqual(["socks: Dana + me > Dad", "gloves: us > Mom"]);
    // "Us" is us, whoever else the answer has with me.
    const us = "Omar got a drum from the both of us, and Dana got us a weekend by the lake";
    const hats = "Omar got a vest off both of us, and Ruth had knitted hats for all three of us";
    const three: Each[] = [["Omar got a vest off both of us", { From: ["me", "Ruth"], To: ["Omar"] }], ["Ruth had knitted hats for all three of us", { From: ["Ruth"], To: ["me", "Omar"] }]];
    expect((await readEach(hats, { "What it is": ["a vest", "knitted hats"], From: ["me", "Ruth"], To: ["Omar", "me"] }, three)).lines).toEqual(["vest: us > Omar", "knitted hats: Ruth > us"]);
    const gave = "We gave Omar a real drum, and we've knitted Ruth a hat";
    const ours: Each[] = [["We gave Omar a real drum", { From: ["me", "Dana"], To: ["Omar"] }], ["we've knitted Ruth a hat", { From: ["me", "Dana"], To: ["Ruth"] }]];
    expect((await readEach(gave, { "What it is": ["a real drum", "a hat"], From: ["me", "Dana"], To: ["Omar", "Ruth"] }, ours)).lines).toEqual(["real drum: us > Omar", "hat: us > Ruth"]);
    const weekend: Each[] = [["Omar got a drum from the both of us", { From: ["me", "Dana"], To: ["Omar"] }], ["Dana got us a weekend by the lake", { From: ["Dana"], To: ["me", "Omar"] }]];
    expect((await readEach(us, { "What it is": ["a drum", "a weekend by the lake"], From: ["me", "Dana"], To: ["Omar", "me"] }, weekend)).lines).toEqual(["drum: us > Omar", "weekend by the lake: Dana > us"]);
    // With one thing alone it is just as easily read past.
    const one = async (text: string, From: string, To: string) => (await readEach(text, { "What it is": ["a lamp"], From: [From], To: [To] }, [])).lines;
    expect(await one("The neighbors left us a lamp on the step", "the neighbors", "me")).toEqual(["lamp: neighbors > us"]);
    expect(await one("Dana left us a mess, and me a lamp. She gave me Omar's", "Dana", "me")).toEqual(["lamp: Dana > me"]);
    expect(await one("We gave Ruth a lamp", "me", "Ruth")).toEqual(["lamp: us > Ruth"]);
    expect(await one("We got a tree at last, and I gave Ruth a lamp", "me", "Ruth")).toEqual(["lamp: me > Ruth"]);
    const two = { "What it is": ["a lamp", "a quilt"], From: ["The neighbors"], To: ["me"] };
    expect((await readEach("The neighbors left us a lamp and a quilt", two, new AssistantProblem("Unreadable.", { invalid: true }))).lines).toEqual(["lamp + quilt: neighbors > us"]);
    // "Me and us" is us, whatever the words of the note are.
    expect((await readEach("We unpacked Grandma Jo's quilt, the drum is Omar's", { "What it is": ["quilt", "drum"], From: ["Grandma Jo"], To: ["us", "Omar", "me"] }, [["We unpacked Grandma Jo's quilt", { From: ["Grandma Jo"], To: ["us", "me"] }], ["the drum is Omar's", { From: ["Grandma Jo"], To: ["Omar"] }]])).lines).toEqual(["quilt: Grandma Jo > us", "drum: Grandma Jo > Omar"]);
    // What we got says nothing about who has the other one.
    const mug = "Dana got us a kite and Ruth a mug";
    expect((await readEach(mug, { "What it is": ["a kite", "a mug"], From: ["Dana"], To: ["us", "Ruth"] }, [[mug, { From: ["Dana"], To: ["us"] }], [mug, { From: ["Dana"], To: ["Ruth"] }]])).lines).toEqual(["kite: Dana > us", "mug: Dana > Ruth"]);
    // Unless somebody else is named with us, or it is not me who has it.
    const more = "A drum from us and Dana for Omar, and Dana got us and Mia a kite";
    expect((await readEach(more, { "What it is": ["A drum", "a kite"], From: ["us", "Dana"], To: ["Omar", "us", "Mia"] }, [["A drum from us and Dana for Omar", { From: ["me", "Dana"], To: ["Omar"] }], ["Dana got us and Mia a kite", { From: ["Dana"], To: ["me", "Mia"] }]])).lines).toEqual(["drum: me + Dana > Omar", "kite: Dana > me + Mia"]);
    // "Everybody" is nobody once there are names, and by itself it is an answer.
    const cards = "Cards for everybody, Leo and Mia too, and a kite for Leo";
    const its = { "What it is": ["Cards", "a kite"], To: ["everybody", "Leo", "Mia"] };
    expect((await readEach(cards, its, [["Cards for everybody, Leo and Mia too", { To: ["everybody", "Leo", "Mia"] }], ["a kite for Leo", { To: ["Leo"] }]])).lines).toEqual(["Cards: ? > Leo + Mia", "kite: ? > Leo"]);
    expect((await readEach("Cards for everybody and a kite for Leo", { "What it is": ["Cards", "a kite"], To: ["Leo"] }, [["Cards for everybody", { To: ["everybody"] }], ["a kite for Leo", { To: ["Leo"] }]])).lines).toEqual(["Cards: ? > everybody", "kite: ? > Leo"]);
  });

  it("leaves out who only came along, whoever is made up, and who was left out", async () => {
    const text = "Nora drove me over. Grandma gave me her pie dish and Dad a knife, and everybody but Dad got a hug";
    const flat = { "What it is": ["her pie dish", "a knife"], From: ["Grandma", "Dad"], To: ["me"] };
    const { lines } = await readEach(text, flat, [["Grandma gave me her pie dish", { From: ["Grandma"], To: ["me", "Nora"] }], ["Dad a knife", { From: ["Dad", "Marcus"], To: ["me"] }]]);
    expect(lines).toEqual(["pie dish: Grandma > me", "knife: Dad > me"]);
    // Words the note does not have say nothing about anybody, and neither does a name it does not have.
    const madeUp: Each[] = [["Grandma and Nora gave me her pie dish", { From: ["Grandma", "Nora"], To: ["me"] }], ["Dad a knife", { From: ["Marcus"], To: ["me"] }]];
    expect((await readEach(text, flat, madeUp)).lines).toEqual(["pie dish: Grandma > me", "knife: ? > me"]);
    const socks = "Socks for everyone except Theo, a kite for Mia";
    expect((await readEach(socks, { "What it is": ["Socks", "a kite"], To: ["Mia"] }, [["Socks for everyone except Theo", { To: ["Theo", "Mia"] }], ["a kite for Mia", { To: ["Mia"] }]])).lines[0]).toBe("Socks + kite: ? > Mia");
    // One the first answer read past counts when the words about it name them, next to somebody it has as well.
    const saws: Each[] = [["Omar and Leah gave me a saw", { From: ["Omar", "Leah"], To: ["me"] }], ["Omar and I got Mia a sled", { From: ["Omar", "me"], To: ["Mia"] }]];
    expect((await readEach("Omar and Leah gave me a saw, and Omar and I got Mia a sled", { "What it is": ["a saw", "a sled"], From: ["Omar"], To: ["me", "Mia"] }, saws)).lines).toEqual(["saw: Omar + Leah > me", "sled: Omar + me > Mia"]);
    expect((await readEach("A drill from Omar and a saw from Leah", { "What it is": ["A drill", "a saw"], From: ["Omar"], To: ["me"] }, [["A drill from Omar", { From: ["Omar"], To: ["me"] }], ["a saw from Leah", { From: ["Leah"], To: ["me"] }]])).lines).toEqual(["drill: Omar > me", "saw: Leah > me"]);
  });

  it("lets \"him\" and \"she\" be somebody the note names elsewhere", async () => {
    const text = "Aunt Ruth and Paolo came for dinner. Omar n me gave her n Paolo a grill, and she slipped me a card";
    const flat = { "What it is": ["a grill", "a card"], From: ["Omar", "me"], To: ["Paolo", "me"] };
    const its: Each[] = [["Omar n me gave her n Paolo a grill", { From: ["Omar", "me"], To: ["Aunt Ruth", "Paolo"] }], ["she slipped me a card", { From: ["Aunt Ruth"], To: ["me"] }]];
    expect((await readEach(text, flat, its)).lines).toEqual(["grill: Omar + me > Aunt Ruth + Paolo", "card: Aunt Ruth > me"]);
    const both = "Aunt Ruth and Paolo came for dinner. She and Omar gave me a grill, and Omar gave me a card";
    expect((await readEach(both, { ...flat, From: ["Omar"], To: ["me"] }, [["She and Omar gave me a grill", { From: ["Aunt Ruth", "Omar"], To: ["me"] }], ["Omar gave me a card", { From: ["Omar"], To: ["me"] }]])).lines).toEqual(["grill: Aunt Ruth + Omar > me", "card: Omar > me"]);
    // Whoever "her" is did not give it, whatever the answer says besides.
    const nora = "Nora and Aunt Ruth came for dinner. Omar gave her a grill, and Dana a card";
    expect((await readEach(nora, { ...flat, From: ["Omar"], To: ["Dana"] }, [["Omar gave her a grill", { From: ["Omar", "Nora"], To: ["Aunt Ruth"] }], ["Dana a card", { From: ["Omar"], To: ["Dana"] }]])).lines).toEqual(["grill: Omar > Aunt Ruth", "card: Omar > Dana"]);
    // Without such a word, somebody who only stands somewhere else came along.
    const came = "Aunt Ruth and Paolo came for dinner. Omar gave Paolo a grill, and Dana a card";
    expect((await readEach(came, { ...flat, From: ["Omar"], To: ["Paolo", "Dana"] }, [["Omar gave Paolo a grill", { From: ["Omar"], To: ["Aunt Ruth", "Paolo"] }], ["Dana a card", { From: ["Omar"], To: ["Dana"] }]])).lines).toEqual(["grill: Omar > Paolo", "card: Omar > Dana"]);
    // "Niece Dana" at first and "Dana" then is the same person, also where the words about it have no name.
    const six = "Niece Dana turned six, and so did Omar. A drum for the two of them, and a kite for Omar";
    expect((await readEach(six, { "What it is": ["A drum", "a kite"], From: ["me"], To: ["Niece Dana", "Omar"] }, [["A drum for the two of them", { From: ["me"], To: ["Dana", "Omar"] }], ["a kite for Omar", { From: ["me"], To: ["Omar"] }]])).lines).toEqual(["drum: me > Dana + Omar", "kite: me > Omar"]);
    const niece = "A drum for niece Dana, and Omar gets a kite";
    expect((await readEach(niece, { "What it is": ["A drum", "a kite"], From: [], To: ["niece Dana", "Omar"] }, [["A drum for niece Dana", { To: ["Dana"] }], ["Omar gets a kite", { To: ["Omar"] }]])).lines).toEqual(["drum: ? > Dana", "kite: ? > Omar"]);
  });

  it("takes everybody in the brackets", async () => {
    const text = "Leo's bday loot: a scooter (us), a drum (Grandma + Omar), a kite (Dana)";
    const flat = { "What it is": ["a scooter", "a drum", "a kite"], From: ["us", "Grandma", "Omar", "Dana"], To: ["Leo"], Occasion: ["bday"] };
    const its: Each[] = [["a scooter (us)", { From: ["me"], To: ["Leo"] }], ["a drum (Grandma + Omar)", { From: ["Grandma"], To: ["Leo"] }], ["a kite (Dana)", { From: ["Dana"], To: ["Leo"] }]];
    expect((await readEach(text, flat, its)).lines).toEqual(["scooter: us > Leo, bday", "drum: Grandma + Omar > Leo, bday", "kite: Dana > Leo, bday"]);
    // What comes behind them says something else, and all brackets of a list have the same end in them.
    const more = "Leo's bday loot: a scooter (us), $20 (gram, she never misses one), a kite (Dana)";
    const sum: Each[] = [["a scooter (us)", { From: ["me"], To: ["Leo"] }], ["$20 (gram, she never misses one)", { From: ["me", "Dana"], To: ["Leo"] }], ["a kite (Dana)", { From: ["Dana"], To: ["Leo"] }]];
    expect((await readEach(more, { ...flat, "What it is": ["a scooter", "a kite"], From: ["us", "Dana"] }, sum)).lines).toEqual(["scooter: us > Leo, bday", "$20: gram > Leo, bday", "kite: Dana > Leo, bday"]);
    // The brackets around something else say nothing about anybody.
    expect((await readEach("Leo got a scooter (red + blue) from Grandma, a kite (Dana)", { ...flat, "What it is": ["a scooter", "a kite"], From: ["Grandma", "Dana"], Occasion: [] }, [["Leo got a scooter", { From: ["Grandma"], To: ["Leo"] }], ["a kite (Dana)", { From: ["Dana"], To: ["Leo"] }]])).lines).toEqual(["scooter: Grandma > Leo", "kite: Dana > Leo"]);
  });

  it("has what comes out of somebody's parcel from them", async () => {
    const flat = { "What it is": ["a kite", "a drum", "a coat"], From: ["me"], To: ["Leo", "Mia", "me"] };
    const its: Each[] = [["A kite for Leo", { From: ["me"], To: ["Leo"] }], ["a drum for Mia", { From: ["me"], To: ["Mia"] }], ["for me a coat that was Grandpa's", { From: ["Grandpa"], To: ["me"] }]];
    for (const [came, who] of [
      ["Grandma's box finally came.", "Grandma"],
      ["My mother's package showed up, half of it tape.", "mother"],
      ["Opened the box from Aunt Ruth.", "Aunt Ruth"],
      ["The parcel from Grandma and Omar was on the porch.", "Grandma + Omar"],
    ] as const)
      expect((await readEach(`${came} A kite for Leo, a drum for Mia, and for me a coat that was Grandpa's`, { ...flat, From: ["me", "Omar"] }, its)).lines, came).toEqual([`kite: ${who} > Leo`, `drum: ${who} > Mia`, `coat: ${who} > me`]);
    // Not from a shop or a country, not from whoever is to get it, and not when it has yet to be sent.
    for (const came of ["The box from Amazon came.", "A package from Ohio.", "Packed Grandma's box."]) expect((await readEach(`${came} A kite for Leo, a drum for Mia`, { "What it is": ["a kite", "a drum"], From: ["me"], To: ["Leo", "Mia"] }, its.slice(0, 2))).lines, came).toEqual(["kite: me > Leo", "drum: me > Mia"]);
    // What came before it, and what says itself who gave it, is none of it.
    const both = "A kite for Leo is wrapped. Then Grandma's box came, a drum for Mia, and I got Omar a mug";
    expect((await readEach(both, { "What it is": ["A kite", "a drum", "a mug"], From: ["me"], To: ["Leo", "Mia", "Omar"] }, [["A kite for Leo", { From: ["me"], To: ["Leo"] }], ["a drum for Mia", { From: ["me"], To: ["Mia"] }], ["I got Omar a mug", { From: ["me"], To: ["Omar"] }]])).lines).toEqual(["kite: me > Leo", "drum: Grandma > Mia", "mug: me > Omar"]);
    const hers = "The box from Omar came. A kite for Leo, and next week a drum for Omar";
    expect((await readEach(hers, { "What it is": ["A kite", "a drum"], From: ["Omar", "me"], To: ["Leo", "Omar"] }, [["A kite for Leo", { From: ["Omar"], To: ["Leo"] }], ["a drum for Omar", { From: ["me"], To: ["Omar"] }]])).lines).toEqual(["kite: Omar > Leo", "drum: me > Omar"]);
  });

  it("finds what was read past, and keeps it only when somebody goes with it", async () => {
    const wedding = "From Omar: $50. From Dana + Lou: a toaster, for the wedding.";
    const flat = { "What it is": ["a toaster"], From: ["Omar", "Dana", "Lou"], To: ["us"], Occasion: ["wedding"] };
    const its: Each[] = [["From Omar: $50", { From: ["Omar"], To: ["us"], Occasion: ["wedding"] }], ["From Dana + Lou: a toaster", { From: ["Dana", "Lou"], To: ["us"], Occasion: ["wedding"] }]];
    const { lines, asked } = await readEach(wedding, flat, its);
    expect(lines).toEqual(["$50: Omar > us, wedding", "toaster: Dana + Lou > us, wedding"]);
    expect(asked[1]?.text).toContain("<things>\n1. $50\n2. toaster\n</things>");
    // Nobody goes with it: then it was no present.
    expect((await readEach(wedding, flat, [["From Omar: $50", {}], its[1] as Each])).lines).toEqual(["toaster: Dana + Lou > us, wedding"]);
    // The model may pass over it, and what goes with the others stays.
    expect((await readEach(wedding, flat, [its[1] as Each], gift, () => 2)).lines).toEqual(["toaster: Dana + Lou > us, wedding"]);
    const goat = "Built them a bench. Her uncles gave them a goat.";
    const both: Each[] = [["Built them a bench", { From: ["me"], To: [] }], ["Her uncles gave them a goat", { From: ["Her uncles"], To: [] }]];
    expect((await readEach(goat, { "What it is": ["a bench"], From: ["me"] }, both)).lines).toEqual(["bench: me > ?", "goat: uncles > ?"]);
    // Whoever's tag it is: only one that goes from somebody to somebody has presents.
    expect((await readEach("$60 from Omar for the oil change", { "What was done": ["oil change"], Cost: ["$60"] }, [], own("car", { "What was done": "words", Cost: "words" }))).asked).toHaveLength(1);
  });

  it("lets what comes first go for all that follows", async () => {
    const xmas: Each[] = [["Dana - perfume", { From: ["me"], To: ["Dana"] }], ["Theo - a kite", { From: ["me"], To: ["Theo"], Occasion: ["Xmas"] }]];
    expect((await readEach("Xmas: Dana - perfume, Theo - a kite", { "What it is": ["perfume", "a kite"], From: ["me"], To: ["Dana", "Theo"], Occasion: ["Xmas"] }, xmas)).lines).toEqual(["perfume: me > Dana, Xmas", "kite: me > Theo, Xmas"]);
    // Said with one of them, it goes with that one.
    const bday: Each[] = [["a record for Omar's bday", { From: ["me"], To: ["Omar"], Occasion: ["bday"] }], ["a scarf for Nora", { From: ["me"], To: ["Nora"] }]];
    expect((await readEach("Got a record for Omar's bday and a scarf for Nora", { "What it is": ["a record", "a scarf"], From: ["me"], To: ["Omar", "Nora"], Occasion: ["bday"] }, bday)).lines).toEqual(["record: me > Omar, bday", "scarf: me > Nora"]);
    // However much of the note it is said with.
    const longer = bday.map(([words, details]): Each => [words, { ...details, ...(details.Occasion ? { Occasion: ["Omar's bday"] } : {}) }]);
    expect((await readEach("Got a record for Omar's bday and a scarf for Nora", { "What it is": ["a record", "a scarf"], From: ["me"], To: ["Omar", "Nora"], Occasion: ["bday"] }, longer)).lines).toEqual(["record: me > Omar, bday", "scarf: me > Nora"]);
    // Of two occasions, neither goes for what is said without one.
    const two: Each[] = [["a scarf for Mom", { To: ["Mom"], Occasion: ["Christmas"] }], ["a kite for Leo's birthday", { To: ["Leo"] }]];
    expect((await readEach("Christmas shopping: a scarf for Mom, and a kite for Leo's birthday", { "What it is": ["a scarf", "a kite"], To: ["Mom", "Leo"], Occasion: ["Christmas", "Leo's birthday"] }, two)).lines).toEqual(["scarf: ? > Mom, Christmas", "kite: ? > Leo"]);
    // Said with none of them, it goes for all as well.
    const none = bday.map(([words, { From, To }]): Each => [words, { From: From ?? [], To: To ?? [] }]);
    expect((await readEach("Got a record and a scarf for the two of them, for Christmas", { "What it is": ["a record", "a scarf"], Occasion: ["Christmas"] }, none.map(([, details]) => ["Got a record", { ...details, From: [], To: [] }]))).lines).toEqual(["record + scarf: ? > ?, Christmas"]);
  });

  it("says a price once for what it was paid for", async () => {
    const car = own("car", { "What was done": "words", Cost: "words" });
    const both = "New battery and new wipers, $210 for both";
    const flat = { "What was done": ["New battery", "new wipers"], Cost: ["$210"] };
    for (const costs of [[[], []], [["$210"], ["$210"]]]) expect((await readEach(both, flat, [["New battery", { Cost: costs[0] ?? [] }], ["new wipers", { Cost: costs[1] ?? [] }]], car)).lines).toEqual(["New battery + new wipers: $210"]);
    // A price that comes first is not one for everything after it.
    expect((await readEach("$60 oil change, then I looked at new tires", { "What was done": ["oil change", "looked at new tires"], Cost: ["$60"] }, [["$60 oil change", { Cost: ["$60"] }], ["looked at new tires", { Cost: [] }]], car)).lines).toEqual(["oil change: $60", "looked at new tires: "]);
    const apart: Each[] = [["Oil change, $60", { Cost: ["$60"] }], ["new tires, $240", { Cost: ["$240", "in a few words"] }]];
    expect((await readEach("Oil change, $60, and new tires, $240", { "What was done": ["Oil change", "new tires"], Cost: ["$60", "$240"] }, apart, car)).lines).toEqual(["Oil change: $60", "new tires: $240"]);
  });

  it("takes words only from what was found for the whole note", async () => {
    // Neither "early" nor "Christmas at Mom's" is what the note calls it.
    const [first, ...others] = [scarf, cookbook, socks];
    const said: Each[] = [[first?.[0] ?? "", { ...first?.[1], Occasion: ["Christmas at Mom's"] }], ...others.map(([words, details]): Each => [words, { ...details, Occasion: ["early"] }])];
    expect((await readEach(christmas, all, said)).lines).toEqual(["scarf: me > Mom, Christmas", "cookbook: Mom > me, Christmas", "socks: Nora > Dad, Christmas"]);
    expect((await readEach("Gave Dana earrings early, and Leo a kite", { "What it is": ["earrings", "a kite"], From: ["me"], To: ["Dana", "Leo"] }, [["Gave Dana earrings early", { From: ["me"], To: ["Dana"], Occasion: ["early"] }], ["Leo a kite", { From: ["me"], To: ["Leo"] }]])).lines).toEqual(["earrings: me > Dana", "kite: me > Leo"]);
  });

  it("keeps the things apart when a name in it is tied to the log", () => {
    const said: ReadDetail[] = [
      { tag: "gift", detail: "What it is", kind: "words", words: "scarf" },
      { tag: "gift", detail: "From", kind: "person", words: "Mom", set: 1 },
      { tag: "gift", detail: "To", kind: "person", words: "Theo", set: 2 },
    ];
    const mom = { id: "11111111-1111-4111-8111-111111111111", kind: "person" as const, name: "Mom", aliases: [], hint: null, placeId: null, located: false, medium: null };
    expect(tieDetails(said, [], [mom], {})).toEqual([
      { tag: "gift", detail: "What it is", words: "scarf", set: 0 },
      { tag: "gift", detail: "From", thingId: mom.id, set: 1 },
      { tag: "gift", detail: "To", words: "Theo", set: 2 },
    ]);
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

describe("presents that a first answer reads past", () => {
  const more = (text: string, found: string[] = [], people: string[] = []) => overlookedPresents(text, found, people).map(({ said }) => said);

  it("are sums that somebody gave", () => {
    expect(more("$40 from Aunt Carol and a card")).toEqual(["$40"]);
    expect(more("From Ruth: $200. From Omar + Lou: £50.")).toEqual(["$200", "£50"]);
    expect(more("She slipped me $20, and gvae Omar $5")).toEqual(["$20", "$5"]);
    expect(more("Cards: $20 - Ruth, $10 (gram), $5 (stamps)", [], ["Ruth"])).toEqual(["$20", "$10"]);
    // What something cost is none, and neither is what comes out of a machine.
    for (const text of ["A mug, $12, for Omar, and a kite for Leo", "Took $40 from the ATM", "Moved $300 from savings", "Gloves, $55, from Macy's", "$20 - parking"]) expect(more(text), text).toEqual([]);
  });

  it("are things that somebody gave outright, as far as the note says what", () => {
    expect(more("Her uncles gave them a goat.")).toEqual(["goat"]);
    expect(more("Omar sent me a tin of toffees and Dana built Leo a tree house")).toEqual(["tin of toffees", "tree house"]);
    expect(more("Omar's aunt brought us all a big tin of butter cookies and it was gone by noon")).toEqual(["big tin of butter cookies"]);
    expect(more("The crew had clubbed together for a sewing machine. The rest of us chipped in for two chairs, and Mia and I went halves on a lamp. The whole flat threw in to get him a hammock")).toEqual(["sewing machine", "chairs", "lamp", "hammock"]);
    expect(more("Grandma slipped me 20 bucks at the door and a hundred dollars from Uncle Lou came by mail")).toEqual(["20 bucks", "a hundred dollars"]);
    expect(more("Then Ruth handed me an envelope. Leo gave us a box.")).toEqual([]);
    expect(more("My brother rolled in a whole wheel of cheese for them. Omar had a proper felt hat for me, and Ruth brought some gloves for Leo")).toEqual(["whole wheel of cheese", "proper felt hat", "gloves"]);
    expect(more("Omar drove half the night with a telescope for Leo, and Ruth turned up with a whistle for her")).toEqual(["telescope", "whistle"]);
    expect(more("I sent him home with shortbread. Mrs. Lund sent us home with a dozen eggs, too")).toEqual(["shortbread", "dozen eggs"]);
    for (const text of ["Omar gave me a ride", "Dana gave us a tour of the place", "Mom sent me a picture of the dog", "Nora got us a table", "They sent him home with a fever", "The school sent Leo home with a note", "He turned up with a view of the lake", "He showed up with a ride for Omar", "She sat there with a sandwich for Omar", "He went in for a checkup", "I went in on a Sunday", "She had a question for me", "Omar brought a lasagna for us", "The doctor gave me a prescription", "He gave me a list of what is wrong with the soup", "The nurse gave him two pills"]) expect(more(text), text).toEqual([]);
  });

  it("are none that were found already, however they were called", () => {
    expect(more("Omar sent me a tin of toffees", ["toffees"])).toEqual([]);
    expect(more("Omar sent me a tin of toffees", ["big tin of toffees"])).toEqual([]);
    expect(more("From Ruth: $200, and she slipped me $20", ["$200"])).toEqual(["$20"]);
    // Each once, in the order the note has them.
    expect(more("Omar gave us a goat. From Ruth: $200. Dana sent us a lamb.")).toEqual(["goat", "$200", "lamb"]);
  });
});

describe("whoever only gets something", () => {
  const isOnlyNamed = (name: string, text: string) => onlyGetsSomething([name], text);

  it("was not there because of that", () => {
    for (const [name, text] of [
      ["Mom", "Shopping done!\nMom - slippers\nDad - a drill"],
      ["Dad", "xmas shopping done!! mom - robe, dad - fishing hat, sis - lip stuff"],
      ["Omar", "Presents so far: a kite for Leo, Dana + Omar: a gift card, Ruth = a teapot"],
      ["Dana", "Presents so far: a kite for Leo, Dana + Omar: a gift card, Ruth = a teapot"],
      ["Ruth", "Presents so far: a kite for Leo, Dana + Omar: a gift card, Ruth = a teapot"],
      ["Mom", "Shopping done!\nMom - slippers\nDad - a drill\nThen Dana came by and she had cake with me"],
      ["Dad", "Dad - coffee beans\nMom - slippers"],
      ["Leo", "Leo - lunch box, Mia - a kite"],
      ["Mom", "Mom - slippers, Dad - a drill, then lunch with Omar"],
      ["Mom", "Mom - slippers, the warm ones"],
      ["Grandma", "Leo turned six. A scooter (Grandma), a drum (Dana and Ruth), a kite (for Omar)"],
      ["Dana", "Leo turned six. A scooter (Grandma), a drum (Dana and Ruth), a kite (for Omar)"],
      ["Ruth", "Leo turned six. A scooter (Grandma), a drum (Dana and Ruth), a kite (for Omar)"],
      ["Omar", "Leo turned six. A scooter (Grandma), a drum (Dana and Ruth), a kite (for Omar)"],
      ["Ruth", "Leo turned six. A scooter (Grandma), a drum (from Dana and Ruth), $20 (Uncle Lou)"],
      ["Dana", "Leo turned six. A scooter (Grandma), a drum (from Dana and Ruth), $20 (Uncle Lou)"],
      ["Tess", "Mailed Tess\u2019s birthday parcel: a book about whales"],
      ["Aunt Carol", "Aunt Carol's Christmas box came at last, a tin of toffees for me"],
      ["Omar", "Ordered the good boots for Omar"],
      ["Ruth", "Wrapped two mugs for Omar and Ruth"],
      ["Mom", "Ordered slippers for Mom, she needs new ones"],
      ["Dana", "Got Dana a teapot for her birthday"],
      ["Mom", "bought my mom the blue scarf"],
      ["Rhys", "Rhys and Olwen sent a magic set"],
      ["Olwen", "Rhys and Olwen sent a magic set"],
      ["Sis", "Opened the box from home. My sis had put in a hat"],
      ["Grandma", "Boxing Day, already wearing the socks from Grandma"],
      ["Ruth", "Thank-you notes to write: Ruth (a teapot), Uncle Lou, Omar for the drill"],
      ["Uncle Lou", "Thank-you notes to write: Ruth (a teapot), Uncle Lou, Omar for the drill"],
      ["Omar", "Thank-you notes to write: Ruth (a teapot), Uncle Lou, Omar for the drill"],
      ["Dana", "wrote my thank yous to omar n dana"],
      ["Ruth", "Leo turned six.\nA drum - us\n$20 - Ruth, by mail"],
      ["Omar", "A kite came for Leo, Omar in the post again"],
      ["Omar", "Drew Omar for Secret Santa, and he wants nothing but socks"],
      ["Marcus", "Leo drew some kid called Marcus out of a hat, so a gift card it is"],
    ] as const)
      expect(isOnlyNamed(name, text), `${name} in ${text}`).toBe(true);
    // By any of their names, and the whole one counts before a part of it.
    expect(onlyGetsSomething(["Dana Whitfield", "Dana"], "Dana Whitfield - a drill\nWrapped it for Dana")).toBe(true);
    expect(onlyGetsSomething(["Dana Whitfield", "Dana"], "Dana Whitfield - a drill\nLunch with Dana")).toBe(false);
  });

  it("was there when the note says anything else of them", () => {
    for (const [name, text] of [
      ["Mom", "Shopping done with Mom!\nMom - slippers\nDad - a drill"],
      ["Dana", "Gave Dana the teapot"],
      ["Dana", "Got Dana a teapot for her birthday and she loved it"],
      ["Omar", "Ordered the good boots for Omar, then lunch at Omar's"],
      ["Annie", "Leo's bday at annies. A kite (us), a bike (Annie)"],
      ["Ruth", "Ruth brought a drum for Leo"],
      ["Ruth", "Ruth came by with a present from Omar"],
      ["Omar", "Dinner with Omar - noodles, as always"],
      ["Nora", "Dana gave me a scarf"],
      ["Dana", "Got Dana on the phone at last"],
      // A line about somebody need not be one of a list.
      ["Dana", "Dana - lunch at last, and the scarf is hers now"],
      ["Dana", "Dana: 40th birthday. Gave her the scarf"],
      ["Dana", "Dana - the scarf, and she loved it"],
      ["Omar", "Omar - came by with a drill for me\nRuth - slippers"],
      ["Dana", "Got Dana a teapot and gave it to her on the porch"],
      ["Leo", "Picked up Leo at noon"],
      ["Mom", "Wrote thank-you notes with Mom"],
      ["Ruth", "Thank-you notes at last, then cards with Dana and Ruth"],
      ["Omar", "Said thank you to Omar"],
      ["Omar", "Drew Omar and the dog on the porch"],
      ["Omar", "Secret Santa at Omar's"],
      ["Ben", "Quick visit from Ben, he left a scarf for Leo"],
      ["Omar", "Back from Omar's with a new scarf"],
      ["Ben", "Swapped presents with the crew (Ben, Dana). I got a mug"],
      ["Dana", "Swapped presents with the crew (Ben, Dana). I got a mug"],
      ["June", "The teacher (June) had mugs for all of us"],
      ["Omar", "I had drawn Omar for Secret Santa, and he unwrapped the mug and snorted"],
      ["Ruth", "Ruth sent me home with a jar of plums"],
      ["Ruth", "Ruth sent home a jar of plums with me"],
      ["Omar", "Omar sent back the wrong drill twice"],
      ["Dana", "Dana sent me the pics and lent me her gloves"],
    ] as const)
      expect(isOnlyNamed(name, text), `${name} in ${text}`).toBe(false);
  });

  it("comes off an entry about presents, by any of their names, and nothing else does", async () => {
    const people = [{ name: "Grandma Jo", aliases: [] }, { name: "Theresa Lund", aliases: ["Tess"] }, { name: "Dana Whitfield", aliases: [] }];
    const withThem = (name: string, medium?: "in_person" | "phone") => ({ kind: "person", role: "with", name, known: true, detail: medium ? { medium } : {} }) as unknown as ReadLink;
    const letters: OwnTag = { name: "letters", before: [], details: [{ name: "Who", kind: "person" }] };
    const left = async (text: string, links: ReadLink[], said: Record<string, string[]>, tag = "gift") => {
      const extract: Assistant["extract"] = async () => ({ value: { details: Object.entries(said).map(([detail, its]) => ({ detail, said: its })) }, model: null, usage: null });
      const part = { title: null, words: "", links, tags: [tag], details: [] };
      await detailParts({ provider: "test", model: "stand-in", extract }, text, [part], [letters], [], people);
      return part.links.map(({ role, name }) => `${role} ${name}`);
    };
    const boots = "Ordered the good boots for Dana";
    expect(await left(boots, [withThem("Dana Whitfield")], { "What it is": ["the good boots"], To: ["Dana"] })).toEqual([]);
    expect(await left(boots, [withThem("Dana Whitfield", "in_person")], { "What it is": ["the good boots"], To: ["Dana"] })).toEqual([]);
    // Whoever was called was called, whatever else there is of them.
    expect(await left(boots, [withThem("Dana Whitfield", "phone")], { "What it is": ["the good boots"], To: ["Dana"] })).toEqual(["with Dana Whitfield"]);
    // The way the note calls them.
    expect(await left("Already wearing the socks from Grandma", [withThem("Grandma Jo")], { "What it is": ["the socks"], From: ["Grandma"] })).toEqual([]);
    expect(await left("Mailed Tess a book", [withThem("Theresa Lund")], { "What it is": ["a book"], To: ["Tess"] })).toEqual([]);
    // Without anybody who gave or got it, or with another tag, that says nothing.
    expect(await left(boots, [withThem("Dana Whitfield")], { "What it is": ["the good boots"] })).toEqual(["with Dana Whitfield"]);
    expect(await left("Ordered stamps for Dana", [withThem("Dana Whitfield")], { Who: ["Dana"] }, "letters")).toEqual(["with Dana Whitfield"]);
    // A shop on such a list is where it was bought.
    const shop = { kind: "place", role: "at", name: "Target", known: false, detail: {} } as unknown as ReadLink;
    expect(await left("Shopping done!\nTarget - slippers for Dana", [shop], { "What it is": ["slippers"], To: ["Dana"] })).toEqual(["at Target"]);
  });
});
