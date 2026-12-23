import { describe, expect, it } from "vitest";
import { BIG_CITIES } from "../src/connect/bigCities.ts";
import { townAt } from "../src/connect/cities.ts";
import { openTowns, townsCalled } from "../src/connect/towns.ts";
import { SPOTS } from "./spots.ts";

describe("the town of a photo", () => {
  it("is what people call it", () => {
    const named = SPOTS.map(([spot, latitude, longitude, immich]) => {
      const [name = "", region, country] = immich.split(", ");
      return [spot, townAt({ latitude, longitude }, { name, region: region || null, country: country || null })?.name];
    });
    expect(named).toEqual(SPOTS.map(([spot, , , , town]) => [spot, town]));
  });

  it("is the same when Immich does not know, and nothing far from any town", () => {
    expect(townAt({ latitude: 41.8789, longitude: -87.6359 }, null)).toEqual({ name: "Chicago", region: "Illinois", country: "United States" });
    expect(townAt({ latitude: 0, longitude: -30 }, null)).toBeNull();
  });

  it("is found across the lines where the squares of the map meet", () => {
    // Both are a few kilometres from a full degree, or from the line where the date changes.
    expect(townAt({ latitude: 51.5055, longitude: 0.01 }, null)?.name).toBe("London");
    expect(townAt({ latitude: 40.99, longitude: 28.98 }, null)?.name).toBe("Istanbul");
    expect(townAt({ latitude: -36.86, longitude: 174.77 }, null)?.name).toBe("Auckland");
  });

  it("comes from a list in which every line is whole", () => {
    const lines = BIG_CITIES.trim().split("\n");
    expect(lines.length).toBeGreaterThan(2000);
    for (const line of lines) expect(line).toMatch(/^[^|]+\|[^|]*\|[^|]+\|-?\d+\.\d{3}\|-?\d+\.\d{3}\|\d+\.\d$/);
  });
});

describe("the town of any spot on the map", () => {
  it("is the same as for a photo taken there", async () => {
    const towns = await openTowns();
    const named = SPOTS.map(([spot, latitude, longitude]) => [spot, towns({ latitude, longitude }).town?.name]);
    expect(named).toEqual(SPOTS.map(([spot, , , , town]) => [spot, town]));
  });

  it("is never only a part of one", async () => {
    // Sunnyside is a part of Flagstaff, and there are towns called Sunnyside elsewhere.
    const towns = await openTowns();
    expect(towns({ latitude: 35.21, longitude: -111.618 }).town?.name).toBe("Flagstaff");
  });

  it("comes with the clock there, also where there is no town", async () => {
    const towns = await openTowns();
    const zone = (latitude: number, longitude: number) => towns({ latitude, longitude }).timezone;
    expect([zone(41.9484, -87.6553), zone(39.7392, -104.9903), zone(33.4484, -112.074), zone(38.7139, -9.1394), zone(-33.8568, 151.2153)]).toEqual([
      "America/Chicago",
      "America/Denver",
      // No summer time in Arizona.
      "America/Phoenix",
      "Europe/Lisbon",
      "Australia/Sydney",
    ]);
    // Far out at sea it goes by the sun, and that is a timezone a clock can be set to.
    expect(towns({ latitude: 0, longitude: -30 })).toEqual({ town: null, timezone: "Etc/GMT+2" });
    expect(towns({ latitude: -48, longitude: 0 })).toEqual({ town: null, timezone: "UTC" });
    expect(new Intl.DateTimeFormat("en-US", { timeZone: zone(0, -30), hour: "numeric", hourCycle: "h23" }).format(new Date("2018-01-01T12:00:00Z"))).toBe("10");
  });

  it("is found across the line where the date changes", async () => {
    // The only town close enough to it, at 179.1 degrees west.
    expect((await openTowns())({ latitude: 66.323, longitude: 179.999 }).town?.name).toBe("Egvekinot");
  });
});

describe("what the name of a town can mean", () => {
  const called = async (name: string) => (await townsCalled([name])).get(name) ?? [];
  const known = async (name: string) => (await called(name)).filter(({ isWellKnown }) => isWellKnown).map(({ region, country }) => region ?? country);

  it("is any town of that name, however it is spelled", async () => {
    const regions = async (name: string) => (await called(name)).map(({ region }) => region);
    expect(await regions("Duluth")).toEqual(expect.arrayContaining(["Minnesota", "Georgia"]));
    expect(await regions("St. Paul")).toContain("Minnesota");
    expect(await regions("sao paulo")).toContain("São Paulo");
    expect(await regions("NYC")).toContain("New York");
    expect(await called("Nowhere in particular")).toEqual([]);
  });

  it("is well known for a big city, a country, a state, and a region with many towns", async () => {
    expect(await known("Tuscany")).toEqual(["Tuscany"]);
    expect(await known("Georgia")).toEqual(["Georgia", "Georgia"]);
    // Portland is a parish in Jamaica too, Savannah a region in Ghana, and The Valley one in Anguilla.
    expect(await known("Portland")).toEqual(["Oregon"]);
    expect(await known("Savannah")).toEqual([]);
    expect(await known("the valley")).toEqual([]);
  });

  it("can be a part of another town", async () => {
    const pilsen = await called("Pilsen");
    expect(pilsen.filter(({ isPart }) => isPart).map(({ region, isWellKnown }) => [region, isWellKnown])).toEqual([["Illinois", false]]);
    expect(pilsen.filter(({ isPart }) => !isPart).map(({ country }) => country)).toEqual(["Czechia"]);
    // Next to the town of its name there is nothing to say about it.
    expect((await called("Evanston")).filter(({ isPart, region }) => isPart && region === "Illinois")).toEqual([]);
  });
});
