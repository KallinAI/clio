import type { Reaction } from "@forget-me-not/schema";
import { describe, expect, it } from "vitest";
import { type Answer, middleOf, nextAgainst, outdated, type Placed, rangeOf } from "../src/ranking.ts";

/** "A+ B C-" as a list: loved, nothing said, disliked. `=` is liked and `.` is fine. */
const list = (text: string): Placed[] =>
  text.split(" ").filter(Boolean).map((word) => {
    const reactions: Record<string, Reaction> = { "+": "loved", "=": "liked", ".": "fine", "-": "disliked" };
    return { id: word[0] ?? "", reaction: reactions[word[1] ?? ""] ?? null };
  });
const said = (text: string): Answer[] => text.split(" ").filter(Boolean).map((word) => ({ better: word[0] === ">", other: word[1] ?? "" }));
const range = (others: string, reaction: Reaction | null, answers = "") => {
  const { from, to } = rangeOf(list(others), reaction, said(answers));
  return `${from}-${to}`;
};

/** Someone who always knows which of two is better, placing something new by answering up to `most` questions. */
function place(others: number[], mine: number, most: number): { at: number; settled: boolean; asked: number } {
  const placed = others.map((value) => ({ id: String(value), reaction: null }));
  const answers: Answer[] = [];
  for (let asked = 0; ; asked++) {
    const now = rangeOf(placed, null, answers);
    const [next] = nextAgainst(placed, now);
    if (next === undefined || asked === most) return { at: middleOf(now), settled: next === undefined, asked };
    answers.unshift({ other: next, better: mine < Number(next) });
  }
}

describe("where something belongs", () => {
  it("is anywhere as long as nothing is known, and nowhere else than first on an empty list", () => {
    expect(range("A B C", null)).toBe("0-3");
    expect(range("", null)).toBe("0-0");
    expect(range("", "loved")).toBe("0-0");
  });

  it("is with the things you found the same", () => {
    expect(range("A+ B+ C= D= E.", "liked")).toBe("2-4");
    expect(range("A+ B+ C= D= E.", "loved")).toBe("0-2");
    expect(range("A+ B+ C= D= E.", "disliked")).toBe("5-5");
    // Nothing else was fine: between what you liked more and what you liked less.
    expect(range("A+ B= C-", "fine")).toBe("2-2");
  });

  it("can be next to things you said nothing about", () => {
    expect(range("A+ B C D-", "liked")).toBe("1-3");
    expect(range("A B C", "loved")).toBe("0-3");
  });

  it("still has a place on a list put in another order by hand", () => {
    expect(range("A. B+ C.", "liked")).toBe("0-2");
    expect(range("A+ B. C+ D.", "loved")).toBe("0-3");
    // Upside down there is no order to go by, but there is one it was as good as.
    expect(range("A- B. C= D+", "liked")).toBe("2-3");
  });

  it("follows the answers, the latest first", () => {
    expect(range("A B C D E", null, ">C")).toBe("0-2");
    expect(range("A B C D E", null, "<A >C")).toBe("1-2");
    // Better than A, although it lost to C before: the later answer counts.
    expect(range("A B C D E", null, ">A <C")).toBe("0-0");
    // Something that is no longer on the list says nothing.
    expect(range("A B C", null, ">X")).toBe("0-3");
  });

  it("drops the answers that a new reaction leaves behind", () => {
    const others = list("A+ B= C= D-");
    const left = (reaction: Reaction, answers: string) => outdated(others, reaction, said(answers)).map(({ better, other }) => `${better ? ">" : "<"}${other}`).join(" ");
    expect(left("disliked", ">B <A")).toBe(">B");
    expect(left("liked", ">B <A")).toBe("");
    expect(left("loved", "<C >D")).toBe("<C");
    // About one that is off the list by now there is nothing to say.
    expect(left("loved", "<X")).toBe("");
  });

  it("follows the answers when the reaction says otherwise", () => {
    expect(range("A+ B+ C. D.", "fine", ">A")).toBe("0-0");
    expect(range("A+ B+ C. D.", "loved", "<C")).toBe("3-4");
    // And both when they agree.
    expect(range("A+ B+ C+ D.", "loved", "<A")).toBe("1-3");
  });
});

describe("the questions", () => {
  it("start in the middle, and offer others next to it when you cannot say", () => {
    const others = list("A B C D E F G");
    expect(nextAgainst(others, { from: 0, to: 7 })).toEqual(["D", "C", "E", "B", "F", "A", "G"]);
    expect(nextAgainst(others, { from: 2, to: 4 })).toEqual(["D", "C"]);
    expect(nextAgainst(others, { from: 3, to: 3 })).toEqual([]);
  });

  it("find the exact place among fifteen others in four", () => {
    for (let count = 0; count <= 15; count++) {
      const others = Array.from({ length: count }, (_, index) => index * 2);
      for (let mine = -1; mine <= count * 2; mine += 2) {
        const { at, settled, asked } = place(others, mine, 4);
        expect({ count, mine, at, settled }).toEqual({ count, mine, at: others.filter((value) => value < mine).length, settled: true });
        expect(asked).toBeLessThanOrEqual(4);
      }
    }
  });

  it("come close on a longer list, and get there with a few more", () => {
    const others = Array.from({ length: 100 }, (_, index) => index * 2);
    for (let mine = -1; mine <= 200; mine += 2) {
      const right = others.filter((value) => value < mine).length;
      const near = place(others, mine, 4);
      expect(near.settled).toBe(false);
      expect(Math.abs(near.at - right)).toBeLessThanOrEqual(4);
      expect(place(others, mine, 7)).toEqual({ at: right, settled: true, asked: expect.any(Number) as number });
    }
  });

  it("always end, whatever is answered", () => {
    // A small generator that always gives the same numbers, so that a failure can be looked at again.
    let seed = 7;
    const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647;
    for (let round = 0; round < 500; round++) {
      const others = list("A+ B+ C= D= E. F. G- H").sort(() => random() - 0.5);
      const reaction = (["loved", "liked", "fine", "disliked", null] as const)[Math.floor(random() * 5)] ?? null;
      const answers: Answer[] = [];
      let left = 0;
      for (left = 20; left > 0; left--) {
        const now = rangeOf(others, reaction, answers);
        expect(now.from).toBeLessThanOrEqual(now.to);
        const [next] = nextAgainst(others, now);
        if (next === undefined) break;
        answers.unshift({ other: next, better: random() < 0.5 });
      }
      expect(left).toBeGreaterThan(0);
    }
  });
});
