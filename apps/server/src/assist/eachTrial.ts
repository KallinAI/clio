import { type ReadDetail, TAG_STARTERS } from "@forget-me-not/schema";
import type { TagWithDetails } from "./held.ts";
import { norm } from "./match.ts";

/**
 * Made-up notes that tell of several things with the same tag, and what goes
 * with which: who gave the scarf, and who the cookbook. Written down before a
 * model saw them.
 *
 * Each is a line of its own when anything but its name differs. What may be said
 * in more than one way has "|" between them, the best one first. "?" in front
 * means that it may be there or not.
 */
export type RightSet = Record<string, string | string[]>;

export interface TrialEach {
  text: string;
  tag: TagWithDetails;
  right: RightSet[];
}

const GIFT: TagWithDetails = { name: "gift", details: TAG_STARTERS.find(({ name }) => name === "gift")?.details ?? [] };
const CAR: TagWithDetails = { name: "car", details: TAG_STARTERS.find(({ name }) => name === "car")?.details ?? [] };
const own = (name: string, details: Record<string, TagWithDetails["details"][number]["kind"]>): TagWithDetails => ({ name, details: Object.entries(details).map(([its, kind]) => ({ name: its, kind })) });

type Said = string | string[] | null;
const present = (what: Said, from: Said = null, to: Said = null, occasion: Said = null): RightSet => ({
  ...(what ? { "What it is": what } : {}),
  ...(from ? { From: from } : {}),
  ...(to ? { To: to } : {}),
  ...(occasion ? { Occasion: occasion } : {}),
});
const gifts = (text: string, ...right: RightSet[]): TrialEach => ({ text, tag: GIFT, right });
const note = (tag: TagWithDetails, text: string, ...right: RightSet[]): TrialEach => ({ text, tag, right });

export const TRIAL_EACH: TrialEach[] = [
  gifts("Mom got me a wool blanket and Dad gave me a gift card for the hardware store", present("wool blanket", "Mom", "me"), present("gift card for the hardware store|gift card", "Dad", "me")),
  gifts(
    "Christmas at Mom's. I gave her the scarf, she gave me a cookbook, and Dad got socks from both of us.",
    present("scarf", "me", "Mom", "Christmas"),
    present("cookbook", "Mom", "me", "Christmas"),
    present("socks", ["?both of us|?us", "?me", "?Mom"], "Dad", "Christmas"),
  ),
  gifts("Xmas: Dana - perfume, Theo - lego set, Grandma - slippers", present("perfume", "me", "Dana", "Xmas"), present("lego set", "me", "Theo", "Xmas"), present("slippers", "me", "Grandma", "Xmas")),
  gifts(
    "Secret Santa today, I had Priya and got her a tiny cactus. Mine was from Marcus, a mug with his own face on it.",
    present("tiny cactus|cactus", "me", "Priya", "Secret Santa"),
    present("mug with his own face on it|mug with his own face|mug", "Marcus", "me", "Secret Santa"),
  ),
  gifts("Bought Marcus and Leah two wine glasses and a corkscrew for their wedding", present(["two wine glasses|wine glasses", "corkscrew"], "me", ["Marcus", "Leah"], "wedding")),
  gifts("Opened presents with the kids. Leo got a telescope, Mia got roller skates, and I got a very long hug.", present("telescope", "?me", "Leo"), present("roller skates|skates", "?me", "Mia"), present("?very long hug|?long hug|?hug", "?kids", "?me")),
  gifts("Grandma gave everybody twenty dollars in a card, like every year", present("twenty dollars in a card|twenty dollars", "Grandma", "everybody")),
  gifts("got omar a record for his bday, nora got him tickets to the game", present("record", "me", "Omar", "bday"), present("tickets to the game|tickets", "Nora", "Omar", "?bday")),
  gifts("Aunt Carol mailed us a fruitcake and a calendar with her cats on it", present(["fruitcake", "calendar with her cats on it|calendar with her cats|calendar"], "Aunt Carol", "us|me")),
  gifts("Dad unwrapped the drill from me and the flannel shirt from Nora and put both to use within the hour", present("drill", "me", "Dad"), present("flannel shirt", "Nora", "Dad")),
  gifts(
    "Mia's birthday. We gave her a bike, Grandma sent a check, and Theo had drawn her a comic about a snail.",
    present("bike", "us|me", "Mia", "birthday|Mia's birthday"),
    present("check", "Grandma", "Mia", "birthday|Mia's birthday"),
    present("comic about a snail|comic", "Theo", "Mia", "birthday|Mia's birthday"),
  ),
  gifts("Traded gifts with Dana early because she flies tomorrow: I got a linen apron, she got the earrings", present("linen apron", "Dana", "me"), present("earrings", "me", "Dana")),
  gifts(
    "Wrapped the last ones tonight. Puzzle for Leo, paint set for Mia, whiskey for Uncle Pete and nothing yet for Mom",
    present("puzzle", "me", "Leo"),
    present("paint set", "me", "Mia"),
    present("whiskey", "me", "Uncle Pete"),
  ),
  gifts(
    "Christmas morning. The kids were up at five. Leo got his telescope from us and a flashlight from Uncle Pete, and Mia got skates from Grandma that are two sizes too big. Eric gave me a watch and I just about cried. I gave him a coffee grinder. Pancakes at ten, then everybody fell asleep in front of Home Alone.",
    present("telescope", "us|me", "Leo", "Christmas morning|Christmas"),
    present("flashlight", "Uncle Pete", "Leo", "Christmas morning|Christmas"),
    present("skates|skates that are two sizes too big", "Grandma", "Mia", "Christmas morning|Christmas"),
    present("watch", "Eric", "me", "Christmas morning|Christmas"),
    present("coffee grinder", "me", "Eric", "Christmas morning|Christmas"),
  ),
  gifts("Hanukkah night three, Leah gave me candles she made and I gave her the good chocolate", present("candles she made|candles", "Leah", "me", "Hanukkah|Hanukkah night three"), present("good chocolate|chocolate", "me", "Leah", "Hanukkah|Hanukkah night three")),
  gifts("the guys at work gave me a cake and a card for my last day", present(["cake", "card"], "guys at work|the guys at work|guys", "me", "last day|my last day")),
  gifts("Mother's Day. Breakfast in bed from the kids, a plant from Eric.", present("breakfast in bed", "kids", "me", "Mother's Day"), present("plant", "Eric", "me", "Mother's Day")),
  gifts("Dropped off presents at Nora's: a train for Sam, a doll's house for June, wine for Nora", present("train", "me", "Sam"), present("doll's house", "me", "June"), present("wine", "me", "Nora")),
  gifts("Priya got me a plant for no reason", present("plant", "Priya", "me", "?no reason")),
  gifts("Sam gave Tessa a ring!! She said yes before he was done asking", present("ring", "Sam", "Tessa")),
  gifts("Theo and I swapped books. He gave me Stoner, I gave him Babel.", present("Stoner", "Theo", "me"), present("Babel", "me", "Theo")),
  gifts("Dinner at Grandma's, she gave me her old pie dish and a stern talk about using it", present("old pie dish|pie dish", "Grandma", "me")),
  gifts(
    "For Dad's 70th we all chipped in for a trip to Maine, and Mom gave him a framed photo of the boat",
    present("trip to Maine", "we all|us|me|all of us", "Dad", "70th|Dad's 70th"),
    present("framed photo of the boat|framed photo", "Mom", "Dad", "70th|Dad's 70th"),
  ),
  gifts("Picked up milk, the dry cleaning, and a birthday card for Eric", present("birthday card|card", "me", "Eric", "?birthday")),
  gifts(
    "Long day at my parents' place. We drove up in the snow and Eric only complained twice. Before dinner we did the presents: Mom loved the bird feeder, Dad pretended to know what the smart speaker was for, and my brother gave me noise-cancelling headphones, which is either generous or a comment. Then roast duck, too much of it, and a walk around the block in the dark.",
    present("bird feeder", "me|us", "Mom"),
    present("smart speaker", "me|us", "Dad"),
    present("noise-cancelling headphones|headphones", "brother", "me"),
  ),
  gifts("Mailed the last packages. Tea and a mug for Aunt Carol, a scarf for Leah, and for Omar the hot sauce he can't get out there", present(["tea", "mug"], "me", "Aunt Carol"), present("scarf", "me", "Leah"), present("hot sauce|hot sauce he can't get out there", "me", "Omar")),
  gifts("Gave Nora her present early, a cashmere hat. She gave me mine too: concert tickets for March!", present("cashmere hat|hat", "me", "Nora"), present("concert tickets for March|concert tickets", "Nora", "me")),

  note(CAR, "Oil change at the shop, $60, and two new tires, $240", { "What was done": "oil change", Cost: "$60" }, { "What was done": "two new tires|new tires", Cost: "$240" }),
  note(CAR, "New battery and new wipers, $210 for both", { "What was done": ["new battery", "new wipers"], Cost: "$210 for both|$210" }),
  note(own("birds", { Bird: "words", Where: "words" }), "A heron at the pond this morning and two woodpeckers in the cemetery on the way home", { Bird: "heron", Where: "pond|at the pond" }, { Bird: "two woodpeckers|woodpeckers", Where: "cemetery|in the cemetery" }),
  note(own("birds", { Bird: "words", Where: "words" }), "Cardinals, a wren and one confused gull, all at the feeder", { Bird: ["cardinals", "wren", "one confused gull|confused gull|gull"], Where: "feeder|at the feeder" }),
  note(own("wine", { Bottle: "words", "Who brought it": "person" }), "Eric brought a Barolo and Nora a Riesling, and guess which one was gone first", { Bottle: "Barolo", "Who brought it": "Eric" }, { Bottle: "Riesling", "Who brought it": "Nora" }),
  note(own("lent", { What: "words", To: "person" }), "Lent Priya the tent and Omar my drill, so the closet has room again", { What: "tent", To: "Priya" }, { What: "drill", To: "Omar" }),
  note(own("garden", { "What was planted": "words", Where: "words" }), "Planted garlic by the fence and tulips along the path", { "What was planted": "garlic", Where: "by the fence|fence" }, { "What was planted": "tulips", Where: "along the path|path" }),
  note(own("running", { Distance: "words", Time: "words" }), "Ran 5k in 27 minutes, walked home in thirty more", { Distance: "5k", Time: "27 minutes" }),
];

/** The same words, whatever comes in front of them. */
const plain = (text: string) =>
  norm(text)
    .replace(/[’]/g, "'")
    .replace(/^(?:a|an|the|some|my|our|his|her|their) /, "")
    .replace(/[.,!?]+$/, "");

interface Want {
  ways: string[];
  may: boolean;
}
const wanted = (said: string | string[] | undefined): Want[] => (said === undefined ? [] : [said].flat()).map((one) => ({ ways: one.split("|").map((way) => plain(way.replace(/^\?/, ""))), may: one.startsWith("?") }));

/** How far what was read goes with what is right: each thing by its name, and whether all that goes with it is its own. */
export function wrongInEach(got: readonly ReadDetail[], { right, tag }: TrialEach): { wrong: string[]; things: number; found: number; whole: number; extra: number } {
  const naming = tag.details[0]?.name ?? "";
  const sets = [...new Set(got.map(({ set = 0 }) => set))].map((set) => got.filter((one) => (one.set ?? 0) === set));
  const wrong: string[] = [];
  let [things, found, whole] = [0, 0, 0];
  const known = new Set<ReadDetail>();
  for (const its of right) {
    for (const want of wanted(its[naming])) {
      const at = sets.find((set) => set.some((one) => one.detail === naming && want.ways.includes(plain(one.words))));
      for (const one of at ?? []) if (one.detail === naming && want.ways.includes(plain(one.words))) known.add(one);
      if (want.may) continue;
      things++;
      if (!at) {
        wrong.push(`missed: ${want.ways[0]}`);
        continue;
      }
      found++;
      const off = tag.details.slice(1).flatMap(({ name }) => {
        const [has, needs] = [at.filter(({ detail }) => detail === name).map(({ words }) => plain(words)), wanted(its[name])];
        return [
          ...needs.filter(({ ways, may }) => !may && !ways.some((way) => has.includes(way))).map(({ ways }) => `not ${name} ${ways[0]}`),
          ...has.filter((words) => !needs.some(({ ways }) => ways.includes(words))).map((words) => `${name} ${words}`),
        ];
      });
      if (off.length === 0) whole++;
      else wrong.push(`${want.ways[0]}: ${off.join(", ")}`);
    }
  }
  const extra = got.filter((one) => one.detail === naming && !known.has(one));
  wrong.push(...extra.map(({ words }) => `one too many: ${words}`));
  return { wrong, things, found, whole, extra: extra.length };
}
