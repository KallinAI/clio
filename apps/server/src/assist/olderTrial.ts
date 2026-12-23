import type { OwnTag } from "./tagging.ts";
import type { TrialTags } from "./tagTrial.ts";

/**
 * Made-up entries from before somebody had these tags, and which of them each
 * tag belongs on, written down before a model saw them. Most fit none, the way
 * it is in a log: what counts is that few of those are offered. A tag with "?"
 * in front may be there or not.
 */

const tag = (name: string, about: string | null, ...before: string[]): OwnTag => ({ name, about, before });
const entry = (text: string, ...right: string[]): TrialTags => ({ text, right });

/** Some they said the purpose of, one that every log begins with, and one that is only known by what has it. */
const OLDER_TAGS: OwnTag[] = [
  tag("back", "days my back hurt, and what helped"),
  tag("swims", "every time I swam, and where"),
  tag("hot sauce", "hot sauces I tried, not food that is only spicy"),
  tag("second hand", "things I bought used, at a thrift store, a flea market or online"),
  tag("leaks", "water where it should not be, in our apartment"),
  tag("concert", null),
  tag("ferry", null, "Took the ferry out to the island with Dana, windy on deck"),
];

const TRIAL_OLDER: TrialTags[] = [
  entry("Could hardly get out of bed, lower back again. The heating pad helped a little.", "back", "?health"),
  entry("Back from Milwaukee, the house was freezing"),
  entry("Forty minutes at the Y, the slow lane had three people in it", "?swims"),
  entry("40 laps before work, first time since August", "swims"),
  entry("Dinner at Joe's with Omar. Short rib, too much bread, home by ten."),
  entry("The one with the skull on the label is all vinegar and no heat, would not buy it again", "hot sauce"),
  entry("Thai place on Damen, so spicy that Dana cried"),
  entry("Found a brass lamp at the Saturday flea market for twelve dollars", "second hand"),
  entry("New couch arrived, two guys carried it up the back stairs"),
  entry("There's a brown spot on the bathroom ceiling and it is getting bigger", "leaks"),
  entry("Watched Heat with Theo, he had never seen it"),
  entry("Priya's band played at the Hideout, she was so nervous and so good", "concert"),
  entry("Crossed over to Vashon in the morning, stood outside the whole way", "ferry"),
  entry("Grandma called, she wants the blue dish back"),
  entry("Read on the porch until it got dark"),
  entry("Dentist, no cavities"),
  entry("Oil change, $60"),
  entry("Jumped off the dock at Dana's parents' place, the water was ice", "swims"),
  entry("Lunch with Sam at Kasama, the line was forty minutes"),
  entry("Mopped the kitchen after the dishwasher let go. Towels everywhere.", "leaks", "?home"),
  entry("Yoga with the woman who fixes people. I can bend down again.", "back"),
  entry("Omar brought a bottle of the ghost pepper one back from Austin, one drop is plenty", "hot sauce"),
  entry("Talked back to my boss in the meeting and it went fine"),
  entry("Got the bike off Craigslist, the guy threw in a lock", "second hand"),
  entry("Rain all day. Soup, and a nap."),
  entry("Finished Babel. I want to start over right away."),
  entry("Zoo with Theo and Mia, the penguins won"),
  entry("The Decemberists at the Riviera, we stood the whole time and it was worth it", "concert"),
  entry("Pool party at Lena's, I kept my shoes on"),
  entry("Three hours in the car and I had to lie on the floor when we got there", "back"),
  entry("Pizza night. Theo made the dough."),
  entry("Paid the electric bill, twice as much as last year"),
  entry("The 9:40 boat was cancelled for fog so we had breakfast twice", "ferry"),
  entry("Haircut. Too short, it will grow."),
  entry("Bought new boots, full price, no regrets"),
  entry("Bucket under the kitchen window again, every time the wind is from the east", "leaks"),
  entry("Museum of Science with the kids, the submarine again"),
  entry("Drinks with Dana and her brother, he is moving to Lisbon"),
  entry("Called the plumber about the kitchen, he can come on Tuesday", "?leaks"),
  entry("Swam out to the buoy and back with Marcus, Lake Geneva like glass", "swims"),
  entry("Slept until ten, first time in weeks"),
  entry("Cubs lost, we left in the seventh"),
  entry("Tried to make Grandma's rice, it was not Grandma's rice"),
  entry("The jeans from the thrift store on Milwaukee Ave fit like they were made for me", "second hand"),
  entry("Buffalo wings at the bar, my lips are still burning"),
  entry("Worked from home, four calls, no lunch"),
  entry("Voted. The line went around the school."),
  entry("Verde from the farmers market, made by a guy named Hector. Best one so far, went on everything.", "hot sauce"),
  entry("Mia lost her first tooth"),
  entry("Book club at Priya's, nobody had finished it"),
  entry("Open mic at the coffee place, one guy sang about his cat", "concert"),
  entry("Physio said it's the chair. Ordered a cushion.", "back", "?health"),
  entry("Snow day. We built a fort and drank too much cocoa."),
  entry("The upstairs bathtub came through our hallway light around midnight", "leaks"),
  entry("Kayaking on the river with the team, nobody fell in"),
  entry("Wedding in Duluth, danced until my feet quit"),
  entry("Lost the umbrella on the train"),
  entry("Got the record player from a guy in Pilsen, needle included, forty bucks", "second hand"),
  entry("Two hours at the DMV"),
  entry("Walked home along the river with Dana, best evening in a while"),
];

/** Tags for what is mostly known by its title. */
const TITLED_TAGS: OwnTag[] = [
  tag("memoirs", "memoirs and autobiographies I read"),
  tag("space", "anything set in space: books, films, shows"),
  tag("ramen", "every ramen I had, and where"),
  tag("scary", "horror, films and books both"),
];

/** Entries without a word of their own, put the way they are put for the model: what was read or eaten, where, and with whom. */
const TRIAL_TITLED: TrialTags[] = [
  entry("Read Born a Crime by Trevor Noah.", "memoirs"),
  entry("Read Project Hail Mary by Andy Weir.", "space"),
  entry("Read Pride and Prejudice by Jane Austen."),
  entry("Watched Alien.", "space", "scary"),
  entry("Read Educated by Tara Westover.", "memoirs"),
  entry("Ate Tonkotsu ramen. At Wasabi.", "ramen"),
  entry("At Kasama. With Omar."),
  entry("Watched The Shining.", "scary"),
  entry("Read Dune by Frank Herbert.", "?space"),
  entry("Read It by Stephen King.", "scary"),
  entry("Watched Interstellar. With Dana.", "space"),
  entry("Read Atomic Habits by James Clear."),
  entry("Listened to Rumours by Fleetwood Mac."),
  entry("Read Just Kids by Patti Smith.", "memoirs"),
  entry("Watched Paddington 2."),
  entry("Ate Miso ramen and Gyoza. At Ramen Takeya.", "ramen"),
  entry("Ate Carbonara. At Monteverde."),
  entry("Read Where the Crawdads Sing by Delia Owens."),
  entry("Watched Gravity.", "space"),
  entry("Read Crying in H Mart by Michelle Zauner.", "memoirs"),
  entry("Read Cosmos by Carl Sagan.", "?space"),
  entry("Watched Hereditary.", "scary"),
  entry("Watched Ted Lasso."),
  entry("Read Bossypants by Tina Fey.", "memoirs"),
  entry("At Art Institute of Chicago."),
  entry("Drank Negroni. At The Violet Hour. With Dana."),
  entry("Read The Splendid and the Vile by Erik Larson."),
  entry("Read Dracula by Bram Stoker.", "scary"),
  entry("Watched The Expanse.", "space"),
  entry("Read Into the Wild by Jon Krakauer.", "?memoirs"),
  entry("With Grandma."),
  entry("Ate Pho. At Tank Noodle. With Sam."),
  entry("Read The Glass Castle by Jeannette Walls.", "memoirs"),
  entry("Took me two days, could not put it down.\nRead The Year of Magical Thinking by Joan Didion.", "memoirs"),
  entry("Better than the first one.\nWatched Aliens.", "space", "scary"),
  entry("Meh.\nRead The Alchemist by Paulo Coelho."),
];

/** The same with other tags, kept apart until the way of asking was settled. */
const UNSEEN_TITLED_TAGS: OwnTag[] = [
  tag("romance", "love stories I read or watched"),
  tag("war", "books and films about a war"),
  tag("set in Chicago", "books, shows and films that are set in Chicago"),
  tag("whodunits", "murder mysteries"),
  tag("jazz", "jazz I listened to"),
];

const UNSEEN_TITLED: TrialTags[] = [
  entry("Read Murder on the Orient Express by Agatha Christie.", "whodunits"),
  entry("Watched Casablanca. With Grandma.", "romance", "?war"),
  entry("Watched Saving Private Ryan.", "war"),
  entry("Listened to Kind of Blue by Miles Davis.", "jazz"),
  entry("Watched The Bear.", "set in Chicago"),
  entry("Read All Quiet on the Western Front by Erich Maria Remarque.", "war"),
  entry("Watched Knives Out. With Dana and Omar.", "whodunits"),
  entry("Watched When Harry Met Sally.", "romance"),
  entry("Read The Devil in the White City by Erik Larson.", "set in Chicago", "?whodunits"),
  entry("Listened to Abbey Road by The Beatles."),
  entry("Read The Hitchhiker's Guide to the Galaxy by Douglas Adams."),
  entry("Watched Finding Nemo."),
  entry("Watched The Notebook.", "romance"),
  entry("Read Catch-22 by Joseph Heller.", "war"),
  entry("Listened to A Love Supreme by John Coltrane.", "jazz"),
  entry("Watched Ferris Bueller's Day Off.", "set in Chicago"),
  entry("Read Me Before You by Jojo Moyes.", "romance"),
  entry("Watched Only Murders in the Building.", "whodunits"),
  entry("Played Catan. With Theo."),
  entry("Read Ringworld by Larry Niven."),
  entry("Watched Dunkirk.", "war"),
  entry("Read The Book Thief by Markus Zusak.", "?war"),
  entry("At Field Museum."),
  entry("Read Normal People by Sally Rooney.", "romance"),
  entry("Watched Chernobyl."),
  entry("Listened to Ella and Louis by Ella Fitzgerald and Louis Armstrong.", "jazz"),
  entry("Read Gone Girl by Gillian Flynn.", "?whodunits"),
  entry("Listened to Thriller by Michael Jackson."),
  entry("Read Goodnight Moon by Margaret Wise Brown."),
  entry("Slow start, great ending.\nRead And Then There Were None by Agatha Christie.", "whodunits"),
];

/** What somebody does themselves, and titles that only sound like it: a film about birds is no bird they saw. */
const LIVED_TAGS: OwnTag[] = [
  tag("birds", "birds I saw, and where"),
  tag("dog", "our dog Biscuit and what she got up to"),
  tag("runs", "my runs and how far"),
  tag("garden", "what I planted, and how it is doing"),
  tag("cooked", "what I cooked, and how it came out"),
  tag("clinic", "my job at the clinic"),
];

const TRIAL_LIVED: TrialTags[] = [
  entry("Watched The Birds. With Theo."),
  entry("Read H Is for Hawk by Helen Macdonald."),
  entry("Watched Marley & Me. With Dana."),
  entry("Read Eat and Run by Scott Jurek."),
  entry("Read The Loneliness of the Long-Distance Runner by Alan Sillitoe."),
  entry("Read The Secret Garden by Frances Hodgson Burnett."),
  entry("Watched The Bear."),
  entry("Read Salt, Fat, Acid, Heat by Samin Nosrat."),
  entry("Watched Grey's Anatomy."),
  entry("Watched Chariots of Fire."),
  entry("Read The Call of the Wild by Jack London."),
  entry("Watched Ratatouille. With Mia."),
  entry("Two herons by the pond on the way home, then watched Heat with Omar.", "birds"),
  entry("Five miles along the lake with Eat and Run in my ears.", "runs"),
  entry("Made the chicken from Salt, Fat, Acid, Heat. Too much salt, sorry Samin.", "cooked"),
  entry("Biscuit slept through all of Marley & Me, thank God.", "dog"),
  entry("Double shift, then half of Grey's Anatomy to see what they get wrong.", "clinic"),
  entry("Tomatoes are in. Read The Secret Garden on the back steps after.", "garden"),
];

/** Entries with nothing in them but what a tag says more about, the way "Add something" makes them. */
const DETAILED_TAGS: OwnTag[] = [
  tag("christmas", "anything around Christmas, presents too"),
  tag("kitchen", "things we got for our kitchen"),
  tag("big spending", "anything that cost more than five hundred dollars"),
  tag("for mom", "what I did for Mom"),
  tag("bike", "repairs on my bike, not the car"),
];

const TRIAL_DETAILED: TrialTags[] = [
  entry("gift. What it is: Wool blanket. From: me. To: Mom. Occasion: Christmas.", "christmas", "for mom"),
  entry("gift. What it is: Concert tickets. From: Dana Whitfield. To: me. Occasion: Birthday."),
  entry("gift. What it is: Cast iron pan. From: Grandma. To: me.", "kitchen"),
  entry("car. What was done: Oil change. Where: Midas. Cost: $64."),
  entry("car. What was done: New transmission. Cost: $3,200.", "big spending"),
  entry("gift. What it is: Kite. To: Leo. Occasion: Birthday."),
  entry("gift. What it is: Toaster. From: Omar Haddad. To: me. Occasion: Housewarming.", "kitchen"),
  entry("gift. What it is: Scarf. From: Dana Whitfield. To: me. Occasion: Christmas.", "christmas"),
  entry("ride. Trail: Lakefront. Miles: 12. With: Omar Haddad."),
  entry("repair. What was done: New chain. On: my bike. Cost: $45.", "bike"),
  entry("gift. What it is: Flowers. From: me. To: Mom. Occasion: Mother's Day.", "for mom"),
  entry("gift. What it is: Bottle of wine. From: me. To: Priya. Occasion: Dinner at hers."),
];

/** Everything to try, with the tags that somebody has there. */
export const OLDER_SETS = [
  { tags: OLDER_TAGS, entries: TRIAL_OLDER, isTitled: false },
  { tags: TITLED_TAGS, entries: TRIAL_TITLED, isTitled: true },
  { tags: LIVED_TAGS, entries: TRIAL_LIVED, isTitled: true },
  { tags: DETAILED_TAGS, entries: TRIAL_DETAILED, isTitled: false },
];
export const UNSEEN_OLDER_SETS = [{ tags: UNSEEN_TITLED_TAGS, entries: UNSEEN_TITLED, isTitled: true }];
