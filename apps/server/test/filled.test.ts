import { describe, expect, it } from "vitest";
import { TRIAL_DETAILS, UNSEEN_DETAILS } from "../src/assist/detailTrial.ts";
import { forTheLog, withoutLogged } from "../src/assist/filled.ts";
import { FILLED_LISTS, TRIAL_FILLED, type TrialFilled, UNSEEN_FILLED } from "../src/assist/filledTrial.ts";
import { words } from "../src/assist/match.ts";
import { TRIAL_MIXED, UNSEEN_MIXED } from "../src/assist/mixedTrial.ts";
import { asksForList, listOfTagged, withoutList } from "../src/assist/newLists.ts";
import { LISTS_THERE, TAGS_THERE, TRIAL_NEW_LISTS, UNSEEN_NEW_LISTS } from "../src/assist/newListTrial.ts";
import { TRIAL_LONG_NOTES, TRIAL_OTHER_DAYS, UNSEEN_LONG_NOTES, UNSEEN_OTHER_DAYS } from "../src/assist/noteTrial.ts";
import { TRIAL_LONG_TAGS, TRIAL_TAGS, UNSEEN_LONG_TAGS, UNSEEN_TAGS } from "../src/assist/tagTrial.ts";
import { oneListEach } from "../src/assist/wishes.ts";
import { PLAIN_LISTS, TRIAL_WISHES, UNSEEN_WISHES } from "../src/assist/wishTrial.ts";

/** Lists that fill themselves from a tag, spoken of in a note: what the rules make of the words. No model has a say in it. */

const plain = (text: string) => words(text).join(" ");
const wanted = (text: string) => forTheLog(text, PLAIN_LISTS, FILLED_LISTS);

/** What gets a tag, and what is left of the note. */
function read({ text: told }: TrialFilled) {
  const text = oneListEach(told, [...PLAIN_LISTS, ...FILLED_LISTS.map(({ name }) => ({ name, ranked: false, ticksOff: false, suggests: null }))]);
  const logged = wanted(text);
  let rest = withoutLogged(text, logged);
  const asks = asksForList(rest, LISTS_THERE);
  const tagged = asks && listOfTagged(asks, TAGS_THERE);
  for (const sentence of tagged?.after ?? []) rest = rest.replace(sentence, "").trim();
  if (asks && tagged) rest = withoutList(asks, rest, tagged.list);
  const its = logged.flatMap(({ things, before, tag }) => [...things.map((thing) => ({ words: plain(thing.words), tag })), ...(before ? [{ words: plain(before), tag }] : [])]);
  return { tagged: [...its, ...(tagged?.things ?? []).map((thing) => ({ words: plain(thing.words), tag: tagged?.list.tag }))], made: tagged?.list.name, rest: plain(rest), before: logged.flatMap(({ before }) => (before ? [plain(before)] : [])) };
}

describe("what a note wants on a list that fills itself", () => {
  it("is right about every made-up one", () => {
    for (const each of [...TRIAL_FILLED, ...UNSEEN_FILLED]) {
      const got = read(each);
      const right = each.entries.flatMap(({ words: its, tag }) => (tag ? [{ words: plain(its), tag }] : []));
      expect(got.tagged, each.text).toHaveLength(right.length);
      expect(got.tagged, each.text).toEqual(expect.arrayContaining(right));
      expect(got.made, each.text).toBe(each.made);
      // What is an entry already keeps its place among the rest of the day.
      const left = each.entries.filter(({ words: its, tag }) => !tag || got.before.includes(plain(its))).map(({ words: its }) => plain(its));
      if (each.lists.length === 0) expect(got.rest, each.text).toBe(left.join(" "));
    }
  });

  it("is nothing in notes about something else", () => {
    const others = [
      ...[...TRIAL_WISHES, ...UNSEEN_WISHES].map(({ told }) => told),
      ...[...TRIAL_LONG_NOTES, ...UNSEEN_LONG_NOTES, ...TRIAL_OTHER_DAYS, ...UNSEEN_OTHER_DAYS, ...TRIAL_TAGS, ...UNSEEN_TAGS, ...TRIAL_LONG_TAGS, ...UNSEEN_LONG_TAGS].map(({ text }) => text),
      ...[...TRIAL_DETAILS, ...UNSEEN_DETAILS, ...TRIAL_MIXED, ...UNSEEN_MIXED].map(({ text }) => text),
    ];
    expect(others.length).toBeGreaterThan(400);
    for (const text of others) expect(wanted(text), text).toEqual([]);
  });

  it("is nothing when there is no such list", () => {
    expect(forTheLog("add a blanket for Mom to my gifts list", PLAIN_LISTS, [])).toEqual([]);
    expect(forTheLog("add a blanket for Mom to my gifts list", PLAIN_LISTS, FILLED_LISTS.filter(({ tag }) => tag !== "gift"))).toEqual([]);
  });

  it("comes with what was told before only when it points back to that", () => {
    const [scarf] = wanted("Dinner with Priya at Joe's, and put the scarf she gave me on my gifts list");
    expect(scarf).toMatchObject({ day: "Dinner with Priya at Joe's", things: [{ words: "The scarf she gave me", said: "Dinner with Priya at Joe's. The scarf she gave me." }] });
    const [blanket] = wanted("Dinner with Priya at Joe's. Add a blanket for Mom to my gifts list");
    expect(blanket).toMatchObject({ day: "", things: [{ words: "A blanket for Mom", said: "A blanket for Mom" }] });
  });

  it("is not lost when there is nothing it could mean", () => {
    expect(wanted("Put it on my gifts list")).toEqual([]);
    expect(withoutLogged("Put  it on my gifts list", [])).toBe("Put  it on my gifts list");
  });
});

describe("a list of what is in the log already", () => {
  it("is known from one that things are put on", () => {
    for (const { told, list } of [...TRIAL_NEW_LISTS, ...UNSEEN_NEW_LISTS]) {
      const asks = asksForList(told, LISTS_THERE);
      const its = asks && listOfTagged(asks, TAGS_THERE);
      expect(its?.list.tag, told).toBe(list?.tag);
      if (its) expect(its, told).toMatchObject({ list: { name: list?.name[0], outright: !list?.ask, ranked: false, ticksOff: false, items: [] }, things: [], after: [] });
    }
  });

  it("goes by the tag the way it is spelled in the log", () => {
    const asks = asksForList("Make a list of all my gifts", []);
    expect(asks && listOfTagged(asks, [{ name: "Gift", before: [] }])?.list).toMatchObject({ name: "Gifts", tag: "Gift" });
    expect(asks && listOfTagged(asks, [])?.list).toMatchObject({ name: "Gifts", tag: "gift" });
  });

  it("leaves what is only thought of to the day", () => {
    const asks = asksForList("We should make a list of all our trips and add the weekend in Galena", []);
    expect(asks && listOfTagged(asks, [])).toMatchObject({ list: { name: "Trips", tag: "travel", outright: false }, things: [] });
  });
});
