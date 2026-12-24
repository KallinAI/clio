import type { SaidWhen } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { type Assistant, AssistantProblem, type AssistantRequest } from "../src/assist/provider.ts";
import { hinted, type OwnTag, partOfTag, whichFit, whichTags } from "../src/assist/tagging.ts";

/** What a note is tagged with: the model picks, looks at it once more, and rules have the last word. */

type Answer = { words: string; tag: string }[] | AssistantProblem;
type About = (note: string) => string[] | null;
/** `when` is what the second look says about the statements it is given, by a word in them, with the words in `copied`, and `about` what a note or a part of it is about. */
function standIn({ answer = [], when = {}, fits = [], about = () => [], copied = "" }: { answer?: Answer; when?: Record<string, SaidWhen["when"] | null>; fits?: string[] | null; about?: About; copied?: string }) {
  const asked: AssistantRequest[] = [];
  const assistant: Assistant = {
    provider: "test",
    model: "stand-in",
    extract: async (request) => {
      asked.push(request);
      if (answer instanceof AssistantProblem) throw answer;
      if (request.shape === "when") {
        const lines = /<statements>\n([\s\S]*?)\n<\/statements>/.exec(request.text)?.[1]?.split("\n") ?? [];
        const statements = lines.map((line, at) => ({ number: at + 1, words: copied, when: Object.entries(when).find(([word]) => line.includes(word))?.[1] ?? "never" }));
        return { value: { statements }, model: null, usage: null };
      }
      if (request.shape === "fits") {
        if (fits === null) throw new AssistantProblem("Unreadable.", { invalid: true });
        return { value: { tags: [...request.text.matchAll(/^(\d+)\. ([^,\n]+)/gm)].map(([, number, name = ""]) => ({ number: Number(number), for: "", tells: "", fits: fits.includes(name) })) }, model: null, usage: null };
      }
      if (request.shape === "about") {
        const picked = about(/<note>\n([\s\S]*?)\n<\/note>/.exec(request.text)?.[1] ?? "");
        if (picked === null) throw new AssistantProblem("Unreadable.", { invalid: true });
        const things = [...request.text.matchAll(/^\d+\. ([^,\n]+)/gm)].map(([, name = ""]) => name);
        return { value: { happened: "", about: picked.map((name) => things.indexOf(name) + 1) }, model: null, usage: null };
      }
      return { value: { tags: answer }, model: null, usage: null };
    },
  };
  return { assistant, asked };
}

async function tags(text: string, answer: Answer = [], own: OwnTag[] = [], when: Record<string, SaidWhen["when"] | null> = {}, fits: string[] | null = [], about: About = () => [], parts: string[] = [], isTitled = false) {
  const { assistant, asked } = standIn({ answer, when, fits, about });
  const found = await whichTags(assistant, text, own, [], { parts, isTitled });
  return { asked, found, got: found.map(({ tag }) => tag) };
}

/** The names that are to be picked from in a request, without the everyday things that are always among them. */
const pickedFrom = ({ text }: AssistantRequest) => [...text.matchAll(/^\d+\. ([^,\n]+), for /gm)].map(([, name]) => name);

describe("what a note is tagged with", () => {
  it("offers the tags of the log first, each with what it was used for, and then the usual ones", async () => {
    const { asked } = await tags("Planted the garlic", [], [{ name: "garden", before: ["The tomatoes are in the ground"] }, { name: "Gift", before: [] }]);
    const said = asked[0]?.instructions ?? "";
    expect(asked[0]?.shape).toBe("tags");
    expect(said).toContain(`- garden: used for "The tomatoes are in the ground"`);
    // Spelled the way it is in the log, and offered once.
    expect(said).toContain("- Gift: a present");
    expect(said).not.toContain("- gift:");
    expect(said.indexOf("- garden")).toBeLessThan(said.indexOf("- work"));
    // A trip that is over takes nothing new.
    expect((await tags("Landed in Tokyo", [{ words: "Landed in Tokyo", tag: "Japan 2018" }], [{ name: "Japan 2018", before: [] }])).got).toEqual([]);
  });

  it("takes only tags there are, each once, and three at most", async () => {
    const answer = [
      { words: "at the vet", tag: "#Pet" },
      { words: "at the vet", tag: "pet" },
      { words: "at the vet", tag: "animals" },
      { words: "$400", tag: "money" },
      { words: "limping", tag: "health" },
      { words: "drove", tag: "car" },
    ];
    expect((await tags("At the vet, $400, she was limping. Drove home.", answer)).got).toEqual(["pet", "money", "health"]);
  });

  it("does not take a word that only comes up for the thing itself", async () => {
    expect((await tags("Lost an hour on the way to work", [{ words: "on the way to work", tag: "work" }])).got).toEqual([]);
    expect((await tags("Drinks after work", [{ words: "Drinks after work", tag: "work" }])).got).toEqual([]);
    expect((await tags("The boss kept us after work", [{ words: "The boss kept us after work", tag: "work" }])).got).toEqual(["work"]);
    expect((await tags("Bought myself a lamp", [{ words: "Bought myself a lamp", tag: "gift" }])).got).toEqual([]);
    expect((await tags("Flat tire on the bike", [{ words: "Flat tire on the bike", tag: "car" }])).got).toEqual([]);
  });

  it("does not take the work somebody tells of on the phone for the writer's own, nor a feeling for being sick", async () => {
    for (const words of ["Dad called, stressed about work", "Long chat with Omar, work stress again"]) expect((await tags(words, [{ words, tag: "work" }])).got, words).toEqual([]);
    for (const words of ["Called my boss about work", "Stressed about work"]) expect((await tags(words, [{ words, tag: "work" }])).got, words).toEqual(["work"]);
    expect((await tags("So sick of this snow", [{ words: "So sick of this snow", tag: "health" }])).got).toEqual([]);
    expect((await tags("Sick all day", [{ words: "Sick all day", tag: "health" }])).got).toEqual(["health"]);
  });

  it("leaves out what somebody else did", async () => {
    const cake = "My sister Nora made the cake";
    expect((await tags(`Big day. ${cake}.`, [{ words: cake, tag: "cooking" }])).got).toEqual([]);
    expect((await tags("Priya and I made the cake", [{ words: "Priya and I made the cake", tag: "cooking" }])).got).toEqual(["cooking"]);
    expect((await tags("Made the cake for Leo", [{ words: "Made the cake", tag: "cooking" }])).got).toEqual(["cooking"]);
    const party = "The neighbors had a party until three";
    expect((await tags(party, [{ words: party, tag: "party" }])).got).toEqual([]);
    expect((await tags("The neighbors invited us to their party", [{ words: "invited us to their party", tag: "party" }])).got).toEqual(["party"]);
  });

  it("looks again when a note is long or speaks of another time", async () => {
    const marina = "Found a picture of me and Marcus from the summer we worked at the marina.";
    const said = [{ words: "worked at the marina", tag: "work" }];
    expect((await tags(marina, said, [], { job: "before" })).got).toEqual([]);
    expect((await tags(marina, said, [], { job: "today" })).got).toEqual(["work"]);
    const { asked } = await tags("Stayed until eight, the boss wants it by Monday", [{ words: "the boss wants it by Monday", tag: "work" }]);
    expect(asked.map(({ shape }) => shape)).toEqual(["tags"]);

    const long = `${"We sat on the porch and talked about nothing much. ".repeat(4)}Biscuit chased a squirrel. Booked the cabin for May, and thought about visiting Grandpa.`;
    const found = [{ words: "Biscuit chased a squirrel", tag: "pet" }, { words: "visiting Grandpa", tag: "travel" }];
    expect((await tags(long, found, [], { pet: "today", trip: "later" })).got).toEqual(["pet"]);
    // Booking one is something done that day.
    expect((await tags(long, [{ words: "Booked the cabin for May", tag: "travel" }], [], { trip: "later" })).got).toEqual(["travel"]);
  });

  it("asks about what it read past, when the words nearly always mean a tag", async () => {
    const asks = async (text: string) => /<statements>\n([\s\S]*?)\n</.exec((await tags(text)).asked.find(({ shape }) => shape === "when")?.text ?? "")?.[1] ?? null;
    const party = "1. The writer was at a party or a celebration.";
    const present = "1. Somebody was given a present, or the writer bought one.";
    // On such a day there may be presents, too.
    for (const text of ["Sarah's bday dinner, huge mess", "Birthday for Chloe, loud but fun", "Aisha's B-day, took her out", "Mom's 60th. Dad cried."]) expect(await asks(text), text).toBe(`${party}\n${present.replace("1.", "2.")}`);
    expect(await asks("Leo's birthday is on Friday")).toBe(present);
    // This one is a present without asking.
    for (const text of ["Got a card for Mom's birthday", "Walked by Dana's 3rd floor window"]) expect(await asks(text), text).toBeNull();
    for (const text of ["bought mark those weird coasters again", "Got the book from Chloe, the blue one", "gave tom the vinyl record", "mom sent flowers", "Aunt Carol mailed us a card", "Wrapped up the soap for Mrs. Lind, just because"]) expect(await asks(text), text).toBe(present);
    for (const text of ["Bought myself a winter coat", "Got a cheap one from the shop", "Gave Dana a ride home", "Got a call from Chloe", "got home a bit late", "Gave Leo a bath", "Sent Dad a picture of it", "The train stood still and they gave everybody a banana", "Wrapped the leftovers in foil"])
      expect(await asks(text), text).toBeNull();
    const cooked = "1. The writer cooked or baked something.";
    for (const text of ["Made soup and watched the rain", "Quiet night. We made pancakes.", "Baking all afternoon"]) expect(await asks(text), text).toBe(cooked);
    for (const text of ["Dad made soup", "Half asleep in front of a baking show", "Made a mess of it"]) expect(await asks(text), text).toBeNull();
    expect(await asks("Another night shift behind me")).toBe("1. There was something at the writer's job.");
    const away = "1. The writer was away on a trip, or booked one.";
    for (const text of ["Weekend trip with Mike and Tom", "Drove up to Duluth after work", "Took the night train to Milwaukee", "took a bus down to the Dells"]) expect(await asks(text), text).toBe(away);
    for (const text of ["Tripped over the cat", "Drove to Mom's", "Drove to work", "Took the bus to the office", "Rode to Montrose Beach and back"]) expect(await asks(text), text).toBeNull();
  });

  it("asks whenever a note has a sign of a present", () => {
    const signs = (text: string) => hinted(text).filter(({ tag }) => tag === "gift").length > 0;
    for (const text of [
      // To somebody without a name.
      "Dana left us a basket of lemons",
      "Omar gave me his old binoculars",
      "Mom gvae me the good scissors",
      "Nora slipped him $20",
      "Uncle Lou carved them a duck",
      "The guys brought us all a tin of toffees",
      "Grandma knit me two hats",
      // Without an article.
      "Omar got me socks",
      "She sent us fancy lemons",
      "gave me n Omar matching mugs",
      "Aunt Ruth sent me home with half a pie",
      // To somebody of the family, or bought for them.
      "Found a lamp for my sister",
      "Ordered the boots for dad",
      "She came by with two jars of honey for us",
      "Wrapped a puzzle for Leo",
      // Words for giving presents.
      "Drew names at dinner",
      "Secret santa got silly",
      "The white elephant thing went on for hours",
      "Everybody chipped in",
      "We all went in on a hammock",
      "Wrote thank-you cards until ten",
      "The loot: a kite",
      "Unwrapped the last one at noon",
      "A gift card, again",
      "Ruth's birthday present came",
      "Christmas shopping, half done",
      "xmas shoping done",
      "A parcel from Aunt Ruth",
      "Grandma wants me to have the clock",
      "Everyone in flat 6 threw in for a lava lamp",
      // What came, and from whom.
      "Opened Mum's parcel at six, in my dressing gown",
      "A care package on the step",
      "A box of plums by the door with a note from Mrs. Lund",
      // On such a day there most often are some.
      "omars bday. a lava lamp and we all stared at it",
      "Boxing Day at Dad's, he wore the new vest all through lunch",
      "Mother's Day. Left a birdhouse on her post",
      "Leo turned five. A dinosaur that roars",
      "Nadia's 40th, and then I told her: Kyoto",
      "Slippers under the tree, just what I wanted",
      "There was a jar of beets on our step",
      "Back at the desk: basket of pears from a client",
      "My neighbor brings me bread, still warm",
      // What food is made with, or on, lasts.
      "Dad got Mom a pizza oven",
      "Omar sent us a bread knife",
      "They gave us a sandwich press",
      "We went in on a hammock for Karen",
      "Baby shower for Ruth, she put the blanket right on her belly",
      // Who gets what, under one of these days.
      "Christmas is sorted. Mom - slippers, Omar - a kite",
      "Leo turned six. A scooter (Grandma), a drum (Dana)",
      "Mother's Day: tulips for Mom, a card for Grandma",
    ])
      expect(signs(text), text).toBe(true);
    for (const text of [
      "Omar gave me a ride",
      "Dana gave me his cold",
      "Mom gave us directions",
      "He gave me chills",
      "The ghost story gave them goosebumps",
      "She sent me home early",
      "Omar made us a curry",
      "They got us through customs",
      "Got me through the week",
      "The long haul to Denver",
      "Found a table for two",
      "Nora got us a table",
      "Dana sent me a picture of it",
      // One thing for one day is no list, and nobody is called Thanksgiving.
      "Staying home for Thanksgiving, and off to Ruth's for New Year's",
      "We drive up for Thanksgiving. New Year's: at home.",
      "Mom - slippers, Omar - a kite",
      "They threw in the towel",
      "Dana's 3rd street place",
      "She turned around",
      "Omar sends me updates",
      "Omar gave me a list of what is wrong with the soup",
      "The doctor gave me a prescription",
      "They gave us one patient each",
      // Handed to somebody to eat or drink, there and then.
      "They brought Dad the wrong steak twice",
      "I gave her a sherry and the last of the gingerbread",
      "So I bought her a soda at the canteen",
      "Ruth came straight from work and brought him a cheeseburger",
      "I gave him my tamales",
      "Dana made me a sandwich",
      "Omar sent me two minutes of the play",
      "She gave me three new exercises",
      "I went in on the bus",
      "We went in on a Sunday",
    ])
      expect(signs(text), text).toBe(false);
  });

  it("knows what only sounds like a present", async () => {
    const only = async (words: string) => (await tags(words, [{ words, tag: "gift" }])).got.includes("gift");
    for (const words of ["Omar lent me his ladder", "Borrowed a tent for the weekend", "Might make Mom a step stool", "A teapot? She has nine", "Dana gave me his cold", "Omar gave us a tour", "Got myself a coat"]) expect(await only(words), words).toBe(false);
    for (const words of ["Omar gave me the ladder he had lent me", "Got Mom a stool, she wants one for the kitchen", "Grandma wants me to have the clock", "Dana gave me his bike", "Omar gave us a table lamp", "Dana gave me a coffee table"]) expect(await only(words), words).toBe(true);
    // The words the second look copies have to hold as well.
    const looked = async (words: string) => {
      const { assistant } = standIn({ when: { present: "today" }, copied: words });
      return (await whichTags(assistant, "Omar brought us a crate. He lent me his ladder too.", [])).map(({ tag }) => tag);
    };
    expect(await looked("Omar brought us a crate")).toEqual(["gift"]);
    expect(await looked("He lent me his ladder")).toEqual([]);
    // Whose day it was is no reason against a list of what they got.
    const { assistant } = standIn({ when: { present: "today" }, copied: "Leo's 6th birthday." });
    expect((await whichTags(assistant, "Leo's 6th birthday.\nTool belt - us\nA drum - Ruth", [])).map(({ tag }) => tag)).toContain("gift");
  });

  it("takes more than the day itself for a present", async () => {
    const looked = async (text: string, copied: string, when: SaidWhen["when"] = "today") => (await whichTags(standIn({ when: { present: when }, copied }).assistant, text, [])).map(({ tag }) => tag);
    for (const [text, copied, when] of [
      ["Sarah's bday tonight. Tried that new place on the corner.", "Sarah's bday tonight.", "today"],
      ["Mom's 60th, and Dad cried", "Mom's 60th", "today"],
      ["Mom's 60th, and the candles would not light", "the candles would not light", "today"],
      ["Merry Christmas! The oven broke.", "Merry Christmas!", "today"],
      ["Mom called, she turned sixty and had a good laugh about it", "she turned sixty", "today"],
      ["Phoned Grandpa for his birthday. He told the one about the lake.", "Phoned Grandpa for his birthday.", "today"],
      ["Two days to Christmas and I bought myself a roasting pan", "I bought myself a roasting pan", "today"],
      ["Leo's birthday. The cake was supposed to be a fox.", "The cake was supposed to be a fox", "today"],
      ["Before Christmas the shops are full. Saw a teapot, maybe for Ruth, but I bought only soup.", "Saw a teapot, maybe for Ruth, but I bought only soup", "today"],
      ["Before Christmas the shops are full. Saw a teapot, maybe for Ruth?", "Saw a teapot", "today"],
      ["Omar's wedding is in May. Tried on the suit for Omar's wedding.", "Tried on the suit for Omar's wedding.", "today"],
      ["Card from the Abbotts in the mail, and the xmas lights are up", "Card from the Abbotts in the mail", "today"],
      ["The post office before Christmas! I picked up the package for Mrs. Lund.", "I picked up the package for Mrs. Lund.", "today"],
      ["210 parcels on my round, and Christmas is not over", "210 parcels on my round", "today"],
      ["So many parcels before Christmas, and none for me", "none for me", "today"],
      ["Before Christmas the shops are full. I bought only soup.", "I bought only soup.", "today"],
      ["Off to Mom's for Christmas. Made a shopping list and ordered the tart pan.", "Made a shopping list and ordered the tart pan.", "today"],
      ["Mom's birthday is next week and there is a cabin she likes", "there is a cabin she likes", "later"],
      // Nobody is called Christmas, so this is no list of who gets what.
      ["Staying home for Thanksgiving, and off to Ruth's for Christmas", "off to Ruth's for Christmas", "later"],
    ] as const)
      expect(await looked(text, copied, when), copied).not.toContain("gift");
    for (const [text, copied, when] of [
      ["Dad's birthday, the cordless drill was a hit", "the cordless drill was a hit", "today"],
      ["Christmas morning: Leo screamed when he saw the bike", "Leo screamed when he saw the bike", "today"],
      ["Our anniversary is on Friday. The bracelet is ordered and hidden.", "The bracelet is ordered and hidden", "later"],
      ["Christmas. Card from Grandma with $20 in it.", "Card from Grandma with $20 in it", "today"],
      ["My Christmas shopping list is done, all of it", "My Christmas shopping list is done", "today"],
      ["Mom's birthday. The pizza oven was a hit", "The pizza oven was a hit", "today"],
      ["Mom's birthday. The cake stand was a hit", "The cake stand was a hit", "today"],
      ["Mom's birthday, and the cookies were her present", "the cookies were her present", "today"],
      // The next sentence is another matter.
      ["Dad's birthday. The drill was a hit. Maybe the lake tomorrow?", "The drill was a hit.", "today"],
      ["Dad's birthday. The drill was a hit. Maybe the lake tomorrow?", "The drill was a hit", "today"],
      // Any other sign of one, and the words are believed.
      ["Mom's birthday is next week. A parcel to Ruth went out, too.", "Mom's birthday is next week.", "later"],
    ] as const)
      expect(await looked(text, copied, when), copied).toContain("gift");
    // Nor is there a way around it for what somebody wears there.
    expect((await tags("Picked up the suit for Omar's wedding")).got).toEqual([]);
    expect((await tags("Bought Ruth a dress for her graduation")).got).toEqual(["gift"]);
    // One thing in question leaves the others as they are.
    const haul = "birthday haul: a lamp from omar, a candle from ruth, socks w no name on them??";
    expect((await tags(haul, [{ words: haul, tag: "gift" }])).got).toEqual(["gift"]);
    expect((await tags("Ideas for Dad, he has it all: a lamp?", [{ words: "he has it all: a lamp?", tag: "gift" }])).got).toEqual([]);
    expect((await tags("Is that the lamp from Omar? It went missing in spring", [{ words: "Is that the lamp from Omar?", tag: "gift" }])).got).toEqual([]);
    // Whoever is visited may well be brought something.
    expect((await tags("Visited Grandma, brought her lilies", [{ words: "Visited Grandma, brought her lilies", tag: "gift" }])).got).toEqual(["gift"]);
    expect((await tags("Visited Grandma for her birthday", [{ words: "Visited Grandma for her birthday", tag: "gift" }])).got).toEqual([]);
  });

  it("knows whoever says thank you for something was given it", async () => {
    for (const text of ["Thank-you notes: Ruth for the quilt, Omar (mugs)", "Wrote my thank you letters. Ruth, for a teapot", "Thank-yous done. Omar (mugs), Ruth (a quilt)"]) expect((await tags(text)).got, text).toEqual(["gift"]);
    for (const text of ["Dana said thank you for coming", "Thank you, universe, for coffee", "Bought thank-you cards"]) expect((await tags(text)).got, text).not.toContain("gift");
  });

  it("keeps the tag when only one of several was given long before", async () => {
    const text = `${"We sat on the porch and talked about nothing much. ".repeat(4)}Omar gave me a kite. I gave him a drum. Mom still wears the scarf I gave her in 2019.`;
    const [kite, drum, scarf] = ["Omar gave me a kite", "I gave him a drum", "the scarf I gave her in 2019"].map((words) => ({ words, tag: "gift" })) as [{ words: string; tag: string }, { words: string; tag: string }, { words: string; tag: string }];
    const got = async (answer: { words: string; tag: string }[], copied: string) => {
      const { assistant } = standIn({ answer, when: { present: "before" }, copied });
      return (await whichTags(assistant, text, [])).map(({ tag }) => tag);
    };
    expect(await got([kite, drum, scarf], scarf.words)).toEqual(["gift"]);
    // Only one was found, and the rest of the note has signs of others.
    expect(await got([scarf], scarf.words)).toEqual(["gift"]);
    const jam = "Omar knocked with a jar of jam for us. I had nothing for him, so he got the toffees Ruth had given me for Christmas";
    const toffees = { words: "the toffees Ruth had given me for Christmas", tag: "gift" };
    const looked = async (note: string, copied: string) => (await whichTags(standIn({ answer: [toffees], when: { present: "before" }, copied }).assistant, `${note}. ${"It rained and we talked about nothing much. ".repeat(4)}`, [])).map(({ tag }) => tag);
    expect(await looked(jam, toffees.words)).toContain("gift");
    expect(await looked("Ate the toffees Ruth had given me for Christmas", toffees.words)).not.toContain("gift");
    expect(await looked(jam, "")).not.toContain("gift");
    // It speaks of all of them, or says nothing about which.
    expect(await got([kite, scarf], "Omar gave me a kite, and the scarf I gave her in 2019")).toEqual([]);
    expect(await got([kite, scarf], "")).toEqual([]);
  });

  it("takes what was only just before for what the note is about", async () => {
    const said = [{ words: "the Swift concert", tag: "concert" }];
    expect((await tags("Went to the Swift concert last night", [], [], { music: "before" })).got).toEqual(["concert"]);
    expect((await tags("Heard a song from the Swift concert", [], [], { music: "before" })).got).toEqual([]);
    // Not where it speaks of long ago as well.
    expect((await tags("Dana came by last night. She has a photo from the Swift concert, back when we worked at the marina.", said, [], { music: "before" })).got).toEqual([]);
  });

  it("leaves out a dish of somebody else, and what somebody else needs done", async () => {
    expect((await tags("Big spread, Mom's lasagna", [{ words: "Mom's lasagna", tag: "cooking" }])).got).toEqual([]);
    expect((await tags("Made Mom's lasagna", [{ words: "Made Mom's lasagna", tag: "cooking" }])).got).toEqual(["cooking"]);
    expect((await tags("Call with Carol, she needs a new plumber", [{ words: "she needs a new plumber", tag: "home" }])).got).toEqual([]);
    expect((await tags("The plumber came, he has to order a part for our sink", [{ words: "he has to order a part for our sink", tag: "home" }])).got).toEqual(["home"]);
  });

  it("asks whether a tag of your own fits, going by what it was used for", async () => {
    const own = [{ name: "garden", before: ["The tomatoes are in the ground"] }, { name: "birthday", before: ["Dinner at Joe's with Grandma"] }];
    const { asked, got } = await tags("Short rib at Joe's", [{ words: "at Joe's", tag: "birthday" }], own, {}, []);
    expect(got).toEqual([]);
    expect(asked.map(({ shape }) => shape)).toEqual(["tags", "fits"]);
    expect(asked[1]?.text).toContain(`2. birthday, on the note "Dinner at Joe's with Grandma"`);
    expect((await tags("Theo turned forty", [{ words: "turned forty", tag: "birthday" }], own, {}, ["birthday"])).got).toEqual(["birthday"]);
    // The first look may not have thought of it. Yours come before the usual ones.
    expect((await tags("Theo turned forty, so we got him a kite", [{ words: "got him a kite", tag: "gift" }], own, {}, ["birthday"])).got).toEqual(["birthday", "gift"]);
    expect((await tags("Pulled weeds", [], own, {}, null)).got).toEqual([]);
    // The usual ones are known, however often you used them.
    expect((await tags("Got Dana a lamp", [{ words: "Got Dana a lamp", tag: "gift" }], [{ name: "gift", before: ["A kite for Leo"] }])).asked.map(({ shape }) => shape)).toEqual(["tags"]);
  });

  it("goes by what you say a tag is for, and by nothing else then", async () => {
    const own = [{ name: "dream", about: "dreams I had at night", before: ["Late for the exam again"] }, { name: "garden", before: ["The tomatoes are in the ground"] }];
    const { asked, got } = await tags("The office was underwater", [], own, {}, [], () => ["dream"]);
    expect(got).toEqual(["dream"]);
    expect(asked.map(({ shape }) => shape)).toEqual(["about", "tags", "fits"]);
    expect(asked[0]?.text).toContain("1. dream, for dreams I had at night\n2. a meal, or something to eat or drink\n");
    // Neither its name nor what has it is a reason for it anywhere else.
    for (const { instructions, text } of asked.slice(1)) expect(`${instructions}\n${text}`).not.toContain("dream");
    expect((await tags("Late for the exam again", [{ words: "Late for the exam", tag: "dream" }], own, {}, ["dream"])).got).toEqual([]);
    // One of the usual ones that means something of their own is no usual one any more: no rule here knows better.
    const gift = [{ name: "gift", about: "presents I gave, not the ones I got", before: [] }];
    const present = await tags("Dana got me a kite for my birthday", [{ words: "Dana got me a kite", tag: "gift" }], gift);
    expect(present.got).toEqual([]);
    expect(present.asked.find(({ shape }) => shape === "tags")?.instructions).not.toContain("- gift");
    expect((await tags("Got Dana a kite for her birthday", [], gift)).got).toEqual([]);
    expect((await tags("Got Dana a kite for her birthday", [], gift, {}, [], () => ["gift"])).got).toEqual(["gift"]);
    // A year in the name does not mean that it is over, once they say what it is for.
    expect((await tags("Found us a flat near the river", [], [{ name: "Lisbon 2027", about: "planning our trip to Lisbon", before: [] }], {}, [], () => ["Lisbon 2027"])).got).toEqual(["Lisbon 2027"]);
  });

  it("finds the entry of a note that a tag with a purpose belongs on", async () => {
    const own = [{ name: "birds", about: "birds I saw, and where", before: [] }, { name: "balcony", about: "what I do on the balcony", before: [] }];
    const parts = ["Chicken wings at Joe's.", "A heron stood by the pond.", "Repotted the basil, and an owl looked on."];
    const about = (note: string) => [...(/heron|owl/.test(note) ? ["birds"] : ["a meal"]), ...(/basil/.test(note) ? ["balcony"] : [])];
    const { asked, found } = await tags(parts.join(" "), [{ words: "Repotted the basil", tag: "home" }, { words: "Joe's", tag: "party" }], own, {}, [], about, parts);
    // The whole note says which, and then each entry is asked about those alone.
    expect(asked.map(({ shape }) => shape)).toEqual(["about", "about", "about", "about", "tags"]);
    // Three tags on one note at most, and one that is there twice counts once.
    expect(found).toEqual([{ words: parts[1], tag: "birds" }, { words: parts[2], tag: "birds" }, { words: parts[2], tag: "balcony" }, { words: "Repotted the basil", tag: "home" }]);
    const its = parts.map((words, at) => ({ title: at === 0 ? "The heron and the owl" : null, words, names: [] }));
    expect(found.map((one) => partOfTag(one, its))).toEqual([1, 2, 2, 2]);
    // What a sentence by itself sounds like does not count, and what only shows in all of it goes on the first.
    const alone = (note: string) => (note === parts.join(" ") ? ["balcony"] : ["birds"]);
    const all = await tags(parts.join(" "), [], own, {}, [], alone, parts);
    expect(all.found).toEqual([{ words: parts[0], tag: "balcony" }]);
    expect((await tags(parts.join(" "), [], own, {}, [], () => [], parts)).asked.map(({ shape }) => shape)).toEqual(["about", "tags"]);
  });

  it("puts on nothing that you said the purpose of when the answer makes no sense", async () => {
    const own = [{ name: "birds", about: "birds I saw, and where", before: [] }];
    expect((await tags("A heron", [], own, {}, [], () => null)).got).toEqual([]);
    // A number that is not there, one of the everyday things, and the same one twice.
    expect((await tags("A heron", [], own, {}, [], () => ["no such thing", "work", "birds", "birds"])).got).toEqual(["birds"]);
    // Three on one note at most, also of these.
    const names = ["one", "two", "three", "four"];
    expect((await tags("A heron", [], names.map((name) => ({ name, about: "something", before: [] })), {}, [], () => names)).got).toEqual(["one", "two", "three"]);
  });

  it("goes by what a book or a film is about, for a tag that is for such, when one comes up", async () => {
    const own = [
      { name: "war", about: "books and films about a war", before: [] },
      { name: "runs", about: "my runs and how far", before: [] },
      { name: "sea", about: "anything about the sea, novels too", before: [] },
    ];
    const text = "Watched Dunkirk with Omar";
    const plain = await tags(text, [], own, {}, [], () => ["war", "sea"]);
    expect(plain.asked.map(({ shape }) => shape)).toEqual(["about", "tags"]);
    const { asked, got } = await tags(text, [], own, {}, [], () => ["runs", "war", "sea"], [], true);
    // A book on running is none of my runs, so that one is asked about without it.
    expect(asked.map((one) => [one.shape, one.shape === "about" ? pickedFrom(one) : []])).toEqual([["about", ["war", "sea"]], ["about", ["runs"]], ["tags", []]]);
    expect(asked[0]?.instructions).toContain("go by what that one is about");
    for (const { instructions } of [...plain.asked, ...asked.slice(1)]) expect(instructions).not.toContain("go by what that one is about");
    expect(got).toEqual(["war", "sea", "runs"]);
    // With nothing of one sort there is one request.
    expect((await tags(text, [], own.slice(0, 1), {}, [], () => ["war"], [], true)).asked.map(({ shape }) => shape)).toEqual(["about", "tags"]);
    expect((await tags(text, [], own.slice(1, 2), {}, [], () => [], [], true)).asked.map(({ shape }) => shape)).toEqual(["about", "tags"]);
  });

  it("knows a tag for books, films and the like by what it is for", async () => {
    const isForTitles = async (about: string) => (await tags("Watched Dunkirk", [], [{ name: "it", about, before: [] }], {}, [], () => [], [], true)).asked[0]?.instructions.includes("go by what that one is about");
    for (const about of ["what I read about space", "Novels set in Chicago", "horror movies", "sci-fi", "anything on TV with a detective", "memoirs", "a documentary on food", "songs that make me cry", "board games with Theo", "love stories"]) expect(await isForTitles(about), about).toBe(true);
    for (const about of ["my runs and how far", "water in the kitchen", "when I got angry", "fantasy football", "dreams I had at night", "bookings and tickets", "what I planted"]) expect(await isForTitles(about), about).toBe(false);
  });

  it("leaves a tag to you that you want to put on yourself, also one of the usual ones", async () => {
    const own = [{ name: "Money", byHand: true, before: ["Paid the rent"] }, { name: "gift", byHand: true, before: [] }, { name: "secret", byHand: true, about: "what nobody else knows", before: [] }, { name: "garden", before: ["The tomatoes are in the ground"] }];
    const said = [{ words: "Got Dana a kite for her birthday", tag: "gift" }, { words: "after the taxes", tag: "money" }, { words: "Got Dana a kite", tag: "secret" }];
    const { asked, got } = await tags("Got Dana a kite for her birthday, after the taxes", said, own, { money: "today", gift: "today" }, ["secret"], () => ["secret"]);
    expect(got).toEqual([]);
    expect(asked.map(({ shape }) => shape)).toEqual(["tags", "fits"]);
    for (const name of ["money", "gift", "secret"]) expect(asked[0]?.instructions, name).not.toMatch(new RegExp(`^- ${name}`, "im"));
    expect(asked[1]?.text).toContain("1. garden");
    expect(asked[1]?.text).not.toContain("2.");
  });

  it("asks about all the tags with a purpose at once, however seldom they are used", async () => {
    const used = Array.from({ length: 8 }, (_, at) => ({ name: `used ${at}`, before: ["Something"] }));
    const meant = Array.from({ length: 25 }, (_, at) => ({ name: `meant ${at}`, about: "something", before: [] }));
    const { asked } = await tags("A quiet day", [], [...used, ...meant]);
    const names = (shape: string) => [...(asked.find((one) => one.shape === shape)?.text.matchAll(/^\d+\. ([^,\n]+)/gm) ?? [])].map(([, name]) => name);
    expect(names("about").slice(0, 25)).toEqual(meant.map(({ name }) => name));
    expect(names("fits")).toEqual(used.slice(0, 6).map(({ name }) => name));
  });

  it("asks about a word the first look read past, and leaves the tag off unless the answer is yes", async () => {
    const text = "Went to the Halloween thing at Omar's as a traffic cone";
    const { asked, got } = await tags(text, [], [{ name: "Holiday", before: [] }], { holiday: "today" });
    expect(got).toEqual(["Holiday"]);
    expect(asked.map(({ shape }) => shape)).toEqual(["tags", "when"]);
    expect((await tags(text, [], [], { holiday: "before" })).got).toEqual([]);
    expect((await tags(text, [], [], { holiday: null })).got).toEqual([]);
    // What a tag of your own is on for needs none of the usual ones besides.
    const [drive, trip] = ["Drove up to Duluth for the weekend, dentist first", [{ name: "trip", before: ["Two days in Omaha"] }]];
    const drove = { words: "Drove up to Duluth for the weekend", tag: "trip" };
    expect((await tags(drive, [drove], trip, { trip: "today", doctor: "today" }, ["trip"])).got).toEqual(["trip", "health"]);
    expect((await tags(drive, [drove], trip, { trip: "today", doctor: "today" }, [])).got).toEqual(["health", "travel"]);
    // There is no town called Mom.
    expect((await tags("Took the train to Milwaukee for the day", [], [], { trip: "today" })).got).toEqual(["travel"]);
    expect((await tags("Drove to Mom and Dad's for Sunday dinner", [], [], { trip: "today" })).got).toEqual([]);
  });

  it("knows a present that the note calls one, whatever the model makes of it", async () => {
    for (const text of ["Got Priya a scarf for her birthday", "Gave Dad a radio for Christmas", "Wrapped the presents until midnight", "Bought flowers for Dana", "Found something for Leah's birthday"]) expect([text, (await tags(text)).got]).toEqual([text, ["gift"]]);
    for (const text of ["Got the table for his birthday dinner at six", "Ordered a cake for Dana's birthday", "Bought a tree for Christmas", "The gift shop was closed", "Bought flowers for the balcony"]) expect([text, (await tags(text)).got]).toEqual([text, []]);
    for (const words of ["Phoned Grandpa for his birthday", "Wished Omar a happy birthday", "Mom's birthday", "It's my sister's 40th birthday!", "moms bday"]) expect((await tags(words, [{ words, tag: "gift" }])).got, words).not.toContain("gift");
    for (const words of ["Got Mom a scarf for Mom's birthday", "Dana's birthday present: a teapot"]) expect((await tags(words, [{ words, tag: "gift" }])).got, words).toContain("gift");
    // Whoever is at the vet is there with an animal.
    expect((await tags("Two hours at the vet, all good")).got).toEqual(["pet"]);
  });

  it("goes without tags when nothing can be made of the answer, and waits when the model is away", async () => {
    expect((await tags("At the dentist", new AssistantProblem("Unreadable.", { invalid: true }))).got).toEqual([]);
    await expect(tags("At the dentist", new AssistantProblem("Away.", { away: true }))).rejects.toThrow("Away.");
  });
});

describe("which of some tags fit what was written before", () => {
  const meant = (name: string, about = "something"): OwnTag => ({ name, about, before: [] });
  async function fit(names: string[], own: OwnTag[], says: Parameters<typeof standIn>[0] = {}, isTitled = false) {
    const { assistant, asked } = standIn(says);
    return { asked, got: await whichFit(assistant, "A heron stood by the pond", names, own, { isTitled }) };
  }

  it("is asked with all tags that have a purpose, and only the ones it is about come back", async () => {
    const own = [meant("birds", "birds I saw"), meant("ponds", "every pond I walk by"), meant("Water")];
    const { asked, got } = await fit(["water", "birds"], own, { about: () => ["ponds", "birds", "Water"] });
    expect(got).toEqual(["birds", "Water"]);
    expect(asked.map(({ shape }) => shape)).toEqual(["about"]);
    expect(asked.flatMap(pickedFrom)).toEqual(["birds", "Water", "ponds"]);
    // However many others there are, it is among them.
    const many = Array.from({ length: 40 }, (_, at) => meant(`meant ${at}`));
    expect((await fit(["birds"], [...many, ...own])).asked.flatMap(pickedFrom).slice(0, 2)).toEqual(["birds", "meant 0"]);
    expect((await fit(["birds"], [...many, ...own])).asked.flatMap(pickedFrom)).toHaveLength(30);
    // Several new ones may all fit, whatever else would.
    const names = many.slice(0, 5).map(({ name }) => name);
    expect((await fit(names, many, { about: () => names })).got).toEqual(names);
  });

  it("goes by what a title is about here as well", async () => {
    const asks = async (isTitled: boolean) => (await fit(["war"], [meant("war", "books about a war")], {}, isTitled)).asked.map(({ instructions }) => instructions.includes("go by what that one is about"));
    expect(await asks(true)).toEqual([true]);
    expect(await asks(false)).toEqual([false]);
  });

  it("is asked in the usual way of a tag that says nothing about itself, and of no other then", async () => {
    const own = [{ name: "garden", before: ["The tomatoes are in the ground"] }, { name: "pond", before: ["Ice on it again"] }, meant("birds", "birds I saw")];
    const said = [{ words: "by the pond", tag: "pond" }, { words: "A heron", tag: "pet" }];
    const { asked, got } = await fit(["pond"], own, { answer: said, fits: ["garden", "pond"], about: () => ["birds"] });
    expect(got).toEqual(["pond"]);
    expect(asked.map(({ shape }) => shape)).toEqual(["tags", "fits"]);
    expect(asked[1]?.text).not.toContain("garden");
    expect((await fit(["pond"], own, { answer: said, fits: [] })).got).toEqual([]);
    // Both sorts at once.
    expect((await fit(["birds", "pond"], own, { answer: said, fits: ["pond"], about: () => ["birds"] })).got).toEqual(["birds", "pond"]);
  });

  it("is no question for one that is left to you, or that is not there", async () => {
    const own = [{ ...meant("birds", "birds I saw"), byHand: true }, { name: "pond", byHand: true, before: ["Ice on it again"] }, meant("water")];
    expect(await fit(["birds", "pond", "herons"], own, { answer: [{ words: "by the pond", tag: "pond" }], fits: ["pond"], about: () => ["birds", "water"] })).toEqual({ asked: [], got: [] });
  });

  it("waits when the model is away, and comes to nothing when the answer makes no sense", async () => {
    await expect(fit(["birds"], [meant("birds")], { answer: new AssistantProblem("Away.", { away: true }) })).rejects.toThrow("Away.");
    expect((await fit(["birds"], [meant("birds")], { about: () => null })).got).toEqual([]);
  });
});
