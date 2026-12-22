import type { CheckedWish } from "@clio/schema";
import { words } from "./match.ts";
import type { DayMaterial } from "./prompt.ts";
import type { KnownList } from "./wishes.ts";

/**
 * Made-up sentences for trying a model out on what someone wants on a list,
 * each with what should come of it. `model:try --lists` runs them and counts.
 */

export const TRIAL_LISTS: KnownList[] = [
  { name: "To watch", ticksOff: true, ranked: false, suggests: { kind: "work", medium: "movie" } },
  { name: "To read", ticksOff: true, ranked: false, suggests: { kind: "work", medium: "book" } },
  { name: "Restaurants to try", ticksOff: true, ranked: false, suggests: { kind: "place", category: "restaurant" } },
  { name: "Places to go", ticksOff: true, ranked: false, suggests: { kind: "place" } },
  { name: "Favorite restaurants", ticksOff: false, ranked: true, suggests: { kind: "place", category: "restaurant" } },
];

const PEOPLE = ["Grandma Jo", "Sam Okafor", "Priya Nair", "Dana Whitfield"];

interface RightWish {
  name: string;
  /** The list it goes on. */
  list: string;
  /** Who suggested it. Several names mean that any of them does. */
  by?: string[];
}

export interface TrialWish {
  told: string;
  wishes: RightWish[];
}

export const TRIAL_WISHES: TrialWish[] = [
  { told: "Add Dune to my watch list.", wishes: [{ name: "Dune", list: "To watch" }] },
  { told: "put piranesi on my reading list", wishes: [{ name: "Piranesi", list: "To read" }] },
  { told: "Sam says I should read Project Hail Mary.", wishes: [{ name: "Project Hail Mary", list: "To read", by: ["Sam"] }] },
  { told: "Dana recommended Kasama, I want to try it sometime.", wishes: [{ name: "Kasama", list: "Restaurants to try", by: ["Dana"] }] },
  { told: "I want to watch Severance and Andor.", wishes: [{ name: "Severance", list: "To watch" }, { name: "Andor", list: "To watch" }] },
  { told: "To read: Babel, Yellowface", wishes: [{ name: "Babel", list: "To read" }, { name: "Yellowface", list: "To read" }] },
  { told: "Had lunch with Priya. She told me to watch Past Lives.", wishes: [{ name: "Past Lives", list: "To watch", by: ["Priya"] }] },
  { told: "add milk and eggs to the shopping list", wishes: [] },
  { told: "I should call Grandma this weekend and I need to go to the dentist.", wishes: [] },
  { told: "Put Tatsuya on my favorite restaurants.", wishes: [{ name: "Tatsuya", list: "Favorite restaurants" }] },
  { told: "We finished The Bear tonight, want to see Slow Horses next.", wishes: [{ name: "Slow Horses", list: "To watch" }] },
  { told: "I'd love to go to Lisbon one day.", wishes: [{ name: "Lisbon", list: "Places to go" }] },
  { told: "Remind me to check out the Blue Door, Marcus says the short rib is great.", wishes: [{ name: "Blue Door", list: "Restaurants to try", by: ["Marcus"] }] },
  { told: "I need to read more and watch less tv.", wishes: [] },
  { told: "Grandma wants to see Wicked.", wishes: [] },
  { told: "Add The Bear, Andor and the movie Sinners to my to watch list please", wishes: [{ name: "The Bear", list: "To watch" }, { name: "Andor", list: "To watch" }, { name: "Sinners", list: "To watch" }] },
  { told: "Heard about a podcast called Normal Gossip, I should listen to it.", wishes: [] },
  { told: "Sam recommended Dune. Put it on my watch list.", wishes: [{ name: "Dune", list: "To watch", by: ["Sam"] }] },
];

/** Kept apart: written before the instructions and the rules were, to see how it does on sentences nobody tuned it for. */
export const UNSEEN_WISHES: TrialWish[] = [
  { told: "Can you add Oppenheimer to the movies I want to watch", wishes: [{ name: "Oppenheimer", list: "To watch" }] },
  { told: "My brother keeps telling me to read The Overstory", wishes: [{ name: "The Overstory", list: "To read" }] },
  { told: "Walked past Little Goat, looks good, need to try it.", wishes: [{ name: "Little Goat", list: "Restaurants to try" }] },
  { told: "watchlist: Shogun, The Penguin", wishes: [{ name: "Shogun", list: "To watch" }, { name: "The Penguin", list: "To watch" }] },
  { told: "Priya and Dana both swear by Tomorrow, and Tomorrow, and Tomorrow so that goes on the reading list", wishes: [{ name: "Tomorrow, and Tomorrow, and Tomorrow", list: "To read", by: ["Priya", "Dana"] }] },
  { told: "We watched Arrival with Sam and talked about it for an hour.", wishes: [] },
  { told: "I want to see Grandma more often.", wishes: [] },
  { told: "Thinking about taking Grandma to Girl & the Goat for her birthday, never been, must try.", wishes: [{ name: "Girl & the Goat", list: "Restaurants to try" }] },
  { told: "Take Dune off my watch list.", wishes: [] },
  { told: "Sam recommended a great dentist, Dr. Lopez.", wishes: [] },
  { told: "Want to read Martyr! by Kaveh Akbar", wishes: [{ name: "Martyr!", list: "To read" }] },
  { told: "Finally want to go to Kyoto next year, and Osaka too.", wishes: [{ name: "Kyoto", list: "Places to go" }, { name: "Osaka", list: "Places to go" }] },
  { told: "favorite restaurants: add Lula Cafe", wishes: [{ name: "Lula Cafe", list: "Favorite restaurants" }] },
  { told: "Need to buy tickets for the Bears game.", wishes: [] },
  { told: "Saw a trailer for Mickey 17, that one goes on the watch list.", wishes: [{ name: "Mickey 17", list: "To watch" }] },
  { told: "Anna told me about this Thai place, Talard, we have to go there together.", wishes: [{ name: "Talard", list: "Restaurants to try", by: ["Anna"] }] },
];

/** A day on which only this was told. */
export const dayOf = (told: string): DayMaterial => ({
  date: "2026-12-22",
  journal: told,
  notes: [],
  photos: [],
  events: [],
  saved: [],
  turnedDown: [],
  asked: [],
  people: PEOPLE.map((name) => ({ name, aliases: name === "Grandma Jo" ? ["Grandma"] : [] })),
  places: [{ name: "Joe's Diner", aliases: ["Joe's"] }],
  tags: [],
  lists: TRIAL_LISTS,
});

const plain = (name: string) => words(name).join(" ");

/** What is wrong with what was picked out of a sentence. Empty when it is all there and nothing else is. */
export function wrongWishes(found: readonly CheckedWish[], right: TrialWish): string[] {
  const wrong: string[] = [];
  for (const { name, list, by } of right.wishes) {
    const its = found.find((wish) => plain(wish.name) === plain(name));
    if (!its) {
      wrong.push(`no ${name}`);
      continue;
    }
    if (its.list !== list) wrong.push(`${name} on ${its.list ?? "no list"}`);
    if (by ? !by.some((one) => plain(its.suggestedBy ?? "") === plain(one)) : its.suggestedBy !== null) wrong.push(`${name} suggested by ${its.suggestedBy ?? "nobody"}`);
  }
  for (const wish of found) if (!right.wishes.some(({ name }) => plain(name) === plain(wish.name))) wrong.push(`${wish.name} (${wish.list ?? "no list"})`);
  return wrong;
}
