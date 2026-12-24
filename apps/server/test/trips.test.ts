import { describe, expect, it } from "vitest";
import { type Told, tripsIn, type Where } from "../src/trips/find.ts";
import { baseIn, saysHome, waysIn } from "../src/trips/words.ts";

/** Trips found by rules alone, in made-up years. What is right for each was written down before there was a rule. */

const TOWNS: Record<string, [region: string, country: string, latitude: number, longitude: number]> = {
  Chicago: ["Illinois", "United States", 41.85, -87.651],
  Evanston: ["Illinois", "United States", 42.041, -87.691],
  Milwaukee: ["Wisconsin", "United States", 43.038, -87.907],
  Madison: ["Wisconsin", "United States", 43.073, -89.402],
  Duluth: ["Minnesota", "United States", 46.783, -92.107],
  "Grand Marais": ["Minnesota", "United States", 47.75, -90.335],
  Minneapolis: ["Minnesota", "United States", 44.98, -93.264],
  "Saint Paul": ["Minnesota", "United States", 44.944, -93.093],
  Boston: ["Massachusetts", "United States", 42.358, -71.06],
  Dayton: ["Ohio", "United States", 39.758, -84.192],
  Denver: ["Colorado", "United States", 39.739, -104.985],
  "Santa Fe": ["New Mexico", "United States", 35.686, -105.938],
  Taos: ["New Mexico", "United States", 36.407, -105.574],
  Cincinnati: ["Ohio", "United States", 39.127, -84.514],
  Lisbon: ["Lisbon", "Portugal", 38.717, -9.133],
  Porto: ["Porto", "Portugal", 41.15, -8.61],
  Tokyo: ["Tokyo", "Japan", 35.689, 139.691],
  Kyoto: ["Kyoto", "Japan", 35.021, 135.753],
  Osaka: ["Osaka", "Japan", 34.693, 135.501],
  Vienna: ["Vienna", "Austria", 48.208, 16.372],
  Graz: ["Styria", "Austria", 47.067, 15.45],
  Prague: ["Prague", "Czechia", 50.088, 14.42],
  Reykjavík: ["Capital Region", "Iceland", 64.135, -21.896],
  Pilsen: ["Plzeň Region", "Czechia", 49.747, 13.378],
  Andersonville: ["Ohio", "United States", 39.4, -83.0],
  Austin: ["Texas", "United States", 30.267, -97.743],
  "Green Bay": ["Wisconsin", "United States", 44.519, -88.02],
  "New York": ["New York", "United States", 40.714, -74.006],
  Chelsea: ["Massachusetts", "United States", 42.392, -71.033],
  Brooklyn: ["Ohio", "United States", 41.44, -81.735],
};
const ELSEWHERE: Record<string, [region: string, country: string, latitude: number, longitude: number][]> = {
  Duluth: [["Georgia", "United States", 34.002, -84.145]],
  Evanston: [["Wyoming", "United States", 41.268, -110.964]],
  Brooklyn: [["Connecticut", "United States", 41.788, -71.95]],
  Vienna: [["Virginia", "United States", 38.901, -77.265]],
};
/** Neighborhoods that are called like a town elsewhere, and the town they are in. */
const PARTS: Record<string, string> = { Pilsen: "Chicago", Andersonville: "Chicago", Austin: "Chicago", "Green Bay": "Chicago", Chelsea: "New York", Brooklyn: "New York" };
const WELL_KNOWN = new Set(["Austin", "New York", "Chicago", "Denver", "Vienna"]);
const town = (name: string): Where => {
  const its = TOWNS[name];
  if (!its) throw new Error(`No town called ${name}`);
  return { name, region: its[0], country: its[1], center: { latitude: its[2], longitude: its[3] } };
};
/** All that a name alone may mean. A country or a state is somewhere too, but nowhere on the map. */
const called = (name: string): Where[] =>
  name === "Iceland"
    ? [{ name, region: null, country: name, center: null }]
    : name === "Wisconsin"
      ? [{ name, region: name, country: "United States", center: null }]
      : [
          { ...town(name), isWellKnown: WELL_KNOWN.has(name) },
          ...(ELSEWHERE[name] ?? []).map(([region, country, latitude, longitude]) => ({ name, region, country, center: { latitude, longitude } })),
          ...(PARTS[name] ? [{ ...town(PARTS[name]), name, isPart: true as const }] : []),
        ];

type Line = [dates: string, what?: string, ...tags: string[]];
let made = 0;
const DAY_MS = 86_400_000;
const plus = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * "2018-11-03..05" is each of these days, "photos Duluth" an entry of the photo import there, "at Chicago" one with a spot on the map,
 * "said Duluth" one with the name alone, "said Madison from Chicago" one that also says where you set out from, "back Chicago" where you came back to,
 * "home" that you came home, and "home by car" what is said of every evening too. "home Chicago by car" is said when you are there.
 * "said Duluth by car" is how you got there.
 */
function life(...lines: (Line | Line[])[]): Told[] {
  return lines
    .flatMap((line) => (Array.isArray(line[0]) ? (line as Line[]) : [line as Line]))
    .flatMap(([dates, what = "", ...tags]) => {
      const [from = "", to] = dates.split("..");
      const last = to === undefined ? from : from.slice(0, 10 - to.length) + to;
      const all: string[] = [];
      for (let date = from; date <= last; date = plus(date, 1)) all.push(date);
      return all.map((date) => ({ date, what, tags }));
    })
    .map(({ date, what, tags }) => {
      const [where = "", way] = what.split(" by ");
      const [how = "", ...rest] = where.split(" ");
      const [name = "", from] = rest.join(" ").split(" from ");
      const base = how === "back" ? name : from;
      return {
        id: `entry ${(made += 1)}`,
        date,
        away: how === "photos" ? [town(name)] : [],
        at: how === "at" || (how === "home" && name) ? [town(name)] : [],
        named: [...(how === "said" ? [called(name)] : []), ...(base ? [called(base)] : [])],
        base: base ? [called(base)] : [],
        isHomeward: how === "home" && (way === undefined || "maybe"),
        ways: way === undefined ? [] : [way],
        tags,
      };
    });
}

/** Something at home every Wednesday, but for some days. */
function living(name: string, from: string, to: string, ...without: string[]): Line[] {
  const gone = without.flatMap((dates) => life([dates]).map(({ date }) => date));
  const lines: Line[] = [];
  for (let date = from; date <= to; date = plus(date, 1)) if (new Date(`${date}T12:00:00Z`).getUTCDay() === 3 && !gone.includes(date)) lines.push([date, `at ${name}`]);
  return lines;
}

const LATER = "2030-01-01";
const found = (told: Told[], { settled = [], today = LATER }: { settled?: string[]; today?: string } = {}) =>
  tripsIn(told, new Set(settled), today).map(({ name, from, to, entries, towns }) => `${name} | ${from} to ${to} | ${entries.length} | ${towns.join(", ")}`);

const CHICAGO_2018 = living("Chicago", "2018-01-01", "2018-12-31");

describe("a trip", () => {
  it("is some days away from home, with all there is of them", () => {
    expect(found(life(CHICAGO_2018, ["2018-11-03..05", "photos Duluth"], ["2018-11-04"]))).toEqual(["Duluth 2018 | 2018-11-03 to 2018-11-05 | 4 | Duluth"]);
  });

  it("is the same from spots on the map as from an import", () => {
    expect(found(life(CHICAGO_2018, ["2018-11-03..05", "at Duluth"]))).toEqual(["Duluth 2018 | 2018-11-03 to 2018-11-05 | 3 | Duluth"]);
  });

  it("leaves out what was at home before leaving and after coming back", () => {
    expect(found(life(CHICAGO_2018, ["2018-11-03", "at Chicago"], ["2018-11-03..05", "photos Duluth"], ["2018-11-05", "at Chicago"], ["2018-11-06"]))).toEqual([
      "Duluth 2018 | 2018-11-03 to 2018-11-05 | 3 | Duluth",
    ]);
  });

  it("is more than one day", () => {
    expect(found(life(CHICAGO_2018, ["2018-06-16", "photos Milwaukee"], ["2018-06-16", "at Milwaukee"], ["2018-06-16", "said Milwaukee"]))).toEqual([]);
  });

  it("may have days that nothing is known of", () => {
    expect(found(life(CHICAGO_2018, ["2018-11-02", "photos Duluth"], ["2018-11-05", "photos Duluth"]))).toEqual(["Duluth 2018 | 2018-11-02 to 2018-11-05 | 2 | Duluth"]);
    // In the same town a few more of them, or a quiet week at a cabin would be two trips.
    const july = living("Chicago", "2018-01-01", "2018-12-31", "2018-07-01..10");
    expect(found(life(july, ["2018-07-01..02", "at Denver"], ["2018-07-07..08", "at Denver"]))).toEqual(["Denver 2018 | 2018-07-01 to 2018-07-08 | 4 | Denver"]);
    expect(found(life(july, ["2018-07-01..02", "at Denver"], ["2018-07-05..06", "at Santa Fe"]))).toEqual(["Denver 2018 | 2018-07-01 to 2018-07-06 | 4 | Denver, Santa Fe"]);
    expect(found(life(july, ["2018-07-01..02", "at Denver"], ["2018-07-06..07", "at Duluth"]))).toEqual([
      "Duluth 2018 | 2018-07-06 to 2018-07-07 | 2 | Duluth",
      "Denver 2018 | 2018-07-01 to 2018-07-02 | 2 | Denver",
    ]);
    // After a whole week you may have been anywhere, and home as well.
    expect(found(life(july, ["2018-07-01..02", "at Denver"], ["2018-07-08..09", "at Denver"]))).toEqual([
      "Denver Jul 8 2018 | 2018-07-08 to 2018-07-09 | 2 | Denver",
      "Denver Jul 1 2018 | 2018-07-01 to 2018-07-02 | 2 | Denver",
    ]);
  });

  it("ends when you are home again", () => {
    // July 4 was a Wednesday, at home.
    expect(found(life(CHICAGO_2018, ["2018-07-02..03", "at Denver"], ["2018-07-05..06", "at Denver"]))).toEqual([
      "Denver Jul 5 2018 | 2018-07-05 to 2018-07-06 | 2 | Denver",
      "Denver Jul 2 2018 | 2018-07-02 to 2018-07-03 | 2 | Denver",
    ]);
    // Home at noon, and off again the next morning.
    expect(found(life(CHICAGO_2018, ["2018-08-03..05", "at Duluth"], ["2018-08-05", "at Chicago"], ["2018-08-06..07", "at Denver"]))).toEqual([
      "Denver 2018 | 2018-08-06 to 2018-08-07 | 2 | Denver",
      "Duluth 2018 | 2018-08-03 to 2018-08-05 | 3 | Duluth",
    ]);
  });

  it("can take a summer", () => {
    const summer = Array.from({ length: 27 }, (_, at): Line => [plus("2018-06-01", at * 3), "at Denver"]);
    expect(found(life(living("Chicago", "2018-01-01", "2018-12-31", "2018-05-31..08-20"), summer))).toEqual(["Denver 2018 | 2018-06-01 to 2018-08-18 | 27 | Denver"]);
  });

  it("is offered once it is over", () => {
    const told = life(living("Chicago", "2018-01-01", "2018-11-01"), ["2018-11-03..05", "at Duluth"]);
    for (const today of ["2018-11-05", "2018-11-06", "2018-11-08"]) expect(found(told, { today })).toEqual([]);
    expect(found(told, { today: "2018-11-09" })).toHaveLength(1);
    // At home again it is over, however short a time ago.
    expect(found([...told, ...life(["2018-11-06", "at Chicago"])], { today: "2018-11-06" })).toHaveLength(1);
  });
});

describe("away from home", () => {
  it("is away from where you lived at the time", () => {
    const told = life(living("Boston", "2014-01-01", "2016-08-31"), living("Chicago", "2016-09-01", "2019-12-31"), ["2015-05-08..10", "at Chicago"], ["2019-05-10..12", "at Boston"]);
    expect(found(told)).toEqual(["Boston 2019 | 2019-05-10 to 2019-05-12 | 3 | Boston", "Chicago 2015 | 2015-05-08 to 2015-05-10 | 3 | Chicago"]);
    // From a time with hardly anything in the log, home is where it is later on.
    expect(found(life(CHICAGO_2018, ["2014-05-09..11", "at Boston"]))).toEqual(["Boston 2014 | 2014-05-09 to 2014-05-11 | 3 | Boston"]);
  });

  it("is not where you are half the week", () => {
    const work = Array.from({ length: 50 }, (_, at): Line => [plus("2018-01-04", at * 7), "at Milwaukee"]);
    expect(found(life(CHICAGO_2018, work, work.map(([date]): Line => [plus(date, 1), "at Milwaukee"])))).toEqual([]);
    // Nor where you work two weeks out of three, from Thursday to Monday.
    const weeks = work.filter((_, at) => at % 3 > 0).map(([date]) => date);
    expect(found(life(CHICAGO_2018, ...weeks.map((date) => Array.from({ length: 5 }, (_, at): Line => [plus(date, at), "at Milwaukee"]))))).toEqual([]);
  });

  it("is not every weekend at your parents', but it is the week at Christmas", () => {
    const weekends = Array.from({ length: 11 }, (_, at): Line => [`2018-${String(at + 1).padStart(2, "0")}-10..11`, "at Dayton"]);
    const year = living("Chicago", "2018-01-01", "2018-12-31", "2018-12-22..30", ...weekends.map(([dates]) => dates));
    expect(found(life(year, weekends, ["2018-12-22..30", "at Dayton"]))).toEqual(["Dayton 2018 | 2018-12-22 to 2018-12-30 | 9 | Dayton"]);
  });

  it("is not known without a home, unless an import knew it or you say you travelled", () => {
    expect(found(life(["2026-03-06..07", "at Duluth"], ["2026-03-07", "said Duluth"]))).toEqual([]);
    expect(found(life(["2026-03-06..07", "at Duluth", "work"]))).toEqual([]);
    expect(found(life(["2026-03-06", "said Duluth", "travel"], ["2026-03-07", "said Duluth"]))).toEqual(["Duluth 2026 | 2026-03-06 to 2026-03-07 | 2 | Duluth"]);
    expect(found(life(["2026-03-06..07", "photos Duluth"]))).toEqual(["Duluth 2026 | 2026-03-06 to 2026-03-07 | 2 | Duluth"]);
    // Whoever has photos from there was at the cafe there the next morning, and not at the one at home the day after.
    expect(found(life(["2026-03-06..07", "photos Duluth"], ["2026-03-08", "at Duluth"], ["2026-03-09..10", "at Chicago"]))).toEqual(["Duluth 2026 | 2026-03-06 to 2026-03-08 | 3 | Duluth"]);
    // Weeks later that says nothing any more.
    expect(found(life(["2026-03-06", "said Duluth", "travel"], ["2026-05-07..08", "said Duluth"]))).toEqual([]);
  });
});

describe("coming home", () => {
  it("is the last day of a trip, wherever the note was written", () => {
    // November 7 was a Wednesday, at home.
    expect(found(life(CHICAGO_2018, ["2018-11-03..04", "at Duluth"], ["2018-11-06", "home"]))).toEqual(["Duluth 2018 | 2018-11-03 to 2018-11-06 | 3 | Duluth"]);
    // One day there and a drive home two days later make a weekend.
    expect(found(life(["2026-01-09", "said Duluth", "travel"], ["2026-01-10"], ["2026-01-11", "home"]))).toEqual(["Duluth 2026 | 2026-01-09 to 2026-01-11 | 3 | Duluth"]);
    // What was said of home that evening is no part of it.
    expect(found(life(CHICAGO_2018, ["2018-11-03..04", "at Duluth"], ["2018-11-05", "home"], ["2018-11-05", "at Chicago"]))).toEqual(["Duluth 2018 | 2018-11-03 to 2018-11-05 | 3 | Duluth"]);
  });

  it("ends it, so what comes after is another one", () => {
    expect(found(life(CHICAGO_2018, ["2018-06-01..02", "at Denver"], ["2018-06-03", "home"], ["2018-06-04..05", "at Santa Fe"]))).toEqual([
      "Santa Fe 2018 | 2018-06-04 to 2018-06-05 | 2 | Santa Fe",
      "Denver 2018 | 2018-06-01 to 2018-06-03 | 3 | Denver",
    ]);
    const told = life(living("Chicago", "2018-01-01", "2018-11-01"), ["2018-11-03..04", "at Duluth"], ["2018-11-05", "home"]);
    expect(found(told, { today: "2018-11-05" })).toHaveLength(1);
    // Also when that day says where you came from.
    expect(found(life(CHICAGO_2018, ["2018-06-01..03", "at Denver"], ["2018-06-03", "home"], ["2018-06-04..05", "at Santa Fe"]))).toEqual([
      "Santa Fe 2018 | 2018-06-04 to 2018-06-05 | 2 | Santa Fe",
      "Denver 2018 | 2018-06-01 to 2018-06-03 | 4 | Denver",
    ]);
  });

  it("is the drive home after driving there, and not any drive home", () => {
    const weekend = (...rest: Line[]) => found(life(["2026-01-09", "said Duluth by car", "travel"], ["2026-01-10"], ...rest));
    expect(weekend(["2026-01-11", "home by car"])).toEqual(["Duluth 2026 | 2026-01-09 to 2026-01-11 | 3 | Duluth"]);
    expect(weekend(["2026-01-10", "said Duluth"], ["2026-01-12", "home by car"])).toEqual(["Duluth 2026 | 2026-01-09 to 2026-01-12 | 4 | Duluth"]);
    // The bus is from work, and so is a drive days later.
    expect(weekend(["2026-01-11", "home by bus"])).toEqual([]);
    expect(weekend(["2026-01-13", "home by car"])).toEqual([]);
  });

  it("makes no trip of a day out, nor of coming home from work", () => {
    expect(found(life(CHICAGO_2018, ["2018-06-16", "at Milwaukee"], ["2018-06-16", "home"]))).toEqual([]);
    expect(found(life(CHICAGO_2018, ["2018-06-16", "at Milwaukee"], ["2018-06-22", "home"]))).toEqual([]);
    expect(found(life(CHICAGO_2018, ["2018-06-15..18", "home"]))).toEqual([]);
    // One word from there, and one about the way back that you wrote at home.
    expect(found(life(CHICAGO_2018, ["2018-06-16", "at Milwaukee by car"], ["2018-06-17", "home Chicago by car"]))).toEqual([]);
  });

  it("is to where you set out from, when nothing else says where you live", () => {
    expect(found(life(["2026-09-04", "said Cincinnati", "travel"], ["2026-09-05", "said Cincinnati"], ["2026-09-06", "back Chicago", "travel"], ["2026-09-07", "said Chicago"]))).toEqual([
      "Cincinnati 2026 | 2026-09-04 to 2026-09-05 | 2 | Cincinnati",
    ]);
    // Madison is where the second day began, and where the first one led.
    expect(found(life(["2026-08-14", "said Madison from Chicago", "travel"], ["2026-08-15", "said Minneapolis from Madison", "travel"], ["2026-08-16", "said Minneapolis"]))).toEqual([
      "Minneapolis 2026 | 2026-08-14 to 2026-08-16 | 3 | Minneapolis, Madison",
    ]);
  });

  it("is not to where you stay on a trip, or were before", () => {
    expect(found(life(["2026-03-07", "said Lisbon", "travel"], ["2026-03-09", "said Porto", "travel"], ["2026-03-10", "back Lisbon"], ["2026-03-12", "home", "travel"]))).toEqual([
      "Lisbon 2026 | 2026-03-07 to 2026-03-12 | 4 | Lisbon, Porto",
    ]);
    // "Back in Duluth!" is how a trip can begin.
    expect(found(life(["2026-03-07", "back Duluth", "travel"], ["2026-03-08", "said Duluth"]))).toEqual(["Duluth 2026 | 2026-03-07 to 2026-03-08 | 2 | Duluth"]);
  });
});

describe("the words for it", () => {
  it("say that you came home from somewhere", () => {
    for (const words of ["Flew home, 9 hours, watched two bad movies", "Red eye home from Denver, slept maybe two hours.", "Flight home from Tampa delayed by four hours", "We finally flew home", "We're flying home tonight", "Dana and I flew home this morning"])
      expect(saysHome(words, []), words).toBe(true);
    // Everyone comes home from work. So these count when it was travel, or the way you had come.
    for (const words of ["Pancakes, then the drive home. Stopped in Hinckley.", "Got home around midnight", "The bus home was packed", "Back home, laundry", "Home again!"]) {
      expect(saysHome(words, []), words).toBe("maybe");
      expect(saysHome(words, ["Travel"]), words).toBe(true);
    }
    expect(waysIn("Drove up to Duluth, then the bus")).toEqual(["car", "bus"]);
    expect(waysIn("Walked the whole way")).toEqual([]);
  });

  it("do not when somebody else did, or it is still to come", () => {
    for (const words of ["Dana flew home this morning", "She's flying home tonight", "Drove her to the airport, she flies home today", "Booked the flight home", "Dana's flight home was cancelled", "Flying home tomorrow", "Stayed home all day", "Worked from home", "Made pasta at home", "Homesick"])
      expect(saysHome(words, ["travel"]), words).toBe(false);
  });

  it("say where you set out from or came back to", () => {
    expect(baseIn("Home from Madison to Dana's birthday dinner", "Madison")).toBe(false);
    const base = (words: string) => ["Chicago", "Madison", "Lisbon", "O'Fallon"].filter((name) => baseIn(words, name));
    expect(base("Road trip day one: Chicago to Madison. Cheese curds, obviously")).toEqual(["Chicago"]);
    expect(base("Drove from Chicago up to Madison")).toEqual(["Chicago"]);
    expect(base("Train back to Chicago, laundry")).toEqual(["Chicago"]);
    expect(base("Back in Lisbon, lazy day")).toEqual(["Lisbon"]);
    expect(base("Drove from O'Fallon to Madison")).toEqual(["O'Fallon"]);
    for (const words of ["Drove to Madison", "Home from Lisbon", "Dinner in Chicago", "Dinner in Chicago to celebrate", "Flew back from Lisbon"]) expect(base(words), words).toEqual([]);
  });
});

describe("by its name alone", () => {
  const told = (...lines: Line[]) => life(CHICAGO_2018, ...lines);

  it("a town counts when every town of that name is away", () => {
    expect(found(told(["2018-03-09..10", "said Duluth"]))).toEqual(["Duluth 2018 | 2018-03-09 to 2018-03-10 | 2 | Duluth"]);
    // There is one in Wyoming too, but most likely it is the one next door.
    expect(found(told(["2018-03-09..10", "said Evanston"]))).toEqual([]);
  });

  it("it is the town the photos of that trip are from", () => {
    expect(found(told(["2018-03-09", "said Duluth"], ["2018-03-10", "photos Duluth"]))).toEqual(["Duluth 2018 | 2018-03-09 to 2018-03-10 | 2 | Duluth"]);
  });

  it("another country counts, and a state you do not live in", () => {
    expect(found(told(["2018-06-14..16", "said Iceland"], ["2018-06-17..18", "at Reykjavík"]))).toEqual(["Iceland 2018 | 2018-06-14 to 2018-06-18 | 5 | Iceland, Reykjavík"]);
    expect(found(told(["2018-06-15..17", "said Wisconsin"]))).toEqual(["Wisconsin 2018 | 2018-06-15 to 2018-06-17 | 3 | Wisconsin"]);
    expect(found(life(living("Milwaukee", "2018-01-01", "2018-12-31"), ["2018-06-15..17", "said Wisconsin"]))).toEqual([]);
  });
});

describe("a part of a town that is called like another one", () => {
  it("is at home when you live there: tacos in Pilsen are no trip to Czechia", () => {
    expect(found(life(CHICAGO_2018, ["2018-06-16", "said Pilsen"], ["2018-06-17", "said Andersonville"]))).toEqual([]);
    // And so is it when nothing but where you set out from says where you live.
    expect(found(life(["2018-06-14", "said Madison from Chicago", "travel"], ["2018-06-15", "said Madison"], ["2018-06-16", "said Pilsen"], ["2018-06-17", "said Andersonville"]))).toEqual([
      "Madison 2018 | 2018-06-14 to 2018-06-15 | 2 | Madison",
    ]);
  });

  it("is not meant by a name that everyone knows, nor when you say that you went there", () => {
    expect(found(life(CHICAGO_2018, ["2018-06-16..17", "said Austin"]))).toEqual(["Austin 2018 | 2018-06-16 to 2018-06-17 | 2 | Austin"]);
    expect(found(life(CHICAGO_2018, ["2018-06-16..17", "said Green Bay"]))).toEqual([]);
    expect(found(life(CHICAGO_2018, ["2018-06-16", "said Green Bay", "travel"], ["2018-06-17", "said Green Bay"]))).toEqual(["Green Bay 2018 | 2018-06-16 to 2018-06-17 | 2 | Green Bay"]);
    // Coming home to Chicago is no trip to its Pilsen.
    expect(found(life(CHICAGO_2018, ["2018-06-15", "back Chicago", "travel"], ["2018-06-16..17", "said Pilsen"]))).toEqual([]);
  });

  it("is that town on a trip there", () => {
    const newYork = [["2018-06-15", "said New York"], ["2018-06-16", "said Chelsea"], ["2018-06-17", "said Brooklyn"]] satisfies Line[];
    expect(found(life(CHICAGO_2018, ...newYork))).toEqual(["New York 2018 | 2018-06-15 to 2018-06-17 | 3 | New York"]);
    const chicago = [["2018-06-15", "said Chicago", "travel"], ["2018-06-16", "said Pilsen"], ["2018-06-17", "said Andersonville"]] satisfies Line[];
    expect(found(life(living("Denver", "2018-01-01", "2018-12-31"), ...chicago))).toEqual(["Chicago 2018 | 2018-06-15 to 2018-06-17 | 3 | Chicago"]);
    expect(found(life(...chicago))).toEqual(["Chicago 2018 | 2018-06-15 to 2018-06-17 | 3 | Chicago"]);
  });

  it("is not where a trip was, as long as nothing else was near", () => {
    const denver = living("Denver", "2018-01-01", "2018-12-31", "2018-06-06");
    expect(found(life(denver, ["2018-06-04", "photos Prague"], ["2018-06-05..06", "said Pilsen"], ["2018-06-07", "photos Prague"]))).toEqual(["Czechia 2018 | 2018-06-04 to 2018-06-07 | 4 | Prague, Pilsen"]);
  });
});

describe("the name of a trip", () => {
  const of = (...lines: Line[]) => found(life(living("Chicago", "2018-01-01", "2018-05-31"), living("Chicago", "2018-07-01", "2018-12-15"), living("Chicago", "2019-01-07", "2019-12-31"), ...lines)).map((trip) => trip.split(" | ")[0]);

  it("is the town where most of it was", () => {
    expect(of(["2018-06-01..04", "photos Tokyo"], ["2018-06-05", "photos Kyoto"])).toEqual(["Tokyo 2018"]);
    // Next to each other they are one, called what most days say.
    expect(of(["2018-06-08", "photos Minneapolis"], ["2018-06-09..10", "photos Saint Paul"])).toEqual(["Saint Paul 2018"]);
    expect(of(["2018-06-08", "photos Minneapolis"], ["2018-06-09", "photos Saint Paul"], ["2018-06-10", "photos Duluth"])).toEqual(["Minneapolis 2018"]);
  });

  it("is the country, or the state, when that was in many towns", () => {
    expect(of(["2018-06-01..04", "photos Tokyo"], ["2018-06-05..07", "photos Kyoto"], ["2018-06-08", "photos Osaka"])).toEqual(["Japan 2018"]);
    expect(of(["2018-06-01", "photos Madison"], ["2018-06-02..03", "photos Duluth"], ["2018-06-04..06", "photos Grand Marais"])).toEqual(["Minnesota 2018"]);
    expect(of(["2018-06-01..02", "photos Denver"], ["2018-06-03", "photos Taos"], ["2018-06-04..05", "photos Santa Fe"])).toEqual(["Denver 2018"]);
    // There is a Vienna in Virginia too, and everyone means the other one.
    expect(of(["2018-06-01..03", "said Vienna"], ["2018-06-04..05", "photos Graz"])).toEqual(["Austria 2018"]);
  });

  it("is not the name of a tag for something else", () => {
    const plans = Array.from({ length: 3 }, (_, at): Line => [`2018-05-0${at + 1}`, "at Chicago", "Denver 2018"]);
    expect(of(...plans, ["2018-06-01..03", "photos Denver"])).toEqual(["Denver June 2018"]);
  });

  it("has the year with most of its days", () => {
    expect(of(["2018-12-30..31", "photos Vienna"], ["2019-01-01..03", "photos Vienna"])).toEqual(["Vienna 2019"]);
    expect(of(["2018-12-29..31", "photos Vienna"], ["2019-01-01..02", "photos Vienna"])).toEqual(["Vienna 2018"]);
  });

  it("says the month when there are two of them in a year", () => {
    expect(of(["2018-06-08..10", "photos Duluth"], ["2018-11-02..04", "photos Duluth"])).toEqual(["Duluth November 2018", "Duluth June 2018"]);
    // Also when the other one has its tag already.
    expect(of(["2018-06-08..10", "photos Duluth", "Duluth 2018"], ["2018-11-02..04", "photos Duluth"])).toEqual(["Duluth November 2018"]);
    expect(of(["2018-06-08..10", "photos Duluth", "summer with Dana"], ["2018-11-02..04", "photos Duluth"])).toEqual(["Duluth November 2018"]);
  });
});

describe("what is not asked again", () => {
  const trip = (...tags: string[]) => life(CHICAGO_2018, ["2018-11-02..03", "photos Duluth", ...tags], ["2018-11-04..05", "photos Duluth"]);

  it("is what you answered", () => {
    expect(found(trip(), { settled: ["2018-11-02", "2018-11-03", "2018-11-04", "2018-11-05"] })).toEqual([]);
    // Two more days turned up since. That is still the same trip.
    expect(found(trip(), { settled: ["2018-11-04", "2018-11-05"] })).toEqual([]);
    expect(found(trip(), { settled: ["2018-11-05"] })).toHaveLength(1);
  });

  it("is a trip that has a tag of yours", () => {
    expect(found(trip("up north"))).toEqual([]);
    // One that the assistant knows by itself says nothing about a trip, nor does one that is on much else.
    expect(found(trip("travel", "Holiday"))).toHaveLength(1);
    expect(found([...trip("birds"), ...life(["2018-02-01..09", "", "birds"])])).toHaveLength(1);
    // On one of its entries it is about something in it.
    const [first, ...rest] = life(["2018-11-02..05", "photos Duluth"]) as [Told, ...Told[]];
    const year = life(CHICAGO_2018);
    expect(found([...year, { ...first, tags: ["lighthouses"] }, ...rest])).toHaveLength(1);
    // Unless it is called what the trip would be: then you chose what goes in.
    for (const name of ["Duluth 2018", "duluth", "Fall 2018"]) expect(found([...year, { ...first, tags: [name] }, ...rest])).toEqual([]);
  });
});
