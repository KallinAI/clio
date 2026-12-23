import { withDetails } from "./details.ts";
import { wrongInDetails } from "./detailTrial.ts";
import type { FilledList } from "./filled.ts";
import { norm, words } from "./match.ts";
import { TAGS_THERE } from "./newListTrial.ts";
import type { NoteReading } from "./readNote.ts";

/**
 * Made-up notes that want something on a list that fills itself from a tag, or
 * only sound like it, with what is right to make of each. Such a thing is an entry
 * of its own with that tag, or the tag goes on what was told just before.
 * `model:try --filled` runs them.
 */

/** The lists that fill themselves. The usual ones for plain words (`PLAIN_LISTS`) are there too, "Gift ideas" among them. */
export const FILLED_LISTS: FilledList[] = [
  { name: "Gifts", tag: "gift" },
  { name: "Concerts", tag: "concert" },
  { name: "Wines we liked", tag: "wine" },
  { name: "Date nights", tag: "date night" },
  { name: "Car", tag: "car" },
];

interface RightEntry {
  words: string;
  /** The tag it has because of the list. */
  tag?: string;
  /** What it says for the details of that tag, written the way it is in detailTrial.ts. */
  says?: Record<string, string | string[]>;
}

export interface TrialFilled {
  text: string;
  /** All the entries it comes to, whatever their order. */
  entries: RightEntry[];
  /** What goes on a list you put things on: "Kite for Leo > Gift ideas". */
  lists: string[];
  /** The list it asks for, that fills itself. */
  made?: string;
}

const note = (text: string, entries: RightEntry[], lists: string[] = [], made?: string): TrialFilled => ({ text, entries, lists, ...(made ? { made } : {}) });
const told = (words: string): RightEntry => ({ words });
const logged = (words: string, tag: string, says: RightEntry["says"] = {}): RightEntry => ({ words, tag, says });
const gift = (words: string, what: string | string[], from?: string, to?: string): RightEntry =>
  logged(words, "gift", { "What it is": what, ...(from ? { From: from } : {}), ...(to ? { To: to } : {}) });
/** Nothing but what was written, with nothing on a list. */
const nothing = (text: string) => note(text, [told(text)]);

export const TRIAL_FILLED: TrialFilled[] = [
  note("add a blanket for Mom to my gifts list", [gift("A blanket for Mom", "blanket", "?me", "Mom")]),
  note("Dinner with Priya at Joe's. Add the scarf she gave me to my gifts list.", [told("Dinner with Priya at Joe's."), gift("The scarf she gave me", "scarf", "Priya", "me")]),
  note("Dinner with Priya at Joe's, and put the scarf she gave me on my gifts list", [told("Dinner with Priya at Joe's"), gift("The scarf she gave me", "scarf", "Priya", "me")]),
  note("Put Wilco at the Riviera on my concerts list", [logged("Wilco at the Riviera", "concert", { "Who played": "Wilco" })]),
  note("Gifts: a kite for Leo", [gift("A kite for Leo", "kite", "?me", "Leo")]),
  note("add a kite for Leo to my gifts", [gift("A kite for Leo", "kite", "?me", "Leo")]),
  note("Dana gave me a teapot. Put it on my gifts list.", [gift("Dana gave me a teapot.", "teapot", "Dana", "me")]),
  note("Dana gave me a teapot, add that to the gifts list please", [gift("Dana gave me a teapot", "teapot", "Dana", "me")]),
  note("Went to see Big Thief at the Salt Shed with Sam, put it on my concerts list", [logged("Went to see Big Thief at the Salt Shed with Sam", "concert", { "Who played": "Big Thief" })]),
  note("Wilco was so good tonight! That goes on my concerts list.", [logged("Wilco was so good tonight!", "concert", { "Who played": "Wilco" })]),
  note("Put tonight on our date nights list: dinner at Luna Rossa with Dana", [logged("dinner at Luna Rossa with Dana", "date night")]),
  note("Dinner at Luna Rossa with Dana. Add tonight to our date nights list", [logged("Dinner at Luna Rossa with Dana.", "date night")]),
  note("the Barolo Eric brought goes on the wine list", [logged("The Barolo Eric brought", "wine", { Bottle: "Barolo" })]),
  note("remind me to add the Malbec from Hannah to my list of wines we liked", [logged("The Malbec from Hannah", "wine", { Bottle: "Malbec|Malbec from Hannah" })]),
  // What they say about it stays with it, and what came after is the day.
  note("add a blanket for Mom to my gifts list because she's always cold", [gift("A blanket for Mom because she's always cold", "blanket", "?me", "Mom")]),
  note("Lunch with Dana at Lula, so good, put the candle she brought me on my gifts list, then a film with Sam", [told("Lunch with Dana at Lula, so good, a film with Sam"), gift("The candle she brought me", "candle", "Dana", "me")]),
  // Each with its own "for" is two gifts. A hat and a scarf for one person are one.
  note("add a blanket for Mom and a book for Dad to my gifts list", [gift("A blanket for Mom", "blanket", "?me", "Mom"), gift("A book for Dad", "book", "?me", "Dad")]),
  note("Gifts: a scarf for Dana, a kite for Leo and a cookbook for Priya", [gift("A scarf for Dana", "scarf", "?me", "Dana"), gift("A kite for Leo", "kite", "?me", "Leo"), gift("A cookbook for Priya", "cookbook", "?me", "Priya")]),
  note("Add a hat and a scarf for Mom to my gifts list", [gift("A hat and a scarf for Mom", ["hat", "scarf"], "?me", "Mom")]),
  // A list that things are put on comes first when that is what they call it.
  note("add a kite for Leo to my gift ideas", [], ["Kite for Leo > Gift ideas"]),
  note("add a telescope for Theo to the gift list", [], ["Telescope for Theo > Gift ideas"]),
  note("add milk to the grocery list", [], ["Milk > Groceries"]),
  // One they ask for in the same breath.
  note("Make a list of all my hikes and add the one at Devil's Lake with Marcus", [logged("The one at Devil's Lake with Marcus", "hike", { Trail: "Devil's Lake" })], [], "Hikes"),
  note("Start a list of our trips. Add the weekend in Galena to it.", [logged("The weekend in Galena", "travel")], [], "Trips"),
  // And nothing goes on a list here.
  nothing("My gifts list is getting long"),
  nothing("Take the blanket off my gifts list"),
  nothing("Looked at my gifts list with Dana"),
  nothing("Put the gifts in the car"),
  nothing("Put the scarf on the shelf"),
  nothing("The wine list at Luna Rossa was three pages"),
  nothing("I need to add oil to the car"),
];

/** Kept apart: written before the rules were, to see how they do on notes nobody tuned them for. */
export const UNSEEN_FILLED: TrialFilled[] = [
  note("put the candle from Hannah on the gifts list", [gift("The candle from Hannah", "candle", "Hannah", "?me")]),
  note("Lunch with Marcus at Pequod's. Also add the record he got me to my gifts list", [told("Lunch with Marcus at Pequod's."), gift("The record he got me", "record", "Marcus", "me")]),
  note("concerts: Japanese Breakfast at Thalia Hall", [logged("Japanese Breakfast at Thalia Hall", "concert", { "Who played": "Japanese Breakfast" })]),
  note("Stick the Chablis from Dana's party on my list of wines we liked", [logged("The Chablis from Dana's party", "wine", { Bottle: "Chablis|Chablis from Dana's party" })]),
  note("Theo loved the skateboard, put that on my gifts list", [logged("Theo loved the skateboard", "gift", { "What it is": "skateboard", To: "?Theo", From: "?me" })]),
  note("Can you add a puzzle for Nora and earrings for Mom to the gifts list?", [gift("A puzzle for Nora", "puzzle", "?me", "Nora"), gift("Earrings for Mom", "earrings", "?me", "Mom")]),
  note("Picnic at Montrose with Dana, that one goes on the date nights list", [logged("Picnic at Montrose with Dana", "date night")]),
  note("I need to put the watch Grandpa gave me on the gifts list", [gift("The watch Grandpa gave me", "watch", "Grandpa", "me")]),
  note("Cleaned the garage and threw out old boxes, put the lamp from Omar on my gifts list", [told("Cleaned the garage and threw out old boxes"), gift("The lamp from Omar", "lamp", "Omar", "?me")]),
  note("Add last night at the Empty Bottle to my concerts list, Ratboys were amazing", [logged("Last night at the Empty Bottle, Ratboys were amazing", "concert", { "Who played": "Ratboys" })]),
  note("Oil change at Midas this morning. Put it on the car list", [logged("Oil change at Midas this morning.", "car", { "What was done": "oil change" })]),
  note("gift ideas: a telescope for Theo", [], ["Telescope for Theo > Gift ideas"]),
  note("Add olive oil to the groceries and the Rioja from Tessa to the wine list", [logged("The Rioja from Tessa", "wine", { Bottle: "Rioja|Rioja from Tessa" })], ["Olive oil > Groceries"]),
  note("new list: workouts. Put this morning's run on it", [logged("This morning's run", "exercise")], [], "Workouts"),
  note("Movie night with Sam. Make a list of all my parties and put Leo's birthday on there", [told("Movie night with Sam."), logged("Leo's birthday", "party")], [], "Parties"),
  nothing("Went through my concerts list with Sam, so many good nights"),
  nothing("Crossed the scarf off my gifts list"),
  nothing("Dana asked what my favorite gift was and I had to think about it"),
];

const plain = (text: string) => words(text).join(" ");

/** What came out wrong of a note, with how many details there were to find. */
export function wrongInFilled({ parts, wishes, list }: NoteReading, { text, entries, lists, made }: TrialFilled): { wrong: string[]; facts: number; found: number; extra: number } {
  const wrong: string[] = [];
  const count = { facts: 0, found: 0, extra: 0 };
  const left = [...parts];
  for (const { words: its, tag, says } of entries) {
    const at = left.findIndex((part) => plain(part.words) === plain(its));
    const [part] = at < 0 ? [] : left.splice(at, 1);
    if (!part) wrong.push(`no entry "${its}"`);
    else if (tag && !part.tags.some((one) => norm(one) === norm(tag))) wrong.push(`"${its}" has no tag ${tag}`);
    const details = tag ? withDetails(tag, TAGS_THERE) : null;
    if (!details) continue;
    const result = wrongInDetails((part?.details ?? []).filter((one) => norm(one.tag) === norm(details.name)), { text, tag: details, right: says ?? {} });
    count.facts += result.facts;
    count.found += result.found;
    count.extra += result.extra;
    wrong.push(...result.wrong);
  }
  // "Lunch with Dana, a film with Sam" is one sentence for two entries, and only one of them has the words.
  wrong.push(...left.filter((part) => part.words !== "").map((part) => `an entry too many: "${part.words}"`));
  const put = wishes.map(({ name, list: on, called }) => `${plain(name)} > ${on ?? called ?? "?"}`);
  const wanted = lists.map((one) => one.split(" > ")).map(([name = "", on]) => `${plain(name)} > ${on}`);
  wrong.push(...wanted.filter((one) => !put.includes(one)).map((one) => `not on a list: ${one}`), ...put.filter((one) => !wanted.includes(one)).map((one) => `on a list: ${one}`));
  if (list?.name !== made || (made && !list?.tag)) wrong.push(list ? `made a list ${list.name}${list.tag ? "" : " to put things on"}` : `no list ${made}`);
  return { wrong, ...count };
}
