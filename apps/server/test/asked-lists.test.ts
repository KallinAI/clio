import type { AskedReading } from "@clio/schema";
import { describe, expect, it } from "vitest";
import { knownIn, tidyReading } from "../src/assist/question.ts";
import { TRIAL_LOG, TRIAL_QUESTIONS, TRIAL_TODAY, type TrialQuestion, UNSEEN_ABOUT_LISTS, UNSEEN_QUESTIONS, wrongIn } from "../src/assist/questionTrial.ts";
import { TRIAL_LISTS } from "../src/assist/wishTrial.ts";

/** What a model that finds every name and date would say. The rest is up to the rules. */
function perfect(right: TrialQuestion): AskedReading {
  const names = (right.names ?? []).map((name) => ({ kind: name.slice(0, name.indexOf(":")) as AskedReading["names"][number]["kind"], name: name.slice(name.indexOf(":") + 1) }));
  const [from, to] = right.span ?? [null, null];
  return {
    want: right.want[0] ?? "list",
    show: right.show[0] ?? "entries",
    did: right.did[0] ?? "anything",
    names,
    workMedium: right.workMedium ?? null,
    reaction: right.reaction ?? null,
    progress: right.progress ?? null,
    from,
    to,
    words: right.words ?? [],
  };
}
const read = (question: string, model: Partial<AskedReading> = {}) =>
  tidyReading({ ...perfect({ question, want: ["list"], show: ["entries"], did: ["anything"] }), ...model }, { question, today: TRIAL_TODAY, known: knownIn(question, TRIAL_LOG), lists: TRIAL_LISTS }).lists;

describe("telling a question about lists from one about the log", () => {
  it.each([...TRIAL_QUESTIONS, ...UNSEEN_QUESTIONS, ...UNSEEN_ABOUT_LISTS].map((right) => [right.question, right] as const))("%s", (question, right) => {
    const reading = tidyReading(perfect(right), { question, today: TRIAL_TODAY, known: knownIn(question, TRIAL_LOG), lists: TRIAL_LISTS });
    expect(wrongIn(reading, right)).toEqual([]);
  });
});

describe("what a question about lists is after", () => {
  it("knows asking whether, where, when and who from asking what", () => {
    expect(read("Is Arrival on my watch list?")).toMatchObject({ after: "whether", on: ["To watch"], words: [], unknown: [] });
    expect(read("Which list is Arrival on?")).toMatchObject({ after: "where", on: [] });
    expect(read("When did I put Arrival on my watch list?")).toMatchObject({ after: "when", on: ["To watch"] });
    expect(read("Who recommended Arrival?")).toMatchObject({ after: "who", by: true });
    expect(read("Did anyone recommend Arrival?")).toMatchObject({ after: "who", by: true });
    expect(read("What did Dana recommend?")).toMatchObject({ after: "what", by: true, sure: false });
    expect(read("Is there anything left on my reading list?")).toMatchObject({ after: "what", on: ["To read"], done: false });
  });

  it("finds a title nothing goes by, also when the model passes over it", () => {
    expect(read("is slow horses still on my watch list")).toMatchObject({ after: "whether", words: ["slow", "horses"], unknown: ["slow horses"] });
    expect(read("who recommended dune?")).toMatchObject({ after: "who", words: ["dune"], unknown: ["dune"] });
    expect(read("When did I add Piranesi to my reading list?")).toMatchObject({ after: "when", unknown: ["piranesi"], added: true });
    expect(read("Is that movie on my list?")).toMatchObject({ after: "what", unknown: [] });
  });

  it("looks for nothing that is only a way of asking", () => {
    const words = ["restaurants", "still", "want", "try", "chicago"];
    expect(read("Which restaurants do I still want to try in Chicago?", { words })?.words).toEqual(["chicago"]);
    expect(read("What's on my reading list that Sam recommended?", { words: ["reading", "list", "recommended"] })?.words).toEqual([]);
  });

  it("says when there is no such list, and does not take another for it", () => {
    expect(read("What's on my bucket list?")).toMatchObject({ on: [], missing: "bucket", sure: true });
    expect(read("What's on my list?")).toMatchObject({ on: [], missing: null, sure: true });
    expect(read("What is on my to try list?")).toMatchObject({ on: ["Restaurants to try"], missing: null });
    expect(read("What's on To watch?")).toMatchObject({ on: ["To watch"], sure: true });
  });

  it("tells what is done from what is left", () => {
    expect(read("What have I crossed off my watch list?")?.done).toBe(true);
    expect(read("Which books on my reading list have I read?")?.done).toBe(true);
    expect(read("Which books on my reading list haven't I read?")?.done).toBe(false);
    expect(read("What's on my reading list?")?.done).toBeNull();
  });

  it("takes the first few, and the one that is the favorite", () => {
    expect(read("What are my top 5 restaurants?")?.top).toBe(5);
    expect(read("the first three on my reading list")?.top).toBe(3);
    expect(read("What's my favorite restaurant?")?.top).toBe(1);
    expect(read("What are my favorite restaurants?")?.top).toBeNull();
    expect(read("What's next on my watch list?")?.top).toBe(1);
  });

  it("leaves what is about the log alone", () => {
    for (const question of [
      "What did I have to eat at Joe's?", "What did I want to eat last Friday?", "What did Sam tell me about his trip?", "What was the best movie I saw this year?",
      "What's my favorite dish at Joe's?", "Did I recommend Arrival to Sam?", "Who haven't I seen in a while?", "List everything I read in May", "Give me a list of the movies I watched",
      "When did I have to go to the dentist?", "Show me what I ate yesterday",
    ]) expect([question, read(question)]).toEqual([question, null]);
  });
});
