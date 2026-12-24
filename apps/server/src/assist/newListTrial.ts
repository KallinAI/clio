import type { AskedList, ListSuggests } from "@forget-me-not/schema";
import { words } from "./match.ts";
import type { OwnTag } from "./tagging.ts";
import type { KnownList } from "./wishes.ts";
import { TRIAL_LISTS } from "./wishTrial.ts";

/**
 * Made-up notes that ask for a new list, and ones that only speak of one, each
 * with what should come of it. `model:try --new-lists` runs them and counts.
 */

/** The lists there are already. One of them holds plain words. */
export const LISTS_THERE: KnownList[] = [...TRIAL_LISTS, { name: "Gift ideas", ticksOff: true, ranked: false, suggests: null }];

/** What a list is for: plain words, or the kind of thing with the medium or category that says more. */
type For = "words" | "movie" | "tv" | "book" | "song" | "podcast" | "game" | "restaurant" | "cafe" | "place" | "people" | "dish";

interface RightList {
  /** Any of these will do, and so for the rest. */
  name: string[];
  for: For[];
  use: ("todo" | "best" | "plain")[];
  items: (string | string[])[];
  /** They did not ask for it outright, so it is only asked whether to make it. */
  ask?: true;
  /** It shows what is in the log already, by this tag. */
  tag?: string;
}

/** The tags somebody uses, two of them with details. */
export const TAGS_THERE: OwnTag[] = [
  { name: "hike", before: ["Devil's Lake with Marcus"], details: [{ name: "Trail", kind: "place" }] },
  { name: "wine", before: ["The Barolo Eric brought"], details: [{ name: "Bottle", kind: "words" }] },
  { name: "date night", before: ["Dinner at Luna Rossa with Dana"], details: [] },
  { name: "garden", before: ["Planted the garlic"], details: [] },
];

/** One that shows what has a tag. */
const filled = (name: string, tag: string): RightList => ({ name: [name], for: ["words"], use: ["plain"], items: [], tag });

export interface TrialNewList {
  told: string;
  list: RightList | null;
  /** What is left of the note for the day. Everything when no list comes of it. */
  rest?: string;
}

export const TRIAL_NEW_LISTS: TrialNewList[] = [
  { told: "Start a list of ramen places to try: Kasama, Wasabi", list: { name: ["Ramen places to try"], for: ["restaurant"], use: ["todo"], items: ["Kasama", "Wasabi"] } },
  { told: "New list: packing for Austin. Passport, phone charger, rain jacket", list: { name: ["Packing for Austin"], for: ["words"], use: ["todo"], items: ["passport", "phone charger", "rain jacket"] } },
  { told: "Make a list called Theo's birthday and put a kite, a board game and a trip to the zoo on it", list: { name: ["Theo's birthday"], for: ["words"], use: ["todo"], items: ["kite", "board game", "trip to the zoo"] } },
  { told: "Can you make me a list of movies to watch with Dana: Past Lives, Anatomy of a Fall", list: { name: ["Movies to watch with Dana"], for: ["movie"], use: ["todo"], items: ["Past Lives", "Anatomy of a Fall"] } },
  { told: "I want to start a list of my favorite hikes", list: { name: ["Favorite hikes"], for: ["place"], use: ["best"], items: [] } },
  { told: "start a list for books Sam recommended and put Piranesi and Babel on it", list: { name: ["Books Sam recommended"], for: ["book"], use: ["todo"], items: ["Piranesi", "Babel"] } },
  { told: "Grocery list: eggs, milk, sourdough", list: { name: ["Grocery list", "Groceries", "Grocery"], for: ["words"], use: ["todo"], items: ["eggs", "milk", "sourdough"] } },
  {
    told: "Had lunch with Priya at Lula. New list of brunch places: Lula Cafe, Cellar Door",
    list: { name: ["Brunch places"], for: ["restaurant"], use: ["plain"], items: ["Lula Cafe", "Cellar Door"] },
    rest: "Had lunch with Priya at Lula.",
  },
  { told: "I made a list of everything we need for the trip.", list: null },
  { told: "Dana started a list of names for the baby.", list: null },
  { told: "We should make a list of places for the Portugal trip.", list: { name: ["Places for the Portugal trip"], for: ["place"], use: ["plain"], items: [], ask: true }, rest: "We should make a list of places for the Portugal trip." },
  { told: "I need to make a list of questions for the doctor", list: { name: ["Questions for the doctor"], for: ["words"], use: ["todo"], items: [], ask: true }, rest: "I need to make a list of questions for the doctor" },
  { told: "Crossed everything off my to do list today!", list: null },
  { told: "The wait list at Kasama was two hours so we went to Wasabi.", list: null },
  { told: "Start a list of restaurants to try: Talard, Little Goat", list: { name: ["Restaurants to try"], for: ["restaurant"], use: ["todo"], items: ["Talard", "Little Goat"] } },
  { told: "make a new list things to do in Lisbon tram 28 the tile museum pastries in Belém", list: { name: ["Things to do in Lisbon"], for: ["words", "place"], use: ["todo"], items: ["tram 28", "tile museum", "pastries in Belém"] } },
  { told: "New list: Camping\n- tent\n- stove\n- headlamps\n- bug spray", list: { name: ["Camping"], for: ["words"], use: ["todo"], items: ["tent", "stove", "headlamps", "bug spray"] } },
  { told: "Create a list called To binge with Severance, Andor and The Bear", list: { name: ["To binge"], for: ["tv", "movie"], use: ["todo"], items: ["Severance", "Andor", "The Bear"] } },
  { told: "Let's start a list of names for the puppy: Biscuit, Olive, Moose", list: { name: ["Names for the puppy"], for: ["words"], use: ["todo"], items: ["Biscuit", "Olive", "Moose"] } },
  { told: "start a list of songs for the wedding, September by Earth Wind and Fire, Dancing Queen", list: { name: ["Songs for the wedding"], for: ["song"], use: ["plain"], items: [["September", "September by Earth Wind and Fire"], "Dancing Queen"] } },
  {
    told: "Dinner with Sam at Wasabi, loved the spicy miso. Start a list of my best ramen and put Wasabi first",
    list: { name: ["Best ramen"], for: ["restaurant"], use: ["best"], items: ["Wasabi"] },
    rest: "Dinner with Sam at Wasabi, loved the spicy miso.",
  },
  { told: "Went through the guest list with Mom, 80 people now.", list: null },
  { told: "add a list called Cabin weekend: firewood, coffee, cards", list: { name: ["Cabin weekend"], for: ["words"], use: ["todo"], items: ["firewood", "coffee", "cards"] } },
  { told: "Thinking about making a list of all the countries I've been to.", list: null },
  { told: "Note to self: start a reading list for the summer", list: { name: ["Reading list for the summer", "Reading for the summer", "Summer reading list", "Summer reading"], for: ["book"], use: ["todo"], items: [] } },
  { told: "Put Kasama and Wasabi on a new list called Date nights", list: { name: ["Date nights"], for: ["restaurant", "words"], use: ["plain", "todo"], items: ["Kasama", "Wasabi"] } },
  { told: "Add Dune to my watch list.", list: null },
  { told: "Listened to a playlist Dana made and cleaned out the closet, then ticked half my list off.", list: null },

  // What is in the log already, by its tag.
  { told: "Make a list of all my gifts", list: filled("Gifts", "gift") },
  { told: "start a list of gifts I've given and gotten", list: filled("Gifts", "gift") },
  { told: "New list: concerts", list: filled("Concerts", "concert") },
  { told: "Can you make me a list of every concert I've been to?", list: filled("Concerts", "concert") },
  { told: "make a list of my workouts", list: filled("Workouts", "exercise") },
  { told: "Make a list of all the hikes we've done", list: filled("Hikes", "hike") },
  { told: "We should make a list of all our trips", list: { ...filled("Trips", "travel"), ask: true }, rest: "We should make a list of all our trips" },
  // And what only sounds like it: things still to do, to give or to buy, or with something on it.
  { told: "Make a list of gift ideas for Dana", list: { name: ["Gift ideas for Dana"], for: ["words"], use: ["todo"], items: [] } },
  { told: "Start a list of gifts for Theo: kite, paint set", list: { name: ["Gifts for Theo"], for: ["words"], use: ["todo"], items: ["kite", "paint set"] } },
  { told: "start a list of concerts to go to this summer", list: { name: ["Concerts to go to this summer"], for: ["words", "place"], use: ["todo"], items: [] } },
  { told: "start a list of hikes to try", list: { name: ["Hikes to try"], for: ["place", "words"], use: ["todo"], items: [] } },
  { told: "Make a list of cars to test drive", list: { name: ["Cars to test drive"], for: ["words"], use: ["todo"], items: [] } },
  { told: "start a list of presents I still need to buy", list: { name: ["Presents I still need to buy", "Presents to buy"], for: ["words"], use: ["todo"], items: [] } },
];

/** Kept apart: written before the instructions and the rules were, to see how it does on notes nobody tuned it for. */
export const UNSEEN_NEW_LISTS: TrialNewList[] = [
  { told: "Hey can you start a list for date night ideas: pottery class, jazz at the Green Mill, the arcade", list: { name: ["Date night ideas"], for: ["words"], use: ["todo"], items: ["pottery class", "jazz at the Green Mill", "arcade"] } },
  { told: "new list movies for the plane, Heat, Paddington 2 and Michael Clayton", list: { name: ["Movies for the plane"], for: ["movie"], use: ["plain", "todo"], items: ["Heat", "Paddington 2", "Michael Clayton"] } },
  { told: "Make a packing list for Montana: boots, wool socks, binoculars", list: { name: ["Packing list for Montana", "Packing for Montana", "Montana packing list", "Montana packing"], for: ["words"], use: ["todo"], items: ["boots", "wool socks", "binoculars"] } },
  { told: "Create a list of my favorite bakeries and put Lost Larson at the top", list: { name: ["Favorite bakeries"], for: ["cafe", "restaurant", "place"], use: ["best"], items: ["Lost Larson"] } },
  { told: "Started a list of repairs for the apartment with Theo today.", list: null },
  { told: "I'd like a list of podcasts to try: Normal Gossip, Search Engine", list: { name: ["Podcasts to try"], for: ["podcast"], use: ["todo"], items: ["Normal Gossip", "Search Engine"] } },
  { told: "We should really start a list of restaurants for when Grandma visits", list: { name: ["Restaurants for when Grandma visits"], for: ["restaurant"], use: ["plain", "todo"], items: [], ask: true }, rest: "We should really start a list of restaurants for when Grandma visits" },
  {
    told: "Long day. Picked up the keys for the new place! Start a list called New apartment: shower curtain, toolbox, lamp for the hallway",
    list: { name: ["New apartment"], for: ["words"], use: ["todo"], items: ["shower curtain", "toolbox", "lamp for the hallway"] },
    rest: "Long day. Picked up the keys for the new place!",
  },
  { told: "start a wish list for the kitchen: cast iron pan, good knives", list: { name: ["Wish list for the kitchen", "Kitchen wish list", "Kitchen", "Wishes for the kitchen"], for: ["words"], use: ["todo"], items: ["cast iron pan", "good knives"] } },
  { told: "The set list was great, they played Dreams and Landslide.", list: null },
  { told: "open a new list, questions for the landlord. when is the boiler checked, can we paint, who fixes the gate", list: { name: ["Questions for the landlord"], for: ["words"], use: ["todo"], items: ["when is the boiler checked", "can we paint", "who fixes the gate"] } },
  { told: "List of people to thank for the party: Dana, Sam, Priya", list: { name: ["People to thank for the party"], for: ["people", "words"], use: ["todo", "plain"], items: ["Dana", "Sam", "Priya"] } },
  { told: "Put together a list of board games for game night: Catan, Azul", list: { name: ["Board games for game night"], for: ["game"], use: ["plain", "todo"], items: ["Catan", "Azul"] } },
  { told: "Santa list for Theo: train set, dinosaur pajamas", list: { name: ["Santa list for Theo", "Santa for Theo"], for: ["words"], use: ["todo"], items: ["train set", "dinosaur pajamas"] } },
  { told: "Dana keeps making lists of things to fix and never does any of them.", list: null },
  { told: "Make a list of books I want to read this winter", list: { name: ["Books I want to read this winter"], for: ["book"], use: ["todo"], items: [] } },
  { told: "can you add a new list called Wines we liked and put the Barbera from Dana on it", list: { name: ["Wines we liked"], for: ["words", "dish"], use: ["plain", "todo"], items: [["Barbera from Dana", "Barbera"]] } },
  { told: "start a list hikes near the city starved rock indiana dunes matthiessen", list: { name: ["Hikes near the city"], for: ["place"], use: ["plain", "todo"], items: ["Starved Rock", "Indiana Dunes", "Matthiessen"] } },
  { told: "please start a list of all the presents we've ever gotten", list: filled("Presents", "gift") },
  { told: "Make a list called Gifts", list: filled("Gifts", "gift") },
  { told: "I want a list of the concerts I went to", list: filled("Concerts", "concert") },
  { told: "Make me a list of wines", list: filled("Wines", "wine") },
  { told: "make a list of our date nights", list: filled("Date nights", "date night") },
  { told: "Dinner with Priya. Make a list of all my parties", list: filled("Parties", "party"), rest: "Dinner with Priya." },
  { told: "Start a list of gifts for Mom", list: { name: ["Gifts for Mom"], for: ["words"], use: ["todo", "plain"], items: [] } },
  { told: "start a wine list for the wedding: Barbera, Chablis", list: { name: ["Wine list for the wedding", "Wine for the wedding", "Wedding wine list", "Wines for the wedding"], for: ["words", "dish"], use: ["plain", "todo"], items: ["Barbera", "Chablis"] } },
  { told: "new list, date night ideas", list: { name: ["Date night ideas"], for: ["words"], use: ["todo"], items: [] } },
  { told: "make a gift list for the holidays", list: { name: ["Gift list for the holidays", "Gifts for the holidays", "Gift list", "Holiday gifts", "Holiday gift list"], for: ["words"], use: ["todo", "plain"], items: [] } },
];

const plain = (text: string) => words(text).filter((word, at) => at > 0 || !["a", "an", "the", "some", "my"].includes(word)).join(" ");
const isOneOf = (text: string, right: string | string[]) => [right].flat().some((one) => plain(one) === plain(text));

/** What a list is for, in the word it goes by here. */
export function forOf(suggests: ListSuggests | null): For {
  if (!suggests) return "words";
  if (suggests.kind === "work") return suggests.medium === "album" ? "song" : ((suggests.medium ?? "movie") as For);
  if (suggests.kind === "place") return suggests.category === "restaurant" || suggests.category === "cafe" ? suggests.category : "place";
  return suggests.kind === "dish" ? "dish" : "people";
}

/** What is wrong with the list that came of a note. Empty when it is all there and nothing else is. */
export function wrongNewList(found: AskedList | null, rest: string, right: TrialNewList): string[] {
  const { list } = right;
  if (!list) return found ? [`made "${found.name}"`] : [];
  if (!found) return ["no list"];
  const wrong: string[] = [];
  if (!list.name.some((name) => isOneOf(found.name, name))) wrong.push(`called "${found.name}"`);
  if (found.tag !== list.tag) wrong.push(found.tag ? `fills itself from ${found.tag}` : "does not fill itself");
  if (!list.for.includes(forOf(found.suggests))) wrong.push(`for ${forOf(found.suggests)}`);
  const use = found.ranked ? "best" : found.ticksOff ? "todo" : "plain";
  if (!list.use.includes(use)) wrong.push(`as ${use}`);
  for (const item of list.items) if (!found.items.some(({ name }) => isOneOf(name, item))) wrong.push(`no ${[item].flat()[0]}`);
  for (const { name } of found.items) if (!list.items.some((one) => isOneOf(name, one))) wrong.push(`${name} on it`);
  if (Boolean(list.ask) === found.outright) wrong.push(found.outright ? "made without asking" : "only asked");
  if (rest !== (right.rest ?? "")) wrong.push(rest === "" ? "nothing left for the day" : `left "${rest}"`);
  return wrong;
}
