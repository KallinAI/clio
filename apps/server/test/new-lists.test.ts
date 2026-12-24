import type { CheckedWish, ExtractedList } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { asksForList, checkList, isSameList, listCalled, listRequest, withoutList } from "../src/assist/newLists.ts";
import { forOf, LISTS_THERE, TRIAL_NEW_LISTS, UNSEEN_NEW_LISTS } from "../src/assist/newListTrial.ts";
import { TRIAL_LONG_NOTES, TRIAL_OTHER_DAYS, UNSEEN_LONG_NOTES, UNSEEN_OTHER_DAYS } from "../src/assist/noteTrial.ts";
import { TRIAL_LONG_TAGS, TRIAL_TAGS, UNSEEN_LONG_TAGS, UNSEEN_TAGS } from "../src/assist/tagTrial.ts";
import { TRIAL_WISHES, UNSEEN_WISHES } from "../src/assist/wishTrial.ts";

/** A new list, because a note asks for one: what the rules make of the words, and of what a model says. */

const read = (told: string, found: Partial<ExtractedList> & { name: string }) => {
  const asks = asksForList(told, LISTS_THERE);
  if (!asks) throw new Error(`nobody asks for a list in "${told}"`);
  const list = checkList({ items: [], holds: "something_else", ...found }, asks);
  return { list, rest: list ? withoutList(asks, told, list) : told, text: listRequest(asks).text };
};
const items = (told: string, found: Partial<ExtractedList> & { name: string }) => read(told, found).list?.items.map(({ name, asWords }) => (asWords ? `"${name}"` : name));

describe("which notes ask for a new list", () => {
  it("is right about every made-up one", () => {
    for (const { told, list } of [...TRIAL_NEW_LISTS, ...UNSEEN_NEW_LISTS]) {
      const asks = asksForList(told, LISTS_THERE);
      expect(asks ? (asks.outright ? "make" : "ask") : "no", told).toBe(list ? (list.ask ? "ask" : "make") : "no");
    }
  });

  it("are none of those about something else", () => {
    const others = [
      ...[...TRIAL_WISHES, ...UNSEEN_WISHES].map(({ told }) => told),
      ...[...TRIAL_LONG_NOTES, ...UNSEEN_LONG_NOTES, ...TRIAL_OTHER_DAYS, ...UNSEEN_OTHER_DAYS, ...TRIAL_TAGS, ...UNSEEN_TAGS, ...TRIAL_LONG_TAGS, ...UNSEEN_LONG_TAGS].map(({ text }) => text),
    ];
    expect(others.length).toBeGreaterThan(300);
    for (const text of others) expect(asksForList(text, LISTS_THERE), text).toBeNull();
  });

  it("do not ask for one when there is a list like it, and what they say goes on that", () => {
    expect(asksForList("Gift ideas list: a kettle for Dana", LISTS_THERE)).toBeNull();
    expect(asksForList("Repairs list: the gate", LISTS_THERE)).toMatchObject({ outright: true });
  });
});

describe("what a list is that a note asks for", () => {
  it("goes by the words, not by what a model makes up", () => {
    expect(read("Start a list of ramen places to try: Kasama, Wasabi", { name: "a list of ramen places to try", items: ["Kasama", "Wasabi", "Momofuku"], holds: "restaurants" })).toMatchObject({
      list: { name: "Ramen places to try", ranked: false, ticksOff: true, suggests: { kind: "place", category: "restaurant" }, items: [{ name: "Kasama", asWords: false }, { name: "Wasabi", asWords: false }], outright: true },
      rest: "",
    });
    expect(read("start a list for books Sam recommended and put Babel on it", { name: "Sam recommended", items: ["Babel"], holds: "books" }).list?.name).toBe("Books Sam recommended");
    expect(read("Make a new list", { name: "Weekend plans" }).list).toBeNull();
  });

  it("is called what they say it is for, too", () => {
    expect(read("start a wine list for the wedding: Barbera, Chablis", { name: "Wine list", items: ["Barbera", "Chablis"] }).list?.name).toBe("Wine list for the wedding");
    expect(read("Put together a list of board games for game night: Catan, Azul", { name: "Board games", items: ["Catan", "Azul"], holds: "games" }).list?.name).toBe("Board games for game night");
    expect(read("Can you make a list of errands for me", { name: "Errands" }).list?.name).toBe("Errands");
    expect(read("start a packing list for austin passport charger", { name: "Packing list", items: ["passport", "charger"] }).list?.name).toBe("Packing list");
  });

  it("keeps plain words for what the log has no use for", () => {
    const { list } = read("New list: packing for Austin. Passport, phone charger", { name: "Packing for Austin", items: ["Passport", "phone charger"], holds: "places" });
    expect(list).toMatchObject({ suggests: null, ticksOff: true, items: [{ name: "Passport", asWords: true }, { name: "Phone charger", asWords: true }] });
    // Camping is on the list of tags for places, and a tent is none.
    expect(forOf(read("New list: Camping\n- tent\n- stove", { name: "Camping", items: ["tent", "stove"], holds: "something_else" }).list?.suggests ?? null)).toBe("words");
  });

  it("has a place on it only where something goes by a name", () => {
    expect(items("Can you start a list for date nights: pottery class, Kasama and the arcade", { name: "Date nights", items: ["pottery class", "Kasama", "the arcade"], holds: "places" })).toEqual(['"Pottery class"', "Kasama", '"Arcade"']);
    expect(read("Can you start a list for date nights: pottery class, jazz at the Green Mill", { name: "Date nights", items: ["pottery class", "jazz at the Green Mill"], holds: "places" }).list?.suggests).toBeNull();
    // A note all in small letters says nothing about names.
    expect(items("start a list of hikes near the city starved rock matthiessen", { name: "hikes near the city", items: ["Starved Rock", "Matthiessen"], holds: "places" })).toEqual(["Starved Rock", "Matthiessen"]);
  });

  it("leaves what happened to the day", () => {
    const told = "Had lunch with Priya at Lula. New list of brunch places: Lula Cafe, Cellar Door";
    expect(read(told, { name: "Brunch places", items: ["Lula Cafe", "Cellar Door"], holds: "restaurants" })).toMatchObject({ rest: "Had lunch with Priya at Lula.", text: "New list of brunch places: Lula Cafe, Cellar Door" });
    // Only wanted, and not asked for: that is part of the day.
    const maybe = "We should make a list of places for the Portugal trip.";
    expect(read(maybe, { name: "Places for the Portugal trip", holds: "places" })).toMatchObject({ list: { outright: false }, rest: maybe });
  });
});

describe("one list by two names", () => {
  it("is known by what it is about", () => {
    for (const [one, other] of [["Packing for Austin", "Austin packing list"], ["Groceries", "grocery list"], ["Date night", "date nights"], ["The List", "the list"]] as const) expect(isSameList(one, other), `${one} / ${other}`).toBe(true);
    for (const [one, other] of [["Packing for Austin", "Packing for Lisbon"], ["Books to read", "Books"], ["Gift ideas", "Gifts"], ["List", "New list"]] as const) expect(isSameList(one, other), `${one} / ${other}`).toBe(false);
  });
});

describe("a list somebody speaks of as if there was one", () => {
  const wish = (name: string, more: Partial<CheckedWish> = {}): CheckedWish => ({ name, list: null, kind: "other", workMedium: null, suggestedBy: null, notes: [], ...more });

  it("holds what they want on it", () => {
    expect(listCalled("Shopping list", [wish("Milk")])).toMatchObject({ name: "Shopping list", suggests: null, ticksOff: true, ranked: false, items: [] });
    expect(listCalled("Board games", [wish("Catan", { kind: "work", workMedium: "game" })])).toMatchObject({ suggests: { kind: "work", medium: "game" }, ticksOff: true });
    expect(listCalled("Date night", [wish("Kasama", { kind: "place" })])).toMatchObject({ suggests: { kind: "place" }, ticksOff: true });
    expect(listCalled("Best ramen", [wish("Wasabi", { kind: "place" })])).toMatchObject({ suggests: { kind: "place", category: "restaurant" }, ranked: true, ticksOff: false });
  });
});
