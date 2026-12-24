import type { ThingKind } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { nearlyCalled, resolveName } from "../src/assist/match.ts";
import type { NamedThing } from "../src/things.ts";

/** Which thing of the log a name means. Nothing here needs a database or a model. */

const thing = (id: string, kind: ThingKind, name: string, aliases: string[] = [], placeId: string | null = null): NamedThing => ({ id, kind, name, aliases, placeId });
const mine = [
  thing("dana", "person", "Dana Whitfield"),
  thing("sam-o", "person", "Sam Okafor"),
  thing("sam-r", "person", "Sam Reyes"),
  thing("grandma", "person", "Josephine Marsh", ["Grandma"]),
  thing("margaret", "person", "Margaret Sands"),
  thing("mike", "person", "Mike Torres"),
  thing("joes", "place", "Joe's Diner"),
  thing("rib", "dish", "Short rib", [], "joes"),
];
const person = (name: string) => ({ kind: "person" as const, name, placeId: null });
const ids = (found: readonly NamedThing[]) => found.map(({ id }) => id);

describe("a name", () => {
  it.each([
    ["Dana", "dana"],
    ["grandma", "grandma"],
    ["Sam Okafor", "sam-o"],
  ])("%s is somebody in the log", (name, id) => {
    expect(resolveName(mine, person(name), undefined)).toMatchObject({ type: "known", thing: { id } });
  });

  it("that fits two has to be asked, until it was answered", () => {
    const asked = resolveName(mine, person("Sam"), undefined);
    expect(asked.type === "unsure" && ids(asked.candidates)).toEqual(["sam-o", "sam-r"]);
    expect(resolveName(mine, person("Sam"), "sam-r")).toMatchObject({ type: "known", thing: { id: "sam-r" } });
    expect(resolveName(mine, person("Sam"), "new")).toEqual({ type: "new", sameNameOk: true });
  });

  it("that nobody goes by is somebody new", () => {
    expect(resolveName(mine, person("Priya"), undefined)).toMatchObject({ type: "new" });
  });
});

describe("a name that is nearly one in the log", () => {
  it.each([
    [person("Danna"), ["dana"]],
    [person("Sam Okafer"), ["sam-o"]],
    // Or Dan is somebody else. It is asked once, and known from then on.
    [person("Dan"), ["dana"]],
    [person("Mags"), ["margaret"]],
    [person("Maggie Sands"), ["margaret"]],
    [person("Mags Torres"), []],
    // You call your friends what you call them: whoever is Mike to you is no Michael the next day.
    [person("Michael"), []],
    [{ kind: "place" as const, name: "Joes Dinner", placeId: null }, ["joes"]],
    [{ kind: "dish" as const, name: "Short ribs", placeId: "joes" }, ["rib"]],
    // Somebody else altogether, or something of another place.
    [person("Danielle"), []],
    [person("Dana Whitfield Junior"), []],
    [{ kind: "dish" as const, name: "Short ribs", placeId: "elsewhere" }, []],
    [person(""), []],
  ])("%o", (want, expected) => {
    expect(ids(nearlyCalled(mine, want))).toEqual(expected);
  });
});
