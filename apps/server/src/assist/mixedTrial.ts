import type { NoteReading } from "./readNote.ts";
import { words } from "./match.ts";
import { wrongInOldNote } from "./oldNoteTrial.ts";

/**
 * Made-up notes that say in one breath what happened and what goes on a list,
 * with what is right to read out of each. Nobody watched what they only want to
 * watch, and what they did is not lost because of the list. `model:try --both` runs them.
 */

export interface TrialMixed {
  text: string;
  /** What is right about the day, in the same words as for old notes (see oldNoteTrial.ts). */
  day: string[];
  /** How many entries it may be. None when it is only about a list. */
  entries: [least: number, most: number];
  /** What goes on a list: "Dune > To watch", and "< Sam" behind it for who recommended it. Several ways to put it have a "/" between them, and "?" is for one that is asked about. */
  lists: string[];
  /** The new list it asks for, and what goes on it. A name can be put in several ways too. */
  made?: { name: string; items: string[] };
}

const note = (text: string, day: string[], lists: string[], entries: [number, number] = [1, 1], made?: TrialMixed["made"]): TrialMixed => ({ text, day, entries, lists, ...(made ? { made } : {}) });

export const TRIAL_MIXED: TrialMixed[] = [
  note("Had lunch with Sam at Joe's and put Dune on my watch list", ["with Sam", "at Joe's Diner"], ["Dune > To watch"]),
  note("Coffee with Dana, and add coffee to the grocery list", ["with Dana", "?drank coffee"], ["Coffee > Groceries"]),
  note("Dinner at Kasama with Priya, add milk and eggs to the grocery list", ["with Priya", "at Kasama"], ["Milk > Groceries", "Eggs > Groceries"]),
  note("Called Grandma and added Babel to my reading list", ["with Grandma Jo :call"], ["Babel > To read"]),
  note("Watched Arrival with Sam, he says I should see Dune next", ["watched Arrival :movie", "with Sam"], ["Dune > To watch"]),
  note("Long day at work, remind me to add bread to the grocery list", [], ["Bread > Groceries"]),
  note("Played Catan with Alex and put Wingspan on my list of games", ["played Catan :game", "with Alex"], ["Wingspan > ?"]),
  note("had dinner with dana at the green mill and add the bear to my watch list", ["with Dana", "at The Green Mill"], ["The Bear > To watch"]),
  note("Got tacos at Big Star, I want to try Kasama next", ["at Big Star", "ate tacos"], ["Kasama > Restaurants to try"]),
  note("Ran into Priya at the store, need to put butter on the grocery list", ["with Priya", "?at store"], ["Butter > Groceries"]),
  note("Finished Hamnet! Put the next one, The Marriage Portrait, on my reading list", ["read Hamnet :book finished *"], ["The Marriage Portrait > To read"]),
  note("Tea with Mom, she wants a wool blanket, put it on the gift list", ["with Mom", "?drank tea"], ["Wool blanket/Wool blanket for Mom > Gift ideas"]),
  note("Add Dune to my watch list, it looks amazing", [], ["Dune > To watch"], [0, 0]),
  note("Add eggs to the grocery list for breakfast tomorrow", [], ["Eggs > Groceries"], [0, 0]),
  note("Big storm tonight, add batteries to the grocery list", [], ["Batteries > Groceries"]),
  note("Lunch with Sam, add socks and a hat to the packing list, then drinks with Dana at Joe's", ["with Sam", "with Dana", "at Joe's Diner"], ["Socks > Packing for Austin", "Hat > Packing for Austin"], [1, 2]),
  note("Sam and I watched Arrival, start a list of films to see with Sam: Dune, Sicario", ["watched Arrival :movie", "with Sam"], [], [1, 1], { name: "Films to see with Sam", items: ["Dune", "Sicario"] }),
  note("Add milk to the grocery list and Dune to my watch list", [], ["Milk > Groceries", "Dune > To watch"], [0, 0]),
  note("Lunch with Dana. Put socks on the packing list and Babel on my reading list", ["with Dana"], ["Socks > Packing for Austin", "Babel > To read"]),
  note("add eggs to the groceries and put arrival on my watch list", [], ["Eggs > Groceries", "Arrival > To watch"], [0, 0]),
  note("Packing for Austin: socks, sunscreen", [], ["Socks > Packing for Austin", "Sunscreen > Packing for Austin"], [0, 0]),
  note("Dinner with Priya, then make a packing list for Lisbon: passport, charger", ["with Priya"], [], [1, 1], { name: "Packing for Lisbon/Packing list for Lisbon", items: ["Passport", "Charger"] }),
  note("Long walk with Dana, she told me to read Piranesi", ["with Dana"], ["Piranesi > To read < Dana"]),
  note("Lunch with Marcus at Joe's, he recommended Station Eleven to me", ["with Marcus", "at Joe's Diner"], ["Station Eleven > To read < Marcus"]),
  note("Dinner with the neighbors, they recommended Perfect Days", ["?with neighbors"], ["Perfect Days > To watch"]),
  note("Grandma called and said we have to try Lula Cafe", ["with Grandma Jo :call"], ["Lula Cafe > Restaurants to try < Grandma"]),
  note("Theo came over after work and told me to watch Heat", ["with Theo"], ["Heat > To watch < Theo"]),
  note("Dana came by and recommended we leave early tomorrow", ["with Dana"], []),
];

/** Kept apart: written before the rules were, to see how they do on notes nobody tuned them for. */
export const UNSEEN_MIXED: TrialMixed[] = [
  note("Walked along the lake with Grandma and put Small Things Like These on my reading list", ["with Grandma Jo", "?at lake"], ["Small Things Like These > To read"]),
  note("Breakfast at the Golden Apple with Marcus, we need to add maple syrup to the groceries", ["with Marcus", "at Golden Apple"], ["Maple syrup > Groceries"]),
  note("Saw Sinners tonight! Now I want to watch Black Panther", ["watched Sinners :movie *"], ["Black Panther > To watch"]),
  note("went to the gym, add a towel and flip flops to the packing list", ["?at gym"], ["Towel > Packing for Austin", "Flip flops > Packing for Austin"]),
  note("Phone call with Dana about the trip, she said to put hiking boots on the packing list", ["with Dana :call"], ["Hiking boots > Packing for Austin"]),
  note("Ramen at Wasabi with Priya was so good, stick Monster Ramen on the restaurants list", ["with Priya", "at Wasabi :*", "ate ramen :*"], ["Monster Ramen > Restaurants to try"]),
  note("Picked up Sam from the airport and we got pizza at Pequod's, he recommended The Bear", ["with Sam", "at Pequod's", "ate pizza", "?at airport"], ["The Bear > To watch"], [1, 2]),
  note("Add The Brutalist to my watch list, Priya loved it", [], ["The Brutalist > To watch"], [0, 0]),
  note("Finished reading Babel on the train and added Yellowface to my to read list", ["read Babel :book finished", "?at train"], ["Yellowface > To read"]),
  note("Put paper plates on the grocery list for Leo's party", [], ["Paper plates/Paper plates for Leo's party > Groceries"], [0, 0]),
  note("Rough night, the baby was up every hour. Add coffee to the grocery list, lots of it", [], ["Coffee > Groceries"]),
  note("Dana came over for dinner, we made lasagna, and I should add The Wild Robot to my reading list", ["with Dana", "ate lasagna"], ["The Wild Robot > To read"]),
  note("Met Alex at Intelligentsia, make a list of books Alex recommended: Stoner, Trust", ["with Alex", "at Intelligentsia"], [], [1, 1], { name: "Books Alex recommended", items: ["Stoner", "Trust"] }),
  note("movie night with sam we watched heat and sam said i have to see thief", ["with Sam", "watched Heat :movie"], ["Thief > To watch"]),
  note("Flight got delayed, add snacks to the packing list", [], ["Snacks > Packing for Austin"]),
  note("I'm craving tacos, I want to try Antique Taco", [], ["Antique Taco > Restaurants to try"], [0, 1]),
  note("Brunch with Dana at Lula Cafe, she keeps raving about Past Lives", ["with Dana", "at Lula Cafe"], ["Past Lives > To watch < Dana"]),
  note("Ran into Theo on the train and he said I should read The Overstory", ["with Theo", "?at train"], ["The Overstory > To read < Theo"]),
  note("Movie night with Sam and Dana, we watched Heat and Dana recommended Sicario", ["with Sam", "with Dana", "watched Heat :movie"], ["Sicario > To watch < Dana"]),
  note("Got a haircut, the barber told me to try Lao Peng You", ["?with barber"], ["Lao Peng You > Restaurants to try"]),
  note("Coffee with Priya before work. She suggested Middlemarch and Stoner.", ["with Priya", "?drank coffee"], ["Middlemarch > To read < Priya", "Stoner > To read < Priya"]),
  note("Drove Grandma to her checkup, on the way she told me about Derry Girls, sounds fun", ["with Grandma Jo"], ["Derry Girls > To watch < Grandma"]),
  note("Long call with Alex, he suggested we try Kasama for his birthday", ["with Alex :call"], ["Kasama > Restaurants to try < Alex"]),
  note("Dinner with Marcus, he told me about his new job at the hospital", ["with Marcus"], []),
  note("Lunch with Sam, he suggested the window table and it was freezing", ["with Sam"], []),
  note("Sam came over and we finished The Bear, he says I have to see Industry next", ["with Sam", "watched The Bear :tv finished"], ["Industry > To watch < Sam"]),
];

const plain = (name: string) => words(name).join(" ");

/** What came out wrong about the day and about the lists. */
export function wrongInMixed({ parts, wishes, list }: NoteReading, trial: TrialMixed): { facts: number; right: number; wrong: string[] } {
  const { text, day, entries, lists, made } = trial;
  // A note that is only about a list keeps its words with the list.
  const about = parts.length === 0 && entries[0] === 0 ? { facts: 0, right: 0, wrong: [] } : wrongInOldNote({ entries: parts.map(({ title, body, links }) => ({ title, body, links })) }, { date: "2026-12-10", text, right: day, entries });
  const wrong = [...about.wrong];
  const wanted = lists.map((one) => one.split(/ [<>] /)).map(([names = "", on = "", by]) => ({ names: names.split("/").map(plain), on, by }));
  let right = about.right;
  for (const { names, on, by } of wanted) {
    const its = wishes.find(({ name }) => names.includes(plain(name)));
    if (!its) wrong.push(`not on a list: ${names[0]}`);
    else if ((its.list ?? "?") !== on) wrong.push(`${its.name} on ${its.list ?? its.called ?? "no list"}`);
    else if (by && !words(its.suggestedBy ?? "").includes(plain(by))) wrong.push(`${its.name} from ${its.suggestedBy ?? "nobody"}`);
    else right++;
  }
  for (const wish of wishes) if (!wanted.some(({ names }) => names.includes(plain(wish.name)))) wrong.push(`${wish.name} on ${wish.list ?? wish.called ?? "no list"}`);
  const isMade = made && list && made.name.split("/").map(plain).includes(plain(list.name)) && plain(list.items.map(({ name }) => name).join(" ")) === plain(made.items.join(" "));
  if (made && !isMade) wrong.push(list ? `the list ${list.name}: ${list.items.map(({ name }) => name).join(", ") || "empty"}` : `no list ${made.name}`);
  if (!made && list) wrong.push(`made a list ${list.name}`);
  return { facts: about.facts + wanted.length + (made ? 1 : 0), right: right + (isMade ? 1 : 0), wrong };
}
