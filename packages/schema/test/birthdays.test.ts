import { describe, expect, it } from "vitest";
import { type BirthdayDTO, comingBirthdays, comingReminders, nextBirthday } from "../src/birthdays.ts";
import type { HolidayDTO } from "../src/holidays.ts";

const people: BirthdayDTO[] = [
  { id: "g", name: "Grandma", birthday: "1937-03-14" },
  { id: "t", name: "Theo", birthday: "03-09" },
  { id: "d", name: "Dana", birthday: "1990-03-09" },
  { id: "l", name: "Leo", birthday: "2024-02-29" },
  { id: "n", name: "Nora", birthday: "01-02" },
];

describe("the next birthday", () => {
  it("is this year's while it is still to come, and today counts", () => {
    expect(nextBirthday("1937-03-14", "2027-03-08")).toEqual({ date: "2027-03-14", away: 6, turns: 90 });
    expect(nextBirthday("1937-03-14", "2027-03-14")).toEqual({ date: "2027-03-14", away: 0, turns: 90 });
    expect(nextBirthday("1937-03-14", "2027-03-15")).toEqual({ date: "2028-03-14", away: 365, turns: 91 });
    expect(nextBirthday("01-02", "2026-12-23")).toEqual({ date: "2027-01-02", away: 10, turns: null });
  });

  it("is on the 28th for a February 29 in other years", () => {
    expect(nextBirthday("2024-02-29", "2027-02-01")).toEqual({ date: "2027-02-28", away: 27, turns: 3 });
    expect(nextBirthday("2024-02-29", "2028-02-01")).toEqual({ date: "2028-02-29", away: 28, turns: 4 });
    // The 28th was it, so the next one is a year away, in a leap year on the day itself.
    expect(nextBirthday("02-29", "2027-03-01")?.date).toBe("2028-02-29");
    expect(nextBirthday("02-29", "2028-02-29")?.away).toBe(0);
  });

  it("says no age for whoever is born that day, or in a year to come by a slip", () => {
    expect(nextBirthday("2026-12-23", "2026-12-23")).toEqual({ date: "2026-12-23", away: 0, turns: null });
    expect(nextBirthday("2026-12-22", "2026-12-23")?.turns).toBe(1);
    expect(nextBirthday("2062-12-24", "2026-12-23")?.turns).toBeNull();
  });

  it("is none for a day that is on no calendar", () => {
    expect(nextBirthday("02-30", "2026-12-23")).toBeNull();
    expect(nextBirthday("1990-13-01", "2026-12-23")).toBeNull();
  });
});

describe("birthdays coming up", () => {
  it("are those within some days, the nearest first and then by name", () => {
    expect(comingBirthdays(people, "2027-03-08", 14).map(({ name, away }) => [name, away])).toEqual([["Dana", 1], ["Theo", 1], ["Grandma", 6]]);
    expect(comingBirthdays(people, "2027-03-08", 5).map(({ name }) => name)).toEqual(["Dana", "Theo"]);
    expect(comingBirthdays(people, "2026-12-23", 9)).toEqual([]);
    expect(comingBirthdays(people, "2026-12-23", 10).map(({ name }) => name)).toEqual(["Nora"]);
  });
});

describe("what the phone says", () => {
  const said = (from: string, to: string, whose = people.filter(({ id }) => id !== "t")) =>
    comingReminders(whose, [], from, to).map(({ personId, on, title, body }) => `${on} ${personId}: ${title} / ${body}`);

  it("is said a week before and on the day", () => {
    expect(said("2027-03-01", "2027-03-31")).toEqual([
      "2027-03-02 d: Dana's birthday is in a week / Turning 37 on Tuesday, March 9. Tap to open their page.",
      "2027-03-07 g: Grandma's birthday is in a week / Turning 90 on Sunday, March 14. Tap to open their page.",
      "2027-03-09 d: Today is Dana's birthday / Turning 37. Tap to open their page.",
      "2027-03-14 g: Today is Grandma's birthday / Turning 90. Tap to open their page.",
    ]);
  });

  it("leaves out what is over, also when only the week before is", () => {
    expect(said("2027-03-08", "2027-03-10")).toEqual(["2027-03-09 d: Today is Dana's birthday / Turning 37. Tap to open their page."]);
    // The day itself is still in it when it is the first of them, and the last one counts too.
    expect(said("2027-03-14", "2027-03-20")).toEqual(["2027-03-14 g: Today is Grandma's birthday / Turning 90. Tap to open their page."]);
    expect(said("2027-03-10", "2027-03-13")).toEqual([]);
  });

  it("goes on into the next year", () => {
    expect(said("2026-12-23", "2027-01-31")).toEqual([
      "2026-12-26 n: Nora's birthday is in a week / Saturday, January 2. Tap to open their page.",
      "2027-01-02 n: Today is Nora's birthday / Tap to open their page.",
    ]);
  });

  it("is one thing a day, about everyone, and then it leads to nobody's page", () => {
    expect(said("2027-03-01", "2027-03-31", people)).toEqual([
      "2027-03-02 null: Birthdays: Dana and Theo / Dana turns 37 in a week, on Tuesday, March 9.\nTheo's birthday is in a week, on Tuesday, March 9.",
      "2027-03-07 g: Grandma's birthday is in a week / Turning 90 on Sunday, March 14. Tap to open their page.",
      "2027-03-09 null: Birthdays: Dana and Theo / Dana turns 37 today.\nTheo's birthday is today.",
      "2027-03-14 g: Today is Grandma's birthday / Turning 90. Tap to open their page.",
    ]);
  });

  it("says first whose birthday it is that very day", () => {
    const more = [...people.slice(0, 1), { id: "o", name: "Omar", birthday: "03-21" }, { id: "a", name: "Ada", birthday: "2001-03-21" }];
    expect(said("2027-03-14", "2027-03-14", more)).toEqual([
      "2027-03-14 null: Birthdays: Grandma, Ada and Omar / Grandma turns 90 today.\nAda turns 26 in a week, on Sunday, March 21.\nOmar's birthday is in a week, on Sunday, March 21.",
    ]);
  });

  const easter: HolidayDTO = { name: "Easter", date: "2027-03-28", from: "2027-03-28", to: "2027-03-28", last: { year: 2026, date: "2026-04-05", said: ["Lamb at Grandma's", "Egg hunt"], more: 1 } };
  const patrick: HolidayDTO = { name: "St. Patrick's Day", date: "2027-03-17", from: "2027-03-17", to: "2027-03-17", last: { year: 2019, date: "2019-03-17", said: ["Parade downtown"], more: 0 } };

  it("says a week before a holiday what there was the last time, and leads to that day", () => {
    expect(comingReminders([], [patrick, easter], "2027-03-01", "2027-03-31")).toEqual([
      { on: "2027-03-10", title: "St. Patrick's Day is in a week", body: "Wednesday, March 17. In 2019: Parade downtown", personId: null, day: "2019-03-17" },
      { on: "2027-03-21", title: "Easter is in a week", body: "Sunday, March 28. Last year: Lamb at Grandma's · Egg hunt · 1 more", personId: null, day: "2026-04-05" },
    ]);
    // Once the week before has begun there is nothing more to say.
    expect(comingReminders([], [patrick, easter], "2027-03-11", "2027-03-20")).toEqual([]);
  });

  it("is still one thing a day when a holiday and a birthday come together", () => {
    const omar = { id: "o", name: "Omar", birthday: "03-28" };
    expect(comingReminders([omar], [easter], "2027-03-20", "2027-03-30")).toEqual([
      { on: "2027-03-21", title: "Coming up: Omar's birthday and Easter", body: "Omar's birthday is in a week, on Sunday, March 28.\nEaster is in a week, on Sunday, March 28.", personId: null, day: null },
      { on: "2027-03-28", title: "Today is Omar's birthday", body: "Tap to open their page.", personId: "o", day: null },
    ]);
  });

  it("comes in the order of the days, whichever is which", () => {
    expect(comingReminders(people, [patrick], "2027-03-01", "2027-03-14").map(({ on, title }) => `${on} ${title}`)).toEqual([
      "2027-03-02 Birthdays: Dana and Theo",
      "2027-03-07 Grandma's birthday is in a week",
      "2027-03-09 Birthdays: Dana and Theo",
      "2027-03-10 St. Patrick's Day is in a week",
      "2027-03-14 Today is Grandma's birthday",
    ]);
  });
});
