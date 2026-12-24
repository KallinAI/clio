import type { ReadNote } from "@forget-me-not/schema";
import { TAG_STARTERS } from "@forget-me-not/schema";
import { type TrialDetails, wrongInDetails } from "./detailTrial.ts";
import { TRIAL_OLD_NOTES, UNSEEN_OLD_NOTES } from "./oldNoteTrial.ts";
import { wrongInTags } from "./tagTrial.ts";

/**
 * Made-up parts of old notes and the tags each should get, with what it says for
 * their details, written down before a model saw them. Old notes are shorter
 * than the ones of today, often without a verb: "Mom's birthday, a scarf".
 * Many were made up by a small model that was asked for messy ones.
 *
 * A tag with "?" in front may be there or not, and so may a detail. Any other is
 * one too many. In a detail "|" parts the ways it may be said.
 */
export interface TrialOldTags {
  text: string;
  right: string[];
  /** What it says for the details of each tag. */
  details: Record<string, TrialDetails["right"]>;
}

const old = (text: string, right: string[] = [], details: TrialOldTags["details"] = {}): TrialOldTags => ({ text, right, details });
type Said = string | string[] | null;
const its = (names: readonly string[], said: readonly Said[]): TrialDetails["right"] => Object.fromEntries(names.flatMap((name, at) => (said[at] ? [[name, said[at]]] : [])));
const gift = (what: Said, from: Said, to: Said, occasion: Said = null) => ({ gift: its(["What it is", "From", "To", "Occasion"], [what, from, to, occasion]) });
const car = (done: Said, cost: Said = null) => ({ car: its(["What was done", "Cost"], [done, cost]) });
const concert = (who: Said, seats: Said = null) => ({ concert: its(["Who played", "Seats"], [who, seats]) });

/** The old notes there are already, by their place in the list. Those that are not here get no tag. */
const taggedOld = (notes: readonly { text: string }[], some: Record<number, [string[], TrialOldTags["details"]?]>): TrialOldTags[] => notes.map(({ text }, at) => old(text, ...(some[at] ?? [[]])));

export const TRIAL_OLD_TAGS: TrialOldTags[] = [
  ...taggedOld(TRIAL_OLD_NOTES, {
    2: [["?party"]],
    5: [["?work"]],
    9: [["party"]],
    12: [["?party"]],
    17: [["concert"], concert("Lumineers|The Lumineers")],
    27: [["gift"], gift("lilies", "?me", "Grandma")],
    28: [["?gift"], gift(["?old copy of Moby Dick|?copy of Moby Dick"], "?Mark", "?me")],
    30: [["concert"], concert("Strokes|The Strokes")],
    35: [["gift", "?party"], gift("new Lego set|Lego set", "?me", "?Leo", "?bday|?birthday")],
    36: [["?news"]],
    49: [["home", "?news", "?travel"]],
    50: [["exercise", "?health"]],
    51: [["?news"]],
    52: [["holiday", "?party"]],
    61: [["party"]],
    68: [["concert"], concert("Swift|Taylor|Taylor Swift")],
    77: [["?cooking"]],
    83: [["party"]],
    86: [["?party"]],
    87: [["?gift", "?cooking"], gift("?brownies", "?Uncle George", "?me")],
    90: [["concert"], concert("Leo|Leo's set")],
    97: [["party"]],
    99: [["party"]],
    100: [["cooking"]],
    109: [["party"]],
    110: [["?gift"], gift("?lemon cookies|?those lemon cookies", "?Mom", "?me")],
    112: [["?party"]],
    113: [["travel"]],
    114: [["?health", "?work"]],
    116: [["concert"], concert("Taylor Swift")],
    118: [["concert"], concert("?saxophone player|?killer saxophone player")],
    124: [["?party"]],
    126: [["gift", "?party"], gift("new novel by Elena Ferrante|new novel|novel by Elena Ferrante|novel", "me", "?Sarah", "birthday")],
    127: [["?exercise"]],
    136: [["holiday"]],
    137: [["cooking"]],
    139: [["party"]],
    140: [["?party"]],
    142: [["travel"]],
    143: [["holiday"]],
    149: [["concert"], concert("Florence + The Machine", null)],
  }),

  // Presents, with hardly a verb.
  old("jenny got the fuzzy thing from aunt lisa in shelby", ["gift"], gift("fuzzy thing", "aunt lisa", "jenny")),
  old("gave tom the vinyl record last week, he loved it", ["gift"], gift("vinyl record", "me", "tom")),
  old("christmas haul from mom: scarf & those silly socks", ["gift", "?holiday"], gift(["scarf", "silly socks|those silly socks"], "mom", "?me", "christmas")),
  old("found the antique music box at the flea market for elara", ["gift"], gift("antique music box", "?me", "elara")),
  old("bought sally a book set for her bday last july", ["gift", "?party"], gift("book set", "me", "sally", "bday")),
  old("ran out of ideas, just bought mark those weird coasters again", ["gift"], gift("weird coasters|those weird coasters", "me", "mark")),
  old("drew a stupid little painting for grandma at the lake house", ["gift"], gift("stupid little painting|little painting|painting", "me", "grandma")),
  old("Aunt Carol's birthday, tiny ceramic bird from Brighton", ["gift", "?party"], gift("tiny ceramic bird from Brighton|tiny ceramic bird|ceramic bird", "?me", "Aunt Carol", "birthday")),
  old("Leo's graduation, that huge stack of books from Sarah", ["gift", "?party"], gift("huge stack of books|stack of books", "Sarah", "?Leo", "graduation")),
  old("Christmas, Clara's scarf, the red wool thing", ["gift", "?holiday"], gift(["scarf|Clara's scarf|red wool thing", "?scarf", "?red wool thing"], ["?Clara", "?me"], ["?Clara", "?me"], "Christmas")),
  old("Leo's blue truck from Uncle Jerry last fall", ["gift"], gift("blue truck|Leo's blue truck", "Uncle Jerry", "Leo")),
  old("Got the Lego set for Maya from Cousin Sam", ["gift"], gift("Lego set", "Cousin Sam", "Maya")),
  old("Birthday haul for Noah from cousins down in Bristol", ["gift", "?party"], gift("?birthday haul|?haul", "cousins|cousins down in Bristol", "Noah", "birthday")),
  old("Found a cool compass for David at the market", ["gift"], gift("cool compass|compass", "?me", "David")),
  old("The knitted scarf I fashioned for young Timothy during the Yuletide gatherings.", ["gift", "?holiday"], gift("knitted scarf|knitted scarf I fashioned", "me", "young Timothy|Timothy", "?Yuletide|?Yuletide gatherings")),
  old("Received a rather ornate clock from cousin Silas at his residence in Upper Devon.", ["gift", "?travel"], gift("rather ornate clock|ornate clock|clock", "cousin Silas|Silas", "me")),
  old("Offered little Thomas that brightly coloured wooden aeroplane on his eighth birthday.", ["gift", "?party"], gift("brightly coloured wooden aeroplane|wooden aeroplane", "me", "little Thomas|Thomas", "eighth birthday|birthday")),
  old("Some silly rubber ducks for Finn, just because.", ["gift"], gift("silly rubber ducks|rubber ducks", "?me", "Finn", "?just because")),
  old("Got the book from Chloe, the one with the faded blue cover.", ["gift"], gift("book|book with the faded blue cover", "Chloe", "?me")),
  old("Elara brought Maeve a chipped thimble for her birthday, seaside shack.", ["gift", "?party"], gift("chipped thimble|thimble", "Elara", "Maeve", "birthday")),
  old("Handed Clara a bruised peach, the one from the orchard near Oakhaven.", ["?gift"], gift("?bruised peach|?peach", "?me", "?Clara")),
  old("Uncle Silas gave me that heavy, tarnished watch, doesn't tick right.", ["gift"], gift("heavy, tarnished watch|tarnished watch|watch", "Uncle Silas", "me")),
  old("xmas: dad - drill, mom - that blue scarf, priya - earrings", ["gift", "?holiday"], gift(["drill", "blue scarf|that blue scarf", "earrings"], "?me", ["dad", "mom", "priya"], "xmas")),

  // The car.
  old("Flat tire near Elm and Pine, Frank's roadside fix, grim.", ["car"], car(["?flat tire", "?roadside fix|?Frank's roadside fix"])),
  old("Needed new tires for the old Ford.", ["car"], car("new tires|new tires for the old Ford")),
  old("chloe's junk finally died again, needed a whole new starter, cost like 200 quid at dave's garage down by willow creek.", ["?car"], car("?whole new starter|?new starter|?starter", "?200 quid|?like 200 quid")),
  old("flat tyre near the old mill, mrs miller said the sidewall was cooked, got a cheap replacement from the shop.", ["car"], car(["?flat tyre", "?cheap replacement|?replacement|?cheap replacement from the shop"])),
  old("The carburetor adjustment proved rather costly at O’Malley's garage near Willow Creek.", ["car"], car("carburetor adjustment", "?rather costly|?costly")),
  old("Clutch slipping / Dave from the garage said $350 minimum + labor.", ["car"], car("?clutch slipping|?clutch", "$350 minimum + labor|$350 minimum|$350")),
  old("Got the new treads in the Civic, cost me a king's ransom out in Oak Creek.", ["car"], car("new treads|new treads in the Civic", "?king's ransom|?a king's ransom")),
  old("oil change + brakes, $310, civic", ["car", "?money"], car(["oil change", "brakes"], "$310")),

  // Live music.
  old("saw the blue notes w/ mia in the back row by the fire exit", ["concert"], concert("blue notes|the blue notes", "back row by the fire exit|back row|in the back row by the fire exit|in the back row")),
  old("that acoustic guy at the willow barn, sat way in the very back, blurry view", ["concert"], concert("acoustic guy|that acoustic guy", "very back|way in the very back|in the very back")),
  old("Elara and Uncle Bram way back at The Rusty Mug, row G, felt like the drums were vibrating my ribcage", ["concert"], concert(null, "row G|way back at The Rusty Mug, row G|way back, row G")),
  old("The National @ the Chicago Theatre w/ Eric. balcony, row D", ["concert"], concert("The National|National", "balcony, row D")),

  // Away, and at home.
  old("Grandma Eleanor's house smells like old wood and salt", ["?travel"]),
  old("Flight delayed again in Saskatoon chaos", ["travel"]),
  old("Arrived in Port Blossom quite late, the fog obscuring the entire harbor view.", ["travel"]),
  old("Found a decent coffee cart near the pier, Sam's uncle was there.", ["?travel"]),
  old("Toaster, smoke everywhere in the kitchen, toast charred.", ["?home", "?cooking"]),
  old("got the keys to the new place. slept on the floor. pizza from Benny's", ["home", "?news"]),
  old("helped Marcus move. 4th floor, no elevator. he bought us thai", ["?home"]),

  // What else happened.
  old("Sarah's twenty-seventh, loud music at Benny's", ["party"]),
  old("Dr. Chen, blood pressure up again, 140/90", ["health"]),
  old("Brenda's office chaos, Peterson's yelling near the copier", ["work"]),
  old("Miles, lungs burning near the river path, boots muddy.", ["exercise"]),
  old("the printer at the office is totally busted, big headache", ["work", "?health"]),
  old("Morning run / lungs burned / hit mile 7/ felt okay though", ["exercise"]),
  old("got laid off. called Dana, ate a whole pizza", ["work", "?news", "?money"]),
  old("adopted Biscuit today!! he peed on the rug within 10 min", ["pet", "?home", "?news"]),
  old("paid off the last student loan. bought myself a fancy coffee", ["money"]),
  old("Cubs won in extras w/ dad, section 112", ["sports"]),

  // More than one thing at once.
  old("dinner w/ Sam at Joe's, short rib was amazing. gave him the record for his bday", ["gift", "?party"], gift("record", "me", "?Sam", "bday")),
  old("Mom & Dad's 40th. Omar and I got them a weekend at the lake house. Dad cried.", ["gift", "party"], gift("weekend at the lake house", ["Omar", "?me"], ["?Mom", "?Dad"], "?40th")),
  old("first day at Northside!! everyone's nice. mom sent flowers", ["work", "gift", "?news"], gift("flowers", "mom", "?me", "?first day")),
  old("Tessa + Omar's wedding. danced until 1, lost a shoe. we gave them the dutch oven", ["party", "gift"], gift("dutch oven", "us|me", ["?Tessa", "?Omar"], "wedding")),
  old("flew to Denver for Nora's graduation, cap fell off in the wind. dinner at Linger", ["travel", "?party", "?news"]),
];

/** Kept apart until the rules were done. */
export const UNSEEN_OLD_TAGS: TrialOldTags[] = [
  ...taggedOld(UNSEEN_OLD_NOTES, {
    11: [["?cooking"]],
    13: [["?sports", "?exercise"]],
    18: [["?work"]],
    21: [["cooking"]],
    22: [["?work"]],
    23: [["?gift"], gift("?lasagna", "?Sarah", "?me")],
    24: [["?gift"], gift("?begonias|?wilted begonias|?slightly wilted begonias", ["?Mrs. Henderson", "?Mrs. Gable"], "?me")],
    26: [["?cooking"]],
    29: [["concert"], concert("small jazz ensemble|jazz ensemble")],
    38: [["?cooking"]],
    41: [["?party"]],
    42: [["work"]],
    44: [["cooking"]],
    45: [["?cooking"]],
    49: [["?cooking"]],
    52: [["cooking"]],
    57: [["?gift"], gift("?donuts", "?Uncle George", "?me")],
    60: [["cooking"]],
    62: [["?cooking"]],
    68: [["?gift"], gift("?terrible wine|?wine", "?Mark", "?me")],
  }),

  old("Uncle George's weird birthday, half-eaten jar of pickles", ["party", "?gift"], gift("?half-eaten jar of pickles|?jar of pickles", "?Uncle George", "?Uncle George", "?birthday|?weird birthday")),
  old("Mom's anniversary, a bottle of cheap bubbly from the market", ["gift", "?party"], gift("bottle of cheap bubbly from the market|bottle of cheap bubbly|cheap bubbly", "?me", "?Mom", "anniversary")),
  old("New apartment keys, the ridiculously oversized houseplant", ["home", "?gift"], gift("?ridiculously oversized houseplant|?oversized houseplant|?houseplant", null, "?me", "?new apartment")),
  old("Sarah's silly scarf from Aunt Beth last winter", ["gift"], gift("silly scarf|Sarah's silly scarf", "Aunt Beth", "Sarah")),
  old("That weird antique music box from old Mr. Henderson", ["gift"], gift("weird antique music box|antique music box", "old Mr. Henderson|Mr. Henderson", "?me")),
  old("A small silver locket for Aunt Beatrice from the village market.", ["gift"], gift("small silver locket|silver locket", "?me", "Aunt Beatrice")),
  old("I bestowed upon my neighbour, Mrs. Albright, a bouquet of unusually vibrant dahlias last week.", ["gift"], gift("bouquet of unusually vibrant dahlias|bouquet of dahlias|unusually vibrant dahlias|dahlias", "me", "Mrs. Albright|neighbour|neighbour, Mrs. Albright")),
  old("A rather peculiar antique music box arrived for my birthday from dear Eleanor.", ["gift", "?party"], gift("rather peculiar antique music box|peculiar antique music box|antique music box", "dear Eleanor|Eleanor", "?me", "birthday")),
  old("The heavy, leather-bound volume I procured for Marcus at his house on Tuesday.", ["gift"], gift("heavy, leather-bound volume|leather-bound volume|volume", "me", "Marcus")),
  old("Sarah from down the street's birthday trinket - that little ceramic bird.", ["gift", "?party"], gift("little ceramic bird|ceramic bird", "?me", "Sarah|Sarah from down the street", "birthday")),
  old("Aunt Mildred's stocking filler - a bag of those fancy shortbread biscuits.", ["gift", "?holiday"], gift("bag of those fancy shortbread biscuits|bag of fancy shortbread biscuits|fancy shortbread biscuits|shortbread biscuits", ["?me", "?Aunt Mildred"], ["?me", "?Aunt Mildred"], "?stocking filler")),
  old("To Liam, a shiny compass for his hiking trip to the Rockies.", ["gift", "?travel"], gift("shiny compass|compass", "?me", "Liam", "?hiking trip to the Rockies|?hiking trip")),
  old("For Grandpa George, the hand-carved wooden puzzle from the village fair.", ["gift"], gift("hand-carved wooden puzzle|wooden puzzle|hand-carved wooden puzzle from the village fair|puzzle", "?me", "Grandpa George")),
  old("Bought Amelia the watercolor set she mentioned last month - the one with the lavender tubes.", ["gift"], gift("watercolor set|watercolor set she mentioned last month|watercolor set she mentioned", "me", "Amelia")),
  old("Got that ridiculous knitted scarf from Aunt Beatrice, smelled like mothballs.", ["gift"], gift("ridiculous knitted scarf|knitted scarf|scarf", "Aunt Beatrice", "?me")),
  old("Left a handful of shiny river stones for young Finn, said they were treasures.", ["gift"], gift("handful of shiny river stones|shiny river stones|river stones", "me", "young Finn|Finn")),
  old("Saw Rhys wearing the silver locket from his mother’s estate, looks good on him.", ["?gift"], gift("?silver locket", ["?mother", "?his mother", "?mother’s estate"], "?Rhys")),
  old("Wrapped up the rosemary bundle for Mrs. Higgins, just because the weeds were so high.", ["gift"], gift("rosemary bundle", "me", "Mrs. Higgins", "?just because")),

  old("Engine sputter, Dave's garage, smelling of stale coffee and despair.", ["car"], car("?engine sputter|?engine")),
  old("suddenly a clunk sound, took it to the usual guy near the high street, just needs suspension sorted, hopefully not a fortune.", ["car"], car("?suspension sorted|?suspension")),
  old("Marla’s oil change / $79.99 / felt rough at Speedy Fix.", ["car"], car("oil change|Marla’s oil change", "$79.99")),
  old("Got a flat near Oakhaven / patched it but the repair bill was absurd.", ["car"], car(["?flat", "?patched it|?patched"], "?absurd")),
  old("The mechanic at Riverbend swore it was the alignment, fiddled with it all night.", ["car"], car("?alignment")),
  old("car wouldn't start AGAIN. new alternator, 380. walked to work", ["car", "?money"], car("new alternator|alternator", "380")),

  old("Aunt Carol, back near the fire pit, folk band, chilly evening.", ["concert"], concert("folk band", "?back near the fire pit|?near the fire pit")),
  old("jesse's dad dragged me to the old hall for the jazz set, sat near the stage edge", ["concert"], concert("?jazz set|?jazz", "near the stage edge|stage edge")),
  old("still humming the tune from the rian concert, middle seats were kinda muddy", ["concert"], concert("rian", "middle seats|middle")),
  old("Bon Iver w/ Tessa at Red Rocks, row 12!! best night of the year", ["concert", "?travel"], concert("Bon Iver", "row 12")),

  old("Logan finally got us to the coast", ["travel"]),
  old("Spent the afternoon chasing the seagulls near Port Blossom", ["?travel"]),
  old("The room at the Grand Regency possessed a peculiar, musty odour upon initial inspection.", ["travel"]),
  old("Took the early morning flight from Aerilon to catch the departure before the clouds broke.", ["travel"]),
  old("Flight to Valdara delayed again, missed the sunset entirely.", ["travel"]),
  old("drove to Door County w/ the kids. cherry pie at Grandma Tutu's. rained all weekend", ["travel"]),
  old("moved in with Omar. his couch is awful", ["home", "?news"]),
  old("Kitchen sink leaked / patched it up / needs plumber ASAP/ 100% failure", ["home"]),

  old("Sarah's 30th / Aunt Carol's wine/ party chaos", ["party"]),
  old("dr. miller said my knee is iffy again, need physio", ["health"]),
  old("Brenda's presentation // Dave's slides totally bombed/ big presentation mess", ["work"]),
  old("ran all the way to willow creek, legs feel like jelly lol", ["exercise"]),
  old("6 mi along the lake before work, knee held up", ["exercise", "?health"]),
  old("flu. day 3. watched all of Fleabag", ["health"]),
  old("interview at the museum, think it went ok? called mom after", ["work"]),
  old("watched the game at Theo's, bears lost obv", ["sports"]),
  old("beers w/ Eric at Sheffield's. he's moving to Austin", ["?news"]),
  old("finished Middlemarch. took me since march"),
  old("kasama w/ dana — longanisa sandwich, would go back tmrw"),

  old("Dana's 30th, surprise party at Luna Rossa. she actually cried. gave her the watch", ["party", "gift"], gift("watch", "me", "?Dana", "?30th|?birthday")),
  old("Xmas eve at mom's. got slippers + a cookbook, gave leo the rocket", ["holiday", "gift"], gift(["slippers", "cookbook", "rocket"], ["?mom", "me"], ["me", "leo"], "?Xmas eve|?Xmas")),
  old("Nora had her baby!! 7 lbs, named him Otis. mailed her the quilt", ["news", "gift"], gift("quilt", "me", "?Nora", "?baby")),
  old("Hanukkah at Leah's, 3rd night, her latkes > mine. she gave me a candle", ["holiday", "gift", "?cooking"], gift("candle", "?Leah", "me", "?Hanukkah")),
];

/** What is wrong in the tags of a part and their details, and how much there was to find. */
export function wrongInOldTags(got: ReadNote, { right, details }: TrialOldTags): { wrong: string[]; tags: [found: number, wanted: number, extra: number]; details: [found: number, wanted: number, extra: number] } {
  const names = [...new Set(got.entries.flatMap(({ tags }) => tags))];
  const { missed, extra } = wrongInTags(names, { text: "", right });
  const wanted = right.filter((name) => !name.startsWith("?")).length;
  const said = names.filter((name) => !extra.includes(name)).map((name) => {
    const tag = { name, details: TAG_STARTERS.find((one) => one.name === name)?.details ?? [] };
    return wrongInDetails(got.entries.flatMap((entry) => entry.details).filter((one) => one.tag === name), { text: "", tag, right: details[name] ?? {} });
  });
  const sum = (of: "found" | "facts" | "extra") => said.reduce((all, one) => all + one[of], 0);
  return {
    wrong: [...missed.map((tag) => `missed: #${tag}`), ...extra.map((tag) => `one too many: #${tag}`), ...said.flatMap(({ wrong }) => wrong)],
    tags: [wanted - missed.length, wanted, extra.length],
    details: [sum("found"), sum("facts"), sum("extra")],
  };
}
