import { describe, expect, it } from "vitest";
import { addDays, daysInWords, spanInWords } from "../src/dates.ts";
import { readSpan } from "../src/writtenDates.ts";

/** What people type for some days, a month or a year, with the first and the last day of it. Today is a Wednesday, two days before Christmas. */
const TODAY = "2026-12-23";
const READ: [typed: string, from: string, to: string][] = [
  ["Nov 3 to 14, 2018", "2018-11-03", "2018-11-14"],
  ["November 3 to 14, 2018", "2018-11-03", "2018-11-14"],
  ["nov 3-14 2018", "2018-11-03", "2018-11-14"],
  ["Nov 3 – 14, 2018", "2018-11-03", "2018-11-14"],
  ["Nov 3 - Nov 14, 2018", "2018-11-03", "2018-11-14"],
  ["November 3rd through the 14th, 2018", "2018-11-03", "2018-11-14"],
  ["3 to 14 November 2018", "2018-11-03", "2018-11-14"],
  ["3-14 Nov 2018", "2018-11-03", "2018-11-14"],
  ["from Nov 3 to 14, 2018", "2018-11-03", "2018-11-14"],
  ["between Nov 3 and Nov 14, 2018", "2018-11-03", "2018-11-14"],
  ["Sat, Nov 3 to Wed, Nov 14, 2018", "2018-11-03", "2018-11-14"],
  ["11/3/18 - 11/14/18", "2018-11-03", "2018-11-14"],
  ["11/3-11/14/2018", "2018-11-03", "2018-11-14"],
  ["11/3/2018 to 11/14/2018", "2018-11-03", "2018-11-14"],
  ["2018-11-03 to 2018-11-14", "2018-11-03", "2018-11-14"],
  ["2018-11-03 - 2018-11-14", "2018-11-03", "2018-11-14"],
  // Across the end of a month and of a year, wherever the year stands.
  ["Nov 28 to Dec 4, 2018", "2018-11-28", "2018-12-04"],
  ["Dec 28, 2018 to Jan 4, 2019", "2018-12-28", "2019-01-04"],
  ["Dec 28 to Jan 4, 2019", "2018-12-28", "2019-01-04"],
  ["Dec 28, 2018 to Jan 4", "2018-12-28", "2019-01-04"],
  // One day.
  ["Nov 3, 2018", "2018-11-03", "2018-11-03"],
  ["Saturday, November 3, 2018", "2018-11-03", "2018-11-03"],
  ["11/3/18", "2018-11-03", "2018-11-03"],
  ["11-3-18", "2018-11-03", "2018-11-03"],
  ["2018-11-03", "2018-11-03", "2018-11-03"],
  // Months and years are all of their days.
  ["November 2018", "2018-11-01", "2018-11-30"],
  ["Aug '19", "2019-08-01", "2019-08-31"],
  ["2018-11", "2018-11-01", "2018-11-30"],
  ["11/2018", "2018-11-01", "2018-11-30"],
  ["February 2024", "2024-02-01", "2024-02-29"],
  ["Oct to Nov 2018", "2018-10-01", "2018-11-30"],
  ["Oct 2018 to Jan 2019", "2018-10-01", "2019-01-31"],
  ["Nov to Feb 2019", "2018-11-01", "2019-02-28"],
  ["2018", "2018-01-01", "2018-12-31"],
  ["2016 to 2018", "2016-01-01", "2018-12-31"],
  ["2016-2018", "2016-01-01", "2018-12-31"],
  ["Nov 3, 2018 to 2019", "2018-11-03", "2019-12-31"],
  // Without a year it is the last time those days began.
  ["Nov 3 to 14", "2026-11-03", "2026-11-14"],
  ["Dec 20 to 27", "2026-12-20", "2026-12-27"],
  ["Dec 28 to Jan 4", "2025-12-28", "2026-01-04"],
  ["11/3 - 11/14", "2026-11-03", "2026-11-14"],
  ["December", "2026-12-01", "2026-12-31"],
  ["may", "2026-05-01", "2026-05-31"],
  ["Feb 29", "2024-02-29", "2024-02-29"],
];
const NOT_READ = ["", "  ", "trip", "14", "3 to 14", "to", "Nov 14 to 3, 2018", "2019 to 2018", "Nov 31, 2018", "Nov 3 to 31, 2018", "13/45/2018", "Japan 2018", "Nov 3 to 14, 2018 in Japan", "2 to 3 weeks", "May be later"];

describe("days typed in a box", () => {
  it.each(READ)("%s", (typed, from, to) => {
    expect(readSpan(typed, TODAY)).toEqual({ from, to });
  });

  it.each(NOT_READ)("nothing in “%s”", (typed) => {
    expect(readSpan(typed, TODAY)).toBeNull();
  });
});

describe("days in words", () => {
  it("says from when to when, only as exactly as all of it is known", () => {
    expect(spanInWords(["2018-11-03"])).toBe("Saturday, November 3, 2018");
    expect(spanInWords(["2018-11-14", "2018-11-03"])).toBe("November 3 to 14, 2018");
    expect(spanInWords(["2018-11-28", "2018-12-04"])).toBe("November 28 to December 4, 2018");
    expect(spanInWords(["2018-12-28", "2019-01-03"])).toBe("December 28, 2018 to January 3, 2019");
    expect(spanInWords(["2018-11", "2018-11-20"])).toBe("November 2018");
    expect(spanInWords(["2018-11", "2018-12-20"])).toBe("November to December 2018");
    expect(spanInWords(["2018-11", "2019-02"])).toBe("November 2018 to February 2019");
    expect(spanInWords(["2018", "2018-11-20"])).toBe("2018");
    expect(spanInWords(["2018", "2021-01-01", "unknown"])).toBe("2018 to 2021");
    expect(spanInWords(["unknown"])).toBeNull();
    expect(spanInWords([])).toBeNull();
  });

  it.each([
    ["2018-11-03", "2018-11-14", "November 3 to 14, 2018"],
    ["2018-11-28", "2018-12-04", "November 28 to December 4, 2018"],
    ["2018-12-28", "2019-01-04", "December 28, 2018 to January 4, 2019"],
    ["2018-11-03", "2018-11-03", "Saturday, November 3, 2018"],
    ["2018-11-01", "2018-11-30", "November 2018"],
    ["2024-02-01", "2024-02-29", "February 2024"],
    ["2024-02-01", "2024-02-28", "February 1 to 28, 2024"],
    ["2018-10-01", "2018-11-30", "October to November 2018"],
    ["2018-10-01", "2019-01-31", "October 2018 to January 2019"],
    ["2018-01-01", "2018-12-31", "2018"],
    ["2016-01-01", "2018-12-31", "2016 to 2018"],
  ])("%s to %s", (from, to, words) => {
    expect(daysInWords({ from, to })).toBe(words);
  });

  it("are read as the same days again", () => {
    // Lengths from one day to more than a year, starting all over some years.
    for (let start = 0; start < 1500; start += 7) {
      const from = addDays("2016-02-27", start);
      const span = { from, to: addDays(from, (start * 13) % 411) };
      expect(readSpan(daysInWords(span), TODAY)).toEqual(span);
    }
  });
});
