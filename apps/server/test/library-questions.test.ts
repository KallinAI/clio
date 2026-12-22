import type { AskedReading } from "@clio/schema";
import { describe, expect, it } from "vitest";
import { LIBRARY_QUESTIONS, TRIAL_LIBRARY, UNSEEN_WITH_LIBRARY } from "../src/assist/libraryTrial.ts";
import { tidyReading } from "../src/assist/question.ts";
import { TRIAL_LOG, TRIAL_QUESTIONS, TRIAL_TODAY, type TrialQuestion, UNSEEN_ABOUT_LISTS, UNSEEN_QUESTIONS, wrongIn } from "../src/assist/questionTrial.ts";
import { TRIAL_LISTS } from "../src/assist/wishTrial.ts";
import { perfect } from "./perfect-reading.ts";

const LOG = [...TRIAL_LOG, ...TRIAL_LIBRARY];
const read = (question: string, model: AskedReading) => tidyReading(model, { question, today: TRIAL_TODAY, log: LOG, lists: TRIAL_LISTS });
const each = (questions: readonly TrialQuestion[]) => questions.map((right) => [right.question, right] as const);

describe("questions with a whole library in the log", () => {
  it.each(each([...LIBRARY_QUESTIONS, ...UNSEEN_WITH_LIBRARY]))("%s", (question, right) => {
    expect(wrongIn(read(question, perfect(right)), right)).toEqual([]);
  });
});

describe("the questions from before, now that there are books by these names", () => {
  it.each(each([...TRIAL_QUESTIONS, ...UNSEEN_QUESTIONS, ...UNSEEN_ABOUT_LISTS]))("%s", (question, right) => {
    expect(wrongIn(read(question, perfect(right)), right)).toEqual([]);
  });
});
