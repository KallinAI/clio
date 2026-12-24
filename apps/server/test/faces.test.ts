import { describe, expect, it } from "vitest";
import { personOfFace, whoIs } from "../src/connect/faces.ts";
import type { NamedThing } from "../src/things.ts";

/** Who somebody is that Immich recognizes, going by the name they have there. */

const person = (name: string, ...aliases: string[]): NamedThing => ({ id: name, kind: "person", name, aliases, placeId: null });
const LOG = [person("Dana Whitfield", "Dee"), person("Sam Okafor"), person("Sam Reyes"), person("Grandma Jo", "Grandma"), person("Lena"), person("Lena Fischer"), person("Priya Nair"), person("Margaret Sands"), person("Mike"), person("Liz Abara")];
const faceOf = (name: string, more: Partial<Parameters<typeof whoIs>[2]> = {}) => {
  const face = whoIs("me", { id: `face of ${name}`, name }, { tied: new Map(), nobody: new Set(), account: "Pat Tester", persons: LOG, ...more });
  return face === null ? "nobody" : face.is === "open" ? `one of ${face.candidates.map((one) => one.name).sort().join(", ")}` : `${face.is}: ${face.person.name}`;
};

describe("somebody in photos", () => {
  it.each([
    ["Dana Whitfield", "known: Dana Whitfield"],
    ["dana whitfield", "known: Dana Whitfield"],
    ["Dee", "known: Dana Whitfield"],
    ["Grandma", "known: Grandma Jo"],
    // Part of a name, or nearly one, is asked about.
    ["Dana", "one of Dana Whitfield"],
    ["Sam", "one of Sam Okafor, Sam Reyes"],
    ["Sam O", "one of Sam Okafor"],
    ["Sam O.", "one of Sam Okafor"],
    ["Dana Witfield", "one of Dana Whitfield"],
    ["Priya Nair Shah", "one of Priya Nair"],
    // Your Mike may be Michael Torres there, and Mags your Margaret.
    ["Michael Torres", "one of Mike"],
    ["Mags", "one of Margaret Sands"],
    ["Elizabeth Abara", "one of Liz Abara"],
    ["Elizabeth Moll", "new: Elizabeth Moll"],
    // One is called just that, and it may be the other one all the same.
    ["Lena", "one of Lena, Lena Fischer"],
    ["Lena Fischer", "known: Lena Fischer"],
    ["Sam Quinn", "new: Sam Quinn"],
    ["Rosa Lind", "new: Rosa Lind"],
    // These are your photos.
    ["Pat", "nobody"],
    ["Pat Tester", "nobody"],
  ])("called %s is %s", (name, right) => expect(faceOf(name)).toBe(right));

  it("is whoever you said, whatever the name", () => {
    expect(faceOf("Sam", { tied: new Map([["face of Sam", { id: "Sam Reyes", kind: "person", name: "Sam Reyes" }]]) })).toBe("known: Sam Reyes");
    expect(faceOf("Sam", { nobody: new Set(["face of Sam"]) })).toBe("nobody");
    expect(faceOf("Rosa Lind", { nobody: new Set(["face of Rosa Lind"]) })).toBe("nobody");
  });

  it("is made a person once, and is that one under another name too", () => {
    const made = { ...person("Rosa Lind"), id: personOfFace("me", "face of Rosie") };
    expect(faceOf("Rosie", { persons: [...LOG, made] })).toBe("known: Rosa Lind");
  });
});
