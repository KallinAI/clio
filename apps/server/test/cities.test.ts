import { describe, expect, it } from "vitest";
import { BIG_CITIES } from "../src/connect/bigCities.ts";
import { townAt } from "../src/connect/cities.ts";

/** What Immich 3.4.2 calls each of these spots, asked on 2026-12-23, and what it should be called here. */
const SPOTS: [spot: string, latitude: number, longitude: number, immich: string, town: string][] = [
  ["Times Square", 40.758, -73.9855, "Weehawken, New Jersey, United States", "New York"],
  ["Brooklyn Bridge Park", 40.7003, -73.9967, "New York City, New York, United States", "New York"],
  ["Hollywood Boulevard", 34.1016, -118.3269, "Glendale, California, United States", "Los Angeles"],
  ["Santa Monica Pier", 34.0083, -118.4988, "Santa Monica, California, United States", "Santa Monica"],
  ["Golden Gate Park", 37.7694, -122.4862, "San Francisco, California, United States", "San Francisco"],
  ["The Berkeley campus", 37.8719, -122.2585, "Berkeley, California, United States", "Berkeley"],
  ["The Las Vegas Strip", 36.1147, -115.1728, "Paradise, Nevada, United States", "Las Vegas"],
  ["Boston Common", 42.355, -71.0656, "Beacon Hill, Massachusetts, United States", "Boston"],
  ["Harvard Square", 42.3734, -71.1189, "West Cambridge/Harvard Square, Massachusetts, United States", "Cambridge"],
  ["The National Mall", 38.8893, -77.0502, "Foggy Bottom, District of Columbia, United States", "Washington"],
  ["Wrigley Field", 41.9484, -87.6553, "Lincolnwood, Illinois, United States", "Chicago"],
  ["Downtown Evanston", 42.0451, -87.6877, "Evanston, Illinois, United States", "Evanston"],
  ["South Beach", 25.7907, -80.13, "Miami Beach, Florida, United States", "Miami Beach"],
  ["Waikiki", 21.2766, -157.8278, "Waikīkī, Hawaii, United States", "Honolulu"],
  ["Old Montréal", 45.5075, -73.554, "Ville-Marie, Quebec, Canada", "Montréal"],
  ["Stanley Park", 49.3017, -123.1417, "West Vancouver, British Columbia, Canada", "Vancouver"],
  ["Big Ben", 51.5007, -0.1246, "City of Westminster, England, United Kingdom", "London"],
  ["The Eiffel Tower", 48.8584, 2.2945, "Paris 16 Passy, Île-de-France, France", "Paris"],
  ["Versailles", 48.8049, 2.1204, "Versailles, Île-de-France, France", "Versailles"],
  ["The Colosseum", 41.8902, 12.4922, "Rome, Lazio, Italy", "Rome"],
  ["Saint Peter's Square", 41.9022, 12.4539, "Vatican City, , Vatican", "Vatican City"],
  ["Prague's old town", 50.087, 14.4208, "Staré Město, Prague, Czechia", "Prague"],
  ["Rossio", 38.7139, -9.1394, "Baixa, Lisbon, Portugal", "Lisbon"],
  ["Shibuya", 35.6595, 139.7005, "Sakuragaokachō, Tokyo, Japan", "Tokyo"],
  ["Asakusa", 35.7148, 139.7967, "Higashi-nihombashi, Tokyo, Japan", "Tokyo"],
  ["Dotonbori", 34.6687, 135.5013, "Ajiharacho, Osaka, Japan", "Osaka"],
  ["Kamakura's great Buddha", 35.3168, 139.5361, "Kamakura, Kanagawa, Japan", "Kamakura"],
  ["The Sydney Opera House", -33.8568, 151.2153, "The Rocks, New South Wales, Australia", "Sydney"],
  ["Old Faithful", 44.4605, -110.8281, "West Yellowstone, Montana, United States", "West Yellowstone"],
];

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
