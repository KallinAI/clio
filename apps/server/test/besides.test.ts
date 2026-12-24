import { describe, expect, it } from "vitest";
import { parted } from "../src/assist/besides.ts";

type Said = [sentence: string, names: string[], phrase: string | null, day: string];
const partedAs = (all: Said[]) => {
  for (const [sentence, names, phrase, day] of all) expect(parted(sentence, { names, phrase }).day, sentence).toBe(day);
};

describe("a sentence that says two things", () => {
  it("keeps what happened, whatever goes on a list", () => {
    partedAs([
      ["Had lunch with Sam at Joe's and put Dune on my watch list", ["Dune"], "watch", "Had lunch with Sam at Joe's"],
      ["Dinner at Kasama with Priya, add milk and eggs to the grocery list", ["Milk", "Eggs"], "grocery", "Dinner at Kasama with Priya"],
      ["Called Grandma and added Babel to my reading list", ["Babel"], "reading", "Called Grandma"],
      ["Watched Arrival with Sam, he says I should see Dune next", ["Dune"], null, "Watched Arrival with Sam"],
      ["had dinner with dana at the green mill and add the bear to my watch list", ["The Bear"], "watch", "had dinner with dana at the green mill"],
      ["Had coffee with Sam who says I should watch Dune.", ["Dune"], null, "Had coffee with Sam."],
      ["movie night with sam we watched heat and sam said i have to see thief", ["Thief"], null, "movie night with sam we watched heat"],
      ["Sam and I watched Arrival, and we put Dune on my watch list", ["Dune"], "watch", "Sam and I watched Arrival"],
      ["Me and Dana went to the lake, add sunscreen to the grocery list", ["Sunscreen"], "grocery", "Me and Dana went to the lake"],
      ["Lunch with Sam, add socks and a hat to the packing list, then drinks with Dana at Joe's", ["Socks", "Hat"], "packing", "Lunch with Sam, then drinks with Dana at Joe's"],
    ]);
  });

  it("keeps everybody who was there, and everything on the table", () => {
    partedAs([
      ["Dinner with Sam and Dana, he recommended Dune", ["Dune"], null, "Dinner with Sam and Dana"],
      ["Movie night with Sam and Dana, we watched Heat and Dana recommended Sicario", ["Sicario"], null, "Movie night with Sam and Dana, we watched Heat"],
      ["Coffee with Dana, Sam, and Priya, add milk to the grocery list", ["Milk"], "grocery", "Coffee with Dana, Sam, and Priya"],
      ["Pizza and beer with Marcus, he told me to read Dune", ["Dune"], null, "Pizza and beer with Marcus"],
      ["Saw Theo, Alex and Tessa and put Babel on my reading list", ["Babel"], "reading", "Saw Theo, Alex and Tessa"],
      ["Tacos, chips and salsa at Big Star, I want to try Kasama next", ["Kasama"], null, "Tacos, chips and salsa at Big Star"],
      // One word by itself is no day.
      ["Ugh, add milk to the grocery list", ["Milk"], "grocery", ""],
      ["Reminder: add milk and eggs to the grocery list", ["Milk", "Eggs"], "grocery", ""],
    ]);
  });

  it("keeps a day that is told without a verb, or in words nobody foresaw", () => {
    partedAs([
      ["Got tacos at Big Star, I want to try Kasama next", ["Kasama"], null, "Got tacos at Big Star"],
      ["Tea with Mom, she wants a wool blanket, put it on the gift list", ["Wool blanket for Mom"], "gift", "Tea with Mom"],
      ["Long day at work, remind me to add bread to the grocery list", ["Bread"], "grocery", "Long day at work"],
      ["Big storm tonight, add batteries to the grocery list", ["Batteries"], "grocery", "Big storm tonight"],
      ["Rough night, add coffee to the shopping list", ["Coffee"], "shopping", "Rough night"],
      ["Ran into Priya at the store, need to put butter on the grocery list", ["Butter"], "grocery", "Ran into Priya at the store"],
    ]);
  });

  it("does not take what goes on the list for something that happened", () => {
    partedAs([
      ["Add coffee and milk to the shopping list.", ["Coffee", "Milk"], "shopping", ""],
      ["Put chips on the birthday party list.", ["Chips"], "birthday party", ""],
      ["The Party goes on my watch list.", ["The Party"], "watch", ""],
      ["Put the next one, The Marriage Portrait, on my reading list", ["The Marriage Portrait"], "reading", ""],
      ["I want to go to Kasama for dinner", ["Kasama"], null, ""],
      ["There's a show called Shogun, add it to my watch list", ["Shogun"], "watch", ""],
    ]);
    // The coffee they had is another one.
    partedAs([
      ["Coffee with Dana, and add coffee to the grocery list", ["Coffee"], "grocery", "Coffee with Dana"],
      ["Dinner with Sam, and add Dinner Rush to my watch list.", ["Dinner Rush"], "watch", "Dinner with Sam."],
    ]);
  });

  it("lets go of a remark, a reason and a hello", () => {
    partedAs([
      ["Add Dune to my watch list, it looks amazing", ["Dune"], "watch", ""],
      ["Add eggs to the grocery list for breakfast tomorrow", ["Eggs"], "grocery", ""],
      ["We're out of coffee, add it to the groceries", ["Coffee"], "groceries", ""],
      ["Good morning Forget Me Not, add milk to the shopping list", ["Milk"], "shopping", ""],
      // What it was called before.
      ["Good morning Clio, add milk to the shopping list", ["Milk"], "shopping", ""],
      ["Before I forget, add Dune to my watch list", ["Dune"], "watch", ""],
      ["Sam was raving about Dune, add it to my watch list", ["Dune"], "watch", ""],
      ["Priya and Dana both swear by Tomorrow, and Tomorrow, and Tomorrow so that goes on the reading list", ["Tomorrow, and Tomorrow, and Tomorrow"], "reading", ""],
    ]);
  });

  it("does not take the name of a list in front for the day", () => {
    partedAs([
      ["gift ideas: a telescope for Theo", ["Telescope for Theo"], "gift ideas", ""],
      ["Packing for Austin: socks, hat", ["Socks", "Hat"], "Packing for Austin", ""],
      ["my camping shopping list: tent pegs", ["Tent pegs"], "camping shopping", ""],
      ["favorite restaurants: add Lula Cafe", ["Lula Cafe"], "favorite restaurants", ""],
      // What comes after it may still be the day.
      ["Groceries: milk, eggs, then lunch with Dana at Lula", ["Milk", "Eggs"], "Groceries", "lunch with Dana at Lula"],
    ]);
  });

  it("knows a long name again by its halves", () => {
    partedAs([["start a list of songs for the wedding, September by Earth Wind and Fire, Dancing Queen", ["Songs for the wedding", "September by Earth Wind and Fire", "Dancing Queen"], null, ""]]);
  });

  it("says what is about the list as well", () => {
    expect(parted("Lunch with Sam, add socks to the packing list, then drinks at Joe's", { names: ["Socks", "Joe's"], phrase: "packing" })).toEqual({ day: "Lunch with Sam, then drinks at Joe's", list: "add socks to the packing list" });
    // With nothing to tell the two apart by, it is all about the day.
    expect(parted("Had a chat with Sam about Dune", { names: ["Dune"], phrase: null })).toEqual({ day: "Had a chat with Sam about Dune", list: "" });
  });
});
