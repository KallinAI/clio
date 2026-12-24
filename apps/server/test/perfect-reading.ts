import type { AskedReading } from "@forget-me-not/schema";
import type { TrialQuestion } from "../src/assist/questionTrial.ts";

/** What a model that finds every name and date would say. The rest is up to the rules. */
export function perfect(right: TrialQuestion): AskedReading {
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
