import { type ReadDetail, TAG_STARTERS } from "@forget-me-not/schema";
import type { TagWithDetails } from "./held.ts";
import { norm } from "./match.ts";

/**
 * Made-up notes that have a tag, and what each says for the details of that tag,
 * written down before a model saw them.
 *
 * What may be said in more than one way has "|" between them, the best one first.
 * "?" in front means that it may be there or not. Whatever is not here at all is
 * one too many: a detail nobody said is better left empty than guessed.
 */
export interface TrialDetails {
  text: string;
  tag: TagWithDetails;
  right: Record<string, string | string[]>;
}

const starter = (name: string): TagWithDetails => ({ name, details: TAG_STARTERS.find((one) => one.name === name)?.details ?? [] });
const GIFT = starter("gift");
const CAR = starter("car");
const CONCERT = starter("concert");
/** Tags of somebody's own, where a detail has nothing but its name to go by. */
const own = (name: string, details: Record<string, TagWithDetails["details"][number]["kind"]>): TagWithDetails => ({ name, details: Object.entries(details).map(([its, kind]) => ({ name: its, kind })) });

const note = (tag: TagWithDetails, text: string, right: TrialDetails["right"] = {}): TrialDetails => ({ text, tag, right });
const gift = (text: string, what?: string | string[], from?: string | string[], to?: string | string[], occasion?: string): TrialDetails =>
  note(GIFT, text, { ...(what ? { "What it is": what } : {}), ...(from ? { From: from } : {}), ...(to ? { To: to } : {}), ...(occasion ? { Occasion: occasion } : {}) });

export const TRIAL_DETAILS: TrialDetails[] = [
  gift("Gave Mom the wool blanket for Christmas, she put it on right away.", "wool blanket", "me", "Mom", "Christmas"),
  gift("Got Dana a teapot for her birthday", "teapot", "me", "Dana", "birthday"),
  gift("Dana got me the new Ottolenghi book! Totally unexpected.", "new Ottolenghi book|Ottolenghi book", "Dana", "me"),
  gift("Lunch with Hannah, she brought me a jar of her plum jam", "jar of her plum jam|jar of plum jam|plum jam", "Hannah", "me"),
  gift("Finally found something for Dad: a headlamp. He'll wear it indoors.", "headlamp", "me", "Dad"),
  gift("Eric got me socks with tiny avocados on them", "socks with tiny avocados on them|socks with tiny avocados|socks", "Eric", "me"),
  gift("Ordered the necklace for our anniversary, it better be here by Friday", "necklace", "?me", undefined, "anniversary"),
  gift("Secret Santa at the office. I got a cactus from whoever drew my name.", "cactus", "?whoever drew my name", "me", "Secret Santa"),
  gift("Mailed the package to Tessa with the baby blanket I knitted", "baby blanket|baby blanket I knitted", "me", "Tessa"),
  gift("Chipped in for Karen's goodbye present, everybody gave ten bucks", undefined, ["?me", "?everybody"], "Karen", "?goodbye"),
  gift("Grandma slipped me a twenty when nobody was looking, like I'm nine", "twenty", "Grandma", "me"),
  gift("Got a gift card for the bookstore from work, spent it in ten minutes", "gift card for the bookstore|gift card", "?work", "me"),
  gift("Picked out flowers for Mom on the way over", "flowers", "me", "Mom"),
  gift("Leo made me a drawing of a shark in a suit, it's on the fridge now", "drawing of a shark in a suit|drawing of a shark|drawing", "Leo", "me"),
  gift(
    "Christmas shopping downtown with Nora. I've got something for everybody now except Dad, who says he wants nothing and means it. Found a brass compass for Eric and a puzzle for the kids. The line at the register went all the way to the escalator.",
    ["brass compass", "puzzle"],
    "me",
    ["Eric", "kids"],
    "Christmas",
  ),
  gift("Wrapped everybody's presents and ran out of tape at the last one", undefined, "?me", "?everybody"),
  gift(
    "Birthday dinner for Theo at Luna Rossa. I gave him the record he'd been looking for since college, and Priya got him a cake shaped like a guitar.",
    ["record he'd been looking for since college|record", "?cake shaped like a guitar|?cake"],
    ["me", "?Priya"],
    "Theo",
    "birthday",
  ),
  gift("Dana and I gave Grandma a photo album for her 80th birthday", "photo album", ["Dana", "me"], "Grandma", "80th birthday|birthday"),
  gift("My parents sent a fruit basket for the housewarming", "fruit basket", "parents", ["?me", "?us"], "housewarming"),
  gift("Bought Marcus and Leah two wine glasses and a corkscrew for their wedding", ["two wine glasses|wine glasses", "corkscrew"], "me", ["Marcus", "Leah"], "wedding"),
  gift("Returned the sweater Aunt Carol gave me. I feel bad about it and also forty dollars richer.", "sweater", "Aunt Carol", "me"),
  gift("Gave the kids next door our old sled", "old sled|sled", "me", "kids next door|kids"),
  gift("Dad turned seventy. He unwrapped the telescope from all of us and didn't say anything for a whole minute.", "telescope", "all of us|us|me", "Dad", "?turned seventy|?birthday|?seventy"),
  gift("Opened presents at Grandma's. I got slippers, a candle, and the exact same book as last year.", ["slippers", "candle", "exact same book as last year|same book as last year|book|exact same book|same book"], undefined, "me"),
  gift("Sam wants a skateboard for his birthday. Ordered it, it comes Thursday.", "skateboard", "me", "Sam", "birthday"),
  gift("Theo loved the hat", "hat", "?me", "Theo"),
  gift(
    "Valentine's Day. Dana left a box of those sea salt caramels on my desk, I gave her the earrings from the market.",
    ["box of those sea salt caramels|box of sea salt caramels|sea salt caramels", "earrings from the market|earrings"],
    ["Dana", "me"],
    ["?me", "Dana"],
    "Valentine's Day",
  ),
  gift("Nora's baby shower. Brought the stroller cover, they got four of those already.", "stroller cover", "me", "Nora", "baby shower"),
  gift("Tessa gave Omar her old camera. He hasn't put it down since.", "old camera|camera", "Tessa", "Omar"),
  gift("Got Mom a blanket for Christmas. Priya thinks she'll hate the color.", "blanket", "me", "Mom", "Christmas"),
  gift("Aunt Carol's package came: two jars of pickles and a card with twenty dollars in it.", ["two jars of pickles|jars of pickles|pickles", "?card with twenty dollars in it|?card with twenty dollars|?twenty dollars|?card"], "Aunt Carol", "?me"),
  gift("Picked up the watch I had engraved for Theo's graduation, it's perfect.", "watch|watch I had engraved|engraved watch", "me", "Theo", "graduation"),
  gift("Gave my boss a bottle of whiskey for his retirement. He's going to sail around the lake until he gets bored.", "bottle of whiskey|whiskey", "me", "boss", "retirement"),

  note(CAR, "Oil change, $60. They say the brakes are next.", { "What was done": "oil change", Cost: "$60" }),
  note(CAR, "New tires for the winter, finally", { "What was done": "new tires for the winter|new tires|tires" }),
  note(CAR, "The car wouldn't start this morning. New battery, $180, and I was an hour late.", { "What was done": "new battery", Cost: "$180" }),
  note(
    CAR,
    "The transmission is shot. The mechanic showed me something that looked like glitter in the fluid and said that's never good. He wants $3,100, and the thing is worth maybe four. Took the bus home and did the math twice, and it doesn't get better.",
    { "What was done": "?transmission|?transmission is shot", Cost: "$3,100" },
  ),
  note(CAR, "Backed into a pole at the garage. The bumper is cracked, and of course it's my own fault.", { "What was done": "?backed into a pole|?backed into a pole at the garage|?bumper is cracked|?bumper" }),
  note(CAR, "Renewed the car insurance, it went up by ninety dollars", { "What was done": "renewed the car insurance|car insurance|renewed car insurance", Cost: "?ninety dollars" }),
  note(CAR, "Took the car in for the brakes. $420 for the front ones, and he says the back ones can wait.", { "What was done": "brakes|front ones", Cost: "$420" }),
  note(CAR, "Drove to Milwaukee and back, the car makes a noise like a kettle now"),

  note(CONCERT, "Big Thief at the Riviera with Marcus. They played Masterpiece!", { "Who played": "Big Thief" }),
  note(CONCERT, "Saw Khruangbin at the Salt Shed, we stood so close that I could see the setlist", { "Who played": "Khruangbin", Seats: "?stood so close|?so close" }),
  note(CONCERT, "The symphony did Dvořák tonight. Dana got us seats in the second row of the balcony.", { "Who played": "symphony", Seats: "second row of the balcony" }),
  note(CONCERT, "The jazz trio at the wine bar was louder than the wine was good", { "Who played": "jazz trio" }),
  note(
    CONCERT,
    "Leah's recital at the community center tonight. She played the Chopin she's been fighting with since August and only stumbled once, and she kept going like nothing happened. Her dad cried. We all went for pie after, and she had two pieces.",
    { "Who played": "Leah" },
  ),
  note(CONCERT, "Bought tickets for Wilco in March, section 204, row C. $95 each.", { "Who played": "Wilco", Seats: "section 204, row C" }),
  note(CONCERT, "Omar's band opened for some punk trio at the Empty Bottle. We stood by the speakers and I still can't hear right.", { "Who played": ["Omar's band|Omar", "?punk trio"], Seats: "?by the speakers" }),
  note(CONCERT, "Concert in the park with the kids. No idea who they were, but there was a tuba.", { Seats: "?in the park" }),

  note(own("running", { Distance: "words", Time: "words", Where: "place" }), "Ran 10k along the lake in 54 minutes, new best", { Distance: "10k", Time: "54 minutes", Where: "?lake" }),
  note(own("running", { Distance: "words", Time: "words", With: "person" }), "Slow three miles in the rain before work", { Distance: "three miles", Time: "?before work" }),
  note(own("wine", { Bottle: "words", Year: "words", "Who brought it": "person" }), "Opened the 2019 Barolo that Eric brought back from Italy. Tasted like cherries and a little like a saddle.", {
    Bottle: "2019 Barolo|Barolo",
    Year: "2019",
    "Who brought it": "Eric",
  }),
  note(own("hike", { Trail: "place", Miles: "words", With: "person" }), "Devil's Lake with Marcus and Priya, six miles and one very fat chipmunk", { Trail: "Devil's Lake", Miles: "six miles|six", With: ["Marcus", "Priya"] }),
  note(own("lent", { What: "work", To: "person" }), "Lent Priya my copy of Babel, so that's gone forever", { What: "Babel", To: "Priya" }),
  note(own("lent", { What: "words", To: "person", "Back by": "words" }), "Omar has my drill until Sunday", { What: "drill", To: "Omar", "Back by": "Sunday" }),
  note(own("date night", { Where: "place" }), "Dinner at Luna Rossa with Dana, two hours over one dessert", { Where: "Luna Rossa" }),
  note(own("dnd", { Session: "words", "Who was there": "person" }), "Session fourteen. Theo's bard seduced the wrong innkeeper and Nora had to pay for the door.", { Session: "fourteen|session fourteen", "Who was there": ["?Theo", "?Nora", "?me"] }),
  note(own("haircut", { "Who cut it": "person", Cost: "words" }), "Haircut with Lou, $45 and worth it for the gossip", { "Who cut it": "Lou", Cost: "$45" }),
  note(own("garden", { "What was planted": "words" }), "Planted the garlic before the ground freezes", { "What was planted": "garlic" }),
  note(own("garden", { "What was planted": "words" }), "Pulled weeds for two hours and found the trowel I lost in June"),
  note(own("dream", { "Who was in it": "person" }), "I was back at school and the hallways were full of water", { "Who was in it": "?me" }),
  note(own("vet", { Animal: "words", Cost: "words" }), "Mochi's yearly checkup, shots and all. $130 and she hid under the chair the whole time.", { Animal: "Mochi", Cost: "$130" }),
  note(own("baking", { What: "words", "How it turned out": "words" }), "Baked sourdough, second try. Flat as a pancake but it tastes right.", {
    What: "sourdough",
    "How it turned out": "flat as a pancake but it tastes right|flat as a pancake|tastes right",
  }),
];

/** Kept apart until the rules were done. */
export const UNSEEN_DETAILS: TrialDetails[] = [
  gift("Gave Priya a cast iron pan for her new apartment", "cast iron pan", "me", "Priya", "?new apartment"),
  gift("Mom sent me the scarf she'd been knitting since the summer", "scarf she'd been knitting since the summer|scarf", "Mom", "me"),
  gift("Hanukkah at Leah's. The kids got a drum each, from me, and Leah will never forgive me.", "drum|drum each", "me", "kids", "Hanukkah"),
  gift("Found an old map of Chicago for Eric's birthday at the flea market", "old map of Chicago|map of Chicago", "me", "Eric", "birthday"),
  gift("Everybody at work signed a card for Janet and we gave her a plant for her last day", ["plant", "?card"], ["?me", "?us", "?everybody at work|?everybody"], "Janet", "last day"),
  gift("Omar brought us a bottle of olive oil from his uncle's farm", "bottle of olive oil from his uncle's farm|bottle of olive oil|olive oil", "Omar", "us|me"),
  gift("Finished the quilt for Tessa's baby. It has eleven ducks and one of them is upside down.", "quilt", "me", "Tessa's baby|Tessa"),
  gift("Father's Day. Called Dad, he says the fishing rod arrived and he's already lost a hook.", "fishing rod", "me", "Dad", "Father's Day"),
  gift("The kids gave me a mug that says WORLD'S OKAYEST SINGER", "mug that says WORLD'S OKAYEST SINGER|mug", "kids", "me"),
  gift("Nora got Marcus and me tickets to the planetarium for our anniversary", "tickets to the planetarium|tickets", "Nora", ["Marcus", "me"], "anniversary"),
  gift("Dropped off a lasagna at Hannah's, her mom is in the hospital", "lasagna", "me", "Hannah"),
  gift("Nobody knew what to get Uncle Pete, so he got four flashlights", "four flashlights|flashlights", undefined, "Uncle Pete"),
  gift(
    "Christmas Eve at my sister's. She gave me a wool hat, I gave her the espresso cups, and the kids got a train set from Grandpa that takes up the entire living room. We ate late, and Dad fell asleep in his paper crown.",
    ["wool hat", "espresso cups", "train set"],
    ["sister", "me", "Grandpa"],
    ["me", "sister", "kids"],
    "Christmas Eve|Christmas",
  ),
  gift(
    "Slept in, then coffee with Dana. She had the paperback I'd been hunting for, wrapped in newspaper, no reason at all. Walked home along the river after. Made soup.",
    "paperback I'd been hunting for|paperback",
    "Dana",
    "me",
  ),

  note(CAR, "Got the alignment done, $89, and the steering wheel finally points forward", { "What was done": "alignment", Cost: "$89" }),
  note(CAR, "Somebody took the side mirror off in the night. $240 for a new one.", { "What was done": "?side mirror|?new one", Cost: "$240" }),
  note(CAR, "Washed the car, inside too. Found nine pens.", { "What was done": "washed the car, inside too|washed the car" }),
  note(CAR, "Flat tire on the highway, changed it myself in the rain", { "What was done": "flat tire|changed it|flat tire on the highway|changed it myself in the rain|changed it myself" }),

  note(CONCERT, "Japanese Breakfast at Thalia Hall tonight, row F, and Nora cried twice", { "Who played": "Japanese Breakfast", Seats: "row F" }),
  note(CONCERT, "My cousin's choir sang the Messiah in a freezing church", { "Who played": "cousin's choir" }),
  note(CONCERT, "Got tickets for The National, way up in section 310, but I don't care", { "Who played": "The National", Seats: "section 310|way up in section 310" }),

  note(own("swim", { Laps: "words", Where: "place" }), "Swam forty laps at the Y, first time since August", { Laps: "forty|forty laps", Where: "the Y" }),
  note(own("movie night", { Film: "work", "Picked by": "person" }), "Movie night at ours. Eric picked Paddington 2 and nobody complained.", { Film: "Paddington 2", "Picked by": "Eric" }),
  note(own("babysat", { Who: "person", Paid: "words" }), "Watched Leo and Mia until ten, they taught me a card game with no rules", { Who: ["Leo", "Mia"] }),
  note(own("donation", { "To what": "words", Amount: "words" }), "Gave $50 to the food bank again", { "To what": "food bank", Amount: "$50" }),
  note(own("commute", { "How long": "words", Why: "words" }), "Two hours to get home. Two. Signal trouble at Fullerton.", { "How long": "two hours", Why: "signal trouble at Fullerton|signal trouble" }),
  note(own("poker", { Where: "place", "Won or lost": "words" }), "Lost thirty bucks at Omar's, all of it to Hannah", { Where: "?Omar's", "Won or lost": "lost thirty bucks|lost|thirty bucks" }),
  note(own("plants", { "Which plant": "words" }), "The fern died. We had a good run.", { "Which plant": "fern" }),
];

/** The same words, whatever comes in front of them. */
const plain = (text: string) =>
  norm(text)
    .replace(/[’]/g, "'")
    .replace(/^(?:a|an|the|some|my|our|his|her|their) /, "")
    .replace(/[.,!?]+$/, "");

/** What is missing and what is one too many, with how many there were to find. */
export function wrongInDetails(got: readonly ReadDetail[], { right }: TrialDetails): { wrong: string[]; facts: number; found: number; extra: number } {
  const wanted = Object.entries(right).flatMap(([detail, its]) => [its].flat().map((said) => ({ detail, ways: said.split("|").map((way) => plain(way.replace(/^\?/, ""))), may: said.startsWith("?") })));
  const fits = ({ detail, words }: ReadDetail, want: (typeof wanted)[number]) => norm(want.detail) === norm(detail) && want.ways.includes(plain(words));
  // "Section 204" and "row C" read the same as "section 204, row C".
  const inOne = (detail: string): ReadDetail[] => got.filter((said) => said.detail === detail).reduce<ReadDetail[]>((all, said) => (all[0] ? [{ ...said, words: `${all[0].words}, ${said.words}` }] : [said]), []);
  const isInOne = (detail: string) => wanted.some((want) => inOne(detail).some((said) => fits(said, want)));
  const missed = wanted.filter((want) => !want.may && !got.some((said) => fits(said, want) || inOne(said.detail).some((all) => fits(all, want))));
  const extra = got.filter((said) => !wanted.some((want) => fits(said, want)) && !isInOne(said.detail));
  const facts = wanted.filter(({ may }) => !may).length;
  return {
    wrong: [...missed.map(({ detail, ways }) => `missed: ${detail} ${ways[0]}`), ...extra.map(({ detail, words }) => `one too many: ${detail} ${words}`)],
    facts,
    found: facts - missed.length,
    extra: extra.length,
  };
}
