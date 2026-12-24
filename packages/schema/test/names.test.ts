import { describe, expect, it } from "vitest";
import { calledBy, listed, namedIn } from "../src/names.ts";

describe("whom some words name", () => {
  const names = ["Dana", "Sam Rivera", "Sam", "Grandma Jo", "Grandma", "Will", "Mia O'Brien", "J.R."];

  it("finds whoever is named, by the longest name that fits", () => {
    expect(namedIn("Sam Rivera drove, dana slept, and we stopped at Grandma's", names)).toEqual(["Sam Rivera", "dana", "Grandma"]);
    expect(namedIn("With Mia O'Brien and J.R. at the lake", names)).toEqual(["Mia O'Brien", "J.R."]);
  });

  it("does not take a part of a word, or a word that is also a name, for one", () => {
    expect(namedIn("The same Danae, a balsam fir and a sample. We will see.", names)).toEqual([]);
    expect(namedIn("Will came too. Dana and Dana's sister", names)).toEqual(["Will", "Dana"]);
    expect(namedIn("Anything", [])).toEqual([]);
    // The dots in a name are dots.
    expect(namedIn("Put the jars away", names)).toEqual([]);
  });
});

describe("what somebody goes by", () => {
  it("is the name and the first name in it, unless that is what many are called", () => {
    expect(calledBy("Sam Rivera")).toEqual(["Sam Rivera", "Sam"]);
    expect(calledBy(" Aunt Carol ")).toEqual(["Aunt Carol"]);
    expect(calledBy("Dr. Patel")).toEqual(["Dr. Patel"]);
    expect(calledBy("J Marsh")).toEqual(["J Marsh"]);
  });
});

describe("names one after the other", () => {
  it("are parted by commas and an and", () => {
    expect([[], ["Dana"], ["Dana", "Theo"], ["Dana", "Theo", "Omar"]].map(listed)).toEqual(["", "Dana", "Dana and Theo", "Dana, Theo and Omar"]);
  });
});
