import type { CheckedWish, ExtractedWish } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import type { KnownThing } from "../src/assist/match.ts";
import type { DayMaterial } from "../src/assist/prompt.ts";
import { type Assistant, AssistantProblem, type AssistantRequest } from "../src/assist/provider.ts";
import { readDay } from "../src/assist/read.ts";
import { buildWish, type ThingWish, withStarters } from "../src/assist/wishDrafts.ts";
import { checkWishes, linesThatAsk, oneListEach, withoutWishes } from "../src/assist/wishes.ts";
import { LIBRARY_LISTS } from "../src/assist/libraryTrial.ts";
import { dayOf, PLAIN_LISTS, TRIAL_LISTS } from "../src/assist/wishTrial.ts";

const wish = (name: string, more: Partial<ExtractedWish> = {}): ExtractedWish => ({ line: 1, name, list: null, kind: "work", workMedium: null, suggestedBy: null, ...more });
const kept = (told: string, ...found: ExtractedWish[]) => {
  const material = dayOf(told);
  return checkWishes(found, linesThatAsk(material), material);
};
const linesOf = (told: string) => linesThatAsk(dayOf(told)).map(({ text }) => text);

describe("which sentences may ask for something on a list", () => {
  it("are the ones that speak of a list, a wish or a recommendation", () => {
    for (const told of [
      "Add Dune to my watch list.", "watchlist: Shogun", "To read: Babel", "I'd love to go to Lisbon one day.", "Sam says I should read Babel.", "Dana recommended Kasama.",
      "Remind me to check out the Blue Door.", "Put Tatsuya on my favorite restaurants.", "Everyone raves about Hamnet.", "We have to eat at Kasama.",
    ]) expect(linesOf(told), told).toEqual([told]);
  });

  it("are not the ones about what happened, or about taking something off", () => {
    for (const told of ["Watched Dune with Sam, loved it.", "Had dinner at Kasama.", "Take Dune off my watch list.", "Listened to a podcast on the way.", "Called Grandma."]) expect(linesOf(told), told).toEqual([]);
  });

  it("come with the sentence before them when they point back to it", () => {
    expect(linesOf("Had lunch with Priya. She told me to watch Past Lives.")).toEqual(["Had lunch with Priya. She told me to watch Past Lives."]);
    expect(linesOf("Had lunch with Priya. Add Dune to my watch list.")).toEqual(["Add Dune to my watch list."]);
  });
});

describe("a sentence that recommends something, and tells of the day too", () => {
  const told = (text: string) => linesThatAsk(dayOf(text)).map(({ told: half, text: whole }) => half ?? whole);

  it("comes without the day, and with a name for he or she", () => {
    expect(told("Picked up Sam from the airport and we got pizza at Pequod's, he recommended The Bear")).toEqual(["Sam recommended The Bear"]);
    expect(told("Movie night with Sam and Dana, we watched Heat and Dana recommended Sicario")).toEqual(["and Dana recommended Sicario"]);
    expect(told("Theo came over after work and told me to watch Heat")).toEqual(["Theo told me to watch Heat"]);
    expect(told("Drove Grandma to her checkup, on the way she told me about Derry Girls, sounds fun")).toEqual(["on the way Grandma told me about Derry Girls, sounds fun"]);
    expect(told("Coffee with Priya before work. She suggested Middlemarch and Stoner.")).toEqual(["Priya suggested Middlemarch and Stoner."]);
  });

  it("names nobody when it could be one of several, or nobody the note says", () => {
    expect(told("Dinner with Sam and Dana, she recommended Dune")).toEqual(["she recommended Dune"]);
    expect(told("Got a haircut, the barber told me to try Lao Peng You")).toEqual(["the barber told me to try Lao Peng You"]);
    expect(told("Dinner with the neighbors, they recommended Perfect Days")).toEqual(["they recommended Perfect Days"]);
  });

  it("stays whole when the other half says what it is, or when it names a list", () => {
    for (const text of ["We watched Severance last night, Dana recommended it", "Had lunch with Sam and put Dune on my watch list, he says I should see it", "Sam recommended Dune over lunch at Joe's"]) expect(told(text)).toEqual([text]);
  });
});

describe("a sentence with two lists in it", () => {
  it("is one for each of them", () => {
    for (const [told, its] of [
      ["Add milk to the grocery list and Dune to my watch list", "Add milk to the grocery list. Add Dune to my watch list"],
      ["Add milk to the groceries and Dune to my watch list.", "Add milk to the groceries. Add Dune to my watch list."],
      ["Lunch with Sam. Put socks on the packing list, Babel on my reading list and eggs on the groceries, please", "Lunch with Sam. Put socks on the packing list. Put Babel on my reading list. Put eggs on the groceries, please"],
      ["Add Eat, Pray, Love to my reading list and milk and eggs to the grocery list", "Add Eat, Pray, Love to my reading list. Add milk and eggs to the grocery list"],
      ["add milk and eggs to the grocery list and put dune on my watch list", "add milk and eggs to the grocery list. Put dune on my watch list"],
      ["Dinner with Dana, add This Is Us to my watch list and olive oil to the groceries", "Dinner with Dana, add This Is Us to my watch list. Add olive oil to the groceries"],
    ] as const) expect(oneListEach(told, PLAIN_LISTS), told).toBe(its);
  });

  it("stays whole when only one is meant", () => {
    for (const told of [
      "Add Dune to my watch list, Sam says to go to the early show",
      "Add Dune to my watch list, Sam says it's on the list of best films",
      "Add a blanket for Mom and a book for Dad to the gift ideas",
      "Put the scarf on the shelf and Dune on my watch list",
      "Put socks on the packing list and call Dana about the packing list",
      "Lunch with Sam at Joe's, then we went to the lake and to the store",
      "Add milk to the grocery list and eggs too",
    ]) expect(oneListEach(told, PLAIN_LISTS), told).toBe(told);
  });
});

describe("what a model picked out of them", () => {
  it("goes on the list they name, whatever the model says", () => {
    const list = (told: string, given: string | null = null) => kept(told, wish("Dune", { list: given }))[0]?.list;
    expect(list("Add Dune to my watch list.")).toBe("To watch");
    expect(list("Add Dune to my watchlist", "To read")).toBe("To watch");
    expect(list("Put Dune on the reading list")).toBe("To read");
    expect(list("Can you add Dune to the movies I want to watch")).toBe("To watch");
    expect(list("to read: Dune")).toBe("To read");
    const place = (told: string) => kept(told, wish("Tatsuya", { kind: "place", list: "Restaurants to try" }))[0]?.list;
    expect(place("Put Tatsuya on my favorite restaurants.")).toBe("Favorite restaurants");
    expect(place("Put Tatsuya on my restaurants list.")).toBe("Restaurants to try");
  });

  it("goes on the one it fits when they name none", () => {
    expect(kept("I want to watch Dune.", wish("Dune", { workMedium: "movie", list: "To watch (films and shows still to see)" }))[0]?.list).toBe("To watch");
    expect(kept("I want to read Dune.", wish("Dune", { list: "Favorite restaurants" }))).toMatchObject([{ list: "To read", workMedium: "book" }]);
    expect(kept("I want to go to Lisbon.", wish("Lisbon", { kind: "place", list: "Places to go" }))[0]?.list).toBe("Places to go");
    // Nobody has a list for podcasts, and they did not speak of one.
    expect(kept("I should listen to Normal Gossip.", wish("Normal Gossip", { workMedium: "podcast", list: "To watch" }))).toEqual([]);
  });

  it("goes on what is still to do, and not on what they are in the middle of or done with", () => {
    const on = (told: string, name: string, picked: string | null = null) => {
      const material = { ...dayOf(told), lists: LIBRARY_LISTS };
      return checkWishes([wish(name, { workMedium: "book", list: picked })], linesThatAsk(material), material).map(({ list }) => list);
    };
    expect(on("I want to read Babel.", "Babel")).toEqual(["To read"]);
    expect(on("I want to read Babel.", "Babel", "Reading now")).toEqual(["To read"]);
    expect(on("Add Babel to my reading list.", "Babel", "Read, date unknown")).toEqual(["To read"]);
    expect(on("Add Babel to my currently reading list.", "Babel", "To read")).toEqual(["Reading now"]);
    expect(on("Add Babel to my favorite books list.", "Babel")).toEqual(["Favorite books"]);
    expect(withStarters(LIBRARY_LISTS.filter(({ name }) => name === "Reading now")).map(({ name }) => name)).toContain("To read");
  });

  it("says what they call a list there is not", () => {
    expect(kept("Add Catan to my board games list.", wish("Catan", { workMedium: "game" }))).toMatchObject([{ name: "Catan", list: null, called: "Board games", kind: "work", workMedium: "game" }]);
    expect(kept("Add milk to the shopping list.", wish("Milk", { kind: "dish" }))).toMatchObject([{ name: "Milk", list: null, called: "Shopping list", kind: "other" }]);
    expect(kept("Add matches to the camping shopping list.", wish("Matches", { kind: "other" }))).toMatchObject([{ name: "Matches", list: null, called: "Camping shopping list", kind: "other" }]);
    // Nobody keeps these in here.
    expect(kept("Put my name on the waiting list at the daycare.", wish("My name", { kind: "other" }))).toEqual([]);
    expect(kept("Put the turkey in the oven.", wish("Turkey", { kind: "other" }))).toEqual([]);
  });

  it("can be plain words, on a list that they name", () => {
    const on = (told: string, ...found: ExtractedWish[]) => {
      const material = dayOf(told, PLAIN_LISTS);
      return checkWishes(found, linesThatAsk(material), material).map(({ name, list, kind }) => [name, list, kind].join(" / "));
    };
    const other = (name: string, list: string | null = null) => wish(name, { kind: "other", list });
    expect(on("add a wool blanket for Mom to gift ideas", other("wool blanket"))).toEqual(["Wool blanket for Mom / Gift ideas / other"]);
    expect(on("add coffee to groceries", wish("coffee", { kind: "dish" }))).toEqual(["Coffee / Groceries / other"]);
    expect(on("Oh and sunscreen for the packing list", other("sunscreen", "Groceries"))).toEqual(["Sunscreen / Packing for Austin / other"]);
    // Even a book, on a list of presents. On one for books it is a book, whatever the model makes of it.
    expect(on("Add Babel to the gift ideas", wish("Babel", { workMedium: "book", list: "To read" }))).toEqual(["Babel / Gift ideas / other"]);
    expect(on("Add Babel to my reading list", other("Babel"))).toEqual(["Babel / To read / work"]);
    // They need it, and did not speak of a list.
    expect(on("Need to get milk.", other("milk", "Groceries"))).toEqual([]);
    // There is a list for a trip, and it is another trip.
    expect(on("Put the tent on the camping packing list", other("tent", "Packing for Austin"))).toEqual(["Tent /  / other"]);
    expect(on("Dinner on my date ideas list: Kasama", wish("Kasama", { kind: "place" }))).toEqual(["Kasama /  / place"]);
  });

  it("is there by the words alone, when it is said outright and the model leaves it out as shopping", () => {
    const names = (told: string) => {
      const material = dayOf(told, PLAIN_LISTS);
      return checkWishes([], linesThatAsk(material), material).map(({ name }) => name);
    };
    expect(names("add milk, eggs and that good bread to the grocery list please")).toEqual(["Milk", "Eggs", "That good bread"]);
    expect(names("We should put sunscreen on the packing list.")).toEqual(["Sunscreen"]);
    expect(names("groceries: oat milk, bananas & dish soap")).toEqual(["Oat milk", "Bananas", "Dish soap"]);
    expect(names("add milk to the shopping list")).toEqual(["Milk"]);
    // What goes on it was said first, and "it" points there.
    expect(kept("Walked past Little Goat, looks good, need to try it.", wish("Little Goat", { kind: "place" })).map(({ name }) => name)).toEqual(["Little Goat"]);
    expect(kept("Saw a trailer for Mickey 17, that one goes on the watch list.", wish("Mickey 17")).map(({ name }) => name)).toEqual(["Mickey 17"]);
    for (const told of ["Dana put milk on the grocery list.", "Did you add milk to the grocery list?", "We're out of coffee, add it to the groceries", "Add Dune to my watch list."]) expect(names(told), told).toEqual([]);
  });

  it("has to be in the sentence, by its name alone", () => {
    expect(kept("Add Dune to my watch list.", wish("Arrival"))).toEqual([]);
    expect(kept("I want to watch that new movie.", wish("new movie"))).toEqual([]);
    expect(kept("I want to watch the movie Dune.", wish("the movie Dune"))[0]?.name).toBe("Dune");
    expect(kept("I want to read Martyr! by Kaveh Akbar", wish("Martyr! by Kaveh Akbar"))[0]?.name).toBe("Martyr!");
    expect(kept("I want to read Death by Water", wish("Death by Water"))[0]?.name).toBe("Death by Water");
  });

  it("is not something they are done with, or someone they know", () => {
    expect(kept("We finished The Bear, want to see Slow Horses next.", wish("The Bear"), wish("Slow Horses")).map(({ name }) => name)).toEqual(["Slow Horses"]);
    expect(kept("I want to see Grandma more often.", wish("Grandma", { kind: "person" }))).toEqual([]);
  });

  it("names who suggested it only when the sentence does", () => {
    const by = (told: string, suggestedBy: string | null) => kept(told, wish("Babel", { workMedium: "book", suggestedBy }))[0]?.suggestedBy;
    expect(by("Sam says I should read Babel.", "Sam")).toBe("Sam");
    expect(by("Sam says I should read Babel.", null)).toBe("Sam");
    expect(by("I want to read Babel.", "Sam")).toBeNull();
    expect(by("My brother says I should read Babel.", "my brother")).toBeNull();
    expect(by("Priya and Dana both recommended Babel.", "Priya and Dana")).toBe("Priya");
    expect(by("She told me to read Babel.", "She")).toBeNull();
  });

  it("is one wish when it is said twice", () => {
    const material: DayMaterial = { ...dayOf("I want to watch Dune."), notes: [{ time: "09:00", words: "add dune to my watch list" }, { time: "10:00", words: "Sam says i should watch dune" }] };
    const found = [wish("Dune"), wish("Dune", { line: 2 }), wish("Dune", { line: 3 })];
    expect(checkWishes(found, linesThatAsk(material), material)).toEqual([{ name: "Dune", list: "To watch", kind: "work", workMedium: "movie", suggestedBy: "Sam", notes: [1, 2] }]);
  });
});

describe("the rest of the day", () => {
  const rest = (told: string, names: string[], notes: string[] = []) => {
    const material: DayMaterial = { ...dayOf(told), notes: notes.map((words) => ({ time: "12:00", words })) };
    const lines = linesThatAsk(material);
    const wishes = names.map((name): CheckedWish => ({ name, list: "To watch", kind: "work", workMedium: null, suggestedBy: null, notes: [] }));
    const { rest: left, numbers } = withoutWishes(material, lines, wishes);
    return { journal: left.journal, notes: left.notes.map(({ words }) => words), numbers };
  };

  it("is read without the sentences that are only about a list", () => {
    expect(rest("Lunch with Dana. She says I should read Babel. Add Dune to my watch list. Called Grandma.", ["Babel", "Dune"]).journal).toBe("Lunch with Dana. Called Grandma.");
    expect(rest("Sam recommended Dune. Put it on my watch list.", ["Dune"]).journal).toBe("");
  });

  it("keeps what happened of a sentence that says both", () => {
    expect(rest("Had coffee with Sam, who says I should watch Dune.", ["Dune"]).journal).toBe("Had coffee with Sam.");
  });

  it("does not take what goes on a list, or what the list is called, for something that happened", () => {
    for (const [told, ...names] of [
      ["Add Breakfast at Tiffany's to my watch list.", "Breakfast at Tiffany's"], ["Add coffee to the shopping list.", "Coffee"], ["Add coffee and milk to the shopping list.", "Coffee", "Milk"],
      ["Put chips on the birthday party list.", "Chips"], ["The Party goes on my watch list.", "The Party"], ["Dinner ideas list: tacos.", "Tacos"],
    ] as [string, ...string[]][]) expect(rest(told, names).journal, told).toBe("");
    // Something did happen here, whatever it has in common with what is wanted.
    for (const [told, name, left] of [
      ["Dinner with Sam, and add Dinner Rush to my watch list.", "Dinner Rush", "Dinner with Sam."], ["Had coffee with Dana, add coffee to the shopping list.", "Coffee", "Had coffee with Dana."],
      ["Coffee with Dana, and add coffee to the shopping list.", "Coffee", "Coffee with Dana."], ["At the party Priya said to put The Party on my watch list.", "The Party", "At the party Priya said to."],
    ] as [string, string, string][]) expect(rest(told, [name]).journal, told).toBe(left);
  });

  it("keeps a sentence that nothing came of", () => {
    expect(rest("I need to read more.", []).journal).toBe("I need to read more.");
  });

  it("remembers which quick note is which", () => {
    expect(rest("", ["Dune"], ["add Dune to my watch list", "tacos were great"])).toEqual({ journal: "", notes: ["tacos were great"], numbers: [2] });
  });
});

describe("reading a day", () => {
  function answering(...answers: unknown[]) {
    const asked: AssistantRequest[] = [];
    const assistant: Assistant = {
      provider: "fake",
      model: "fake-1",
      async extract(request) {
        asked.push(request);
        const value = answers.shift();
        if (value instanceof Error) throw value;
        return { value, model: "fake-1", usage: null };
      },
    };
    return { assistant, asked };
  }
  const dinner = { outline: ["Dinner"], entries: [{ title: "Tacos", body: null, tags: [], notes: [1], photos: [], links: [] }], questions: [] };

  it("asks nothing about lists when no sentence sounds like it", async () => {
    const { assistant, asked } = answering(dinner);
    const { reply } = await readDay(assistant, dayOf("We made tacos."));
    expect(asked.map(({ shape }) => shape)).toEqual(["day"]);
    expect(reply.wishes).toEqual([]);
  });

  it("asks about nothing but lists when that is all there is", async () => {
    const { assistant, asked } = answering({ items: [wish("Dune")] });
    const { reply } = await readDay(assistant, dayOf("Add Dune to my watch list."));
    expect(asked.map(({ shape }) => shape)).toEqual(["lists"]);
    expect(asked[0]?.text).toContain("- To watch (films and shows still to see)");
    expect(asked[0]?.text).toContain("1. Add Dune to my watch list.");
    expect(reply).toMatchObject({ entries: [], questions: [], wishes: [{ name: "Dune", list: "To watch" }] });
  });

  it("tells the day without them, and keeps the numbers of the quick notes", async () => {
    const { assistant, asked } = answering({ items: [wish("Dune")] }, dinner);
    const material = { ...dayOf(""), notes: [{ time: "09:00", words: "add Dune to my watch list" }, { time: "19:00", words: "we made tacos" }] };
    const { reply } = await readDay(assistant, material);
    expect(asked[1]?.text).not.toContain("Dune");
    expect(asked[1]?.text).toContain("1. [19:00] we made tacos");
    expect(reply.entries[0]?.notes).toEqual([2]);
    expect(reply.wishes).toMatchObject([{ name: "Dune", notes: [1] }]);
  });

  it("goes on with all of the day when the lists could not be read", async () => {
    const { assistant, asked } = answering(new AssistantProblem("busy"), { outline: [], entries: [], questions: [] });
    const { reply } = await readDay(assistant, dayOf("I should watch Dune."));
    expect(asked[1]?.text).toContain("I should watch Dune.");
    expect(reply.wishes).toEqual([]);
  });
});

describe("a wish as it is offered", () => {
  const known = (id: string, kind: KnownThing["kind"], name: string, more: Partial<KnownThing> = {}): KnownThing => ({ id, kind, name, aliases: [], placeId: null, hint: null, located: false, medium: null, ...more });
  const checked = (name: string, more: Partial<ThingWish> = {}): ThingWish => ({ name, list: "To watch", kind: "work", workMedium: "movie", suggestedBy: null, notes: [], ...more });
  const own = [{ id: "list-1", ...TRIAL_LISTS[0]! }];
  const RUN = "0f6b7a52-7d1c-4f0e-9a43-0d6f8a1b2c3d";

  it("starts a list most people have when there is none for it yet", () => {
    expect(withStarters([]).map(({ name }) => name)).toContain("To watch");
    // One for shows is one for films, whatever it is called.
    expect(withStarters([{ name: "Queue", ranked: false, ticksOff: true, suggests: { kind: "work", medium: "tv" } }]).map(({ name }) => name)).not.toContain("To watch");
    const { list, thing } = buildWish(RUN, checked("Dune"), [], [], {});
    expect(list).toMatchObject({ name: "To watch", fresh: { name: "To watch", ticksOff: true } });
    expect(buildWish(RUN, checked("Arrival"), [], [], {}).list?.id).toBe(list?.id);
    expect(thing).toMatchObject({ kind: "work", name: "Dune", fresh: { data: { medium: "movie" }, allowSameName: false }, choices: [] });
    expect(buildWish(RUN, checked("Dune"), [], own, {}).list).toEqual({ id: "list-1", name: "To watch" });
  });

  it("means what is in the log by that name, but not the book of the film", () => {
    const film = known("a", "work", "Dune", { medium: "movie" });
    const book = known("b", "work", "Dune", { medium: "book", hint: "book, 1965" });
    expect(buildWish(RUN, checked("dune"), [film, book], own, {}).thing).toEqual({ id: "a", kind: "work", name: "Dune", choices: [] });
    expect(buildWish(RUN, checked("Dune"), [book], own, {}).thing).toMatchObject({ fresh: { allowSameName: true }, choices: [] });
  });

  it("asks when the name could be something longer, or several", () => {
    const two = known("a", "work", "Dune: Part Two", { medium: "movie", hint: "movie, 2024" });
    expect(buildWish(RUN, checked("Dune"), [two], own, {}).thing).toMatchObject({ fresh: {}, choices: [{ id: "a", label: "Dune: Part Two (movie, 2024)" }] });
    const sams = [known("s1", "person", "Sam Okafor"), known("s2", "person", "Sam Reyes")];
    const from = (decided: Record<string, string>, people = sams) => buildWish(RUN, checked("Dune", { suggestedBy: "Sam" }), people, own, decided).suggestedBy;
    expect(from({})).toMatchObject({ name: "Sam", fresh: {}, choices: [{ id: "s1" }, { id: "s2" }] });
    // Said already, when the day asked which Sam.
    expect(from({ "person|sam|": "s2" })).toEqual({ id: "s2", kind: "person", name: "Sam Reyes", choices: [] });
    expect(from({}, sams.slice(0, 1))).toMatchObject({ id: "s1", choices: [] });
  });

  it("is a restaurant when it goes on a list of those", () => {
    const place = buildWish(RUN, checked("Kasama", { kind: "place", workMedium: null, list: "Restaurants to try" }), [], [], {});
    expect(place.thing.fresh?.data).toEqual({ category: "restaurant" });
    expect(place.list?.name).toBe("Restaurants to try");
    expect(buildWish(RUN, checked("Catan", { list: null, workMedium: "game" }), [], own, {}).list).toBeNull();
  });
});
