import { type CheckedReply, extractedList, wishExtraction } from "@forget-me-not/schema";
import { readAskedTag } from "../assist/askedTags.ts";
import { readDetails } from "../assist/details.ts";
import { TRIAL_DETAILS, UNSEEN_DETAILS, wrongInDetails } from "../assist/detailTrial.ts";
import { TRIAL_EACH, wrongInEach } from "../assist/eachTrial.ts";
import { FILLED_LISTS, TRIAL_FILLED, UNSEEN_FILLED, wrongInFilled } from "../assist/filledTrial.ts";
import { asksForList, checkList, listOfTagged, listRequest, withoutList } from "../assist/newLists.ts";
import { LISTS_THERE, TAGS_THERE, TRIAL_NEW_LISTS, UNSEEN_NEW_LISTS, wrongNewList } from "../assist/newListTrial.ts";
import { TRIAL_PHOTO_WORDS, UNSEEN_PHOTO_WORDS } from "../assist/photoTrial.ts";
import { AssistantProblem, createAssistant } from "../assist/provider.ts";
import { readQuestion } from "../assist/question.ts";
import { LIBRARY_LISTS, LIBRARY_QUESTIONS, TRIAL_LIBRARY, UNSEEN_WITH_LIBRARY } from "../assist/libraryTrial.ts";
import { TRIAL_LOG, TRIAL_QUESTIONS, TRIAL_TODAY, UNSEEN_ABOUT_LISTS, UNSEEN_QUESTIONS, wrongIn } from "../assist/questionTrial.ts";
import { TRIAL_LONG_NOTES, TRIAL_OTHER_DAYS, UNSEEN_LONG_NOTES, UNSEEN_OTHER_DAYS } from "../assist/noteTrial.ts";
import { TRIAL_RAMBLING, UNSEEN_RAMBLING } from "../assist/ramblingTrial.ts";
import { NOBODY_YET, TRIAL_WHO } from "../assist/whoTrial.ts";
import { readOldNote } from "../assist/oldNote.ts";
import { TRIAL_NAMES, TRIAL_OLD_NOTES, UNSEEN_OLD_NOTES, wrongInOldNote } from "../assist/oldNoteTrial.ts";
import { TRIAL_OLD_TAGS, UNSEEN_OLD_TAGS, wrongInOldTags } from "../assist/oldTagTrial.ts";
import { readDay } from "../assist/read.ts";
import { TRIAL_MIXED, UNSEEN_MIXED, wrongInMixed } from "../assist/mixedTrial.ts";
import { TRIAL_NAMED, UNSEEN_NAMED, wrongInNamed } from "../assist/namedTrial.ts";
import { readNote } from "../assist/readNote.ts";
import { TRIAL_DAYS as ALL_DAYS, type TrialDay } from "../assist/trial.ts";
import { TAG_LOG, TAGS_ASKED, TRIAL_TAG_QUESTIONS, UNSEEN_TAG_QUESTIONS, wrongInTagQuestion } from "../assist/tagQuestionTrial.ts";
import { OLDER_SETS, UNSEEN_OLDER_SETS } from "../assist/olderTrial.ts";
import { whichFit, whichTags } from "../assist/tagging.ts";
import { TRIAL_LONG_TAGS, TRIAL_MEANT_TAGS, TRIAL_TAGS, UNSEEN_LONG_TAGS, UNSEEN_MEANT_TAGS, UNSEEN_MEANT_WORDS, UNSEEN_TAGS, wrongInTags } from "../assist/tagTrial.ts";
import { type Told, whichTogether } from "../assist/together.ts";
import { TRIAL_TOGETHER, UNSEEN_TOGETHER, wrongInTogether } from "../assist/togetherTrial.ts";
import { TRIAL_TOWNS, UNSEEN_TOWNS, wrongInTowns } from "../assist/townTrial.ts";
import { checkWishes, linesThatAsk, wishRequest } from "../assist/wishes.ts";
import { dayOf, PLAIN_LISTS, TRIAL_LISTS, TRIAL_WISHES, UNSEEN_WISHES, wrongWishes } from "../assist/wishTrial.ts";
import { loadModelSettings } from "../env.ts";

/**
 * Tries a model on made-up days and counts what it got right. It sends what the
 * server would send, cleans the reply up the way the server would, and reads no
 * log and no database, so it is safe to run anywhere. The model comes from the
 * settings the server reads; a setting given as NAME=value replaces that one.
 *
 *   --times 4     every day four times, because a model does not answer the same way twice
 *   --at-once 4   that many at the same time, when the service can take it
 *   --only photos the days with this in their name ("photos|calendar" for either)
 *   --show        the whole of every reply
 *   --questions   questions about the log instead of days
 *   --lists       sentences that may ask for something on a list instead of days
 *   --new-lists   notes that may ask for a new list
 *   --filled      notes that want something on a list that fills itself from a tag
 *   --both        notes that say what happened and what goes on a list in one breath
 *   --notes       parts of old notes instead of days
 *   --long        notes of a whole paragraph instead of days
 *   --other-days  notes that speak of another day as well, a plan or a memory
 *   --rambling    long notes that drift off, and what their entries should be called
 *   --who         short notes, and nothing but who was there
 *   --named       notes, and everybody they name: who was there, who only comes up, and who is an author or an actor
 *   --old-photos  what somebody writes about old photos
 *   --towns       notes that speak of a town, and whether the writer was there that day
 *   --together    the notes of a day, and which of them are about the same thing
 *   --tags        notes, and what each gets tagged with
 *   --own-tags    the same with tags that somebody says the purpose of
 *   --older       entries from before some tags were there, and which of those belong on each
 *   --old-tags    parts of old notes, with the tags each gets and what it says for their details
 *   --details     notes that have a tag, and what each says for the details of it
 *   --each        notes that tell of several things with one tag, and what goes with which
 *   --tag-questions  questions about such details, and some that only sound like it
 *   --unseen      with one of those: the ones kept apart
 *   --library     the questions with a whole library in the log and questions about it, or the sentences with the lists that come with one
 */

const args = process.argv.slice(2);
const overrides: Record<string, string> = {};
const numbers = { "--times": 1, "--at-once": 1 };
let show = false;
type Other = "questions" | "lists" | "new-lists" | "filled" | "both" | "notes" | "long" | "other-days" | "rambling" | "who" | "named" | "old-photos" | "towns" | "together" | "tags" | "own-tags" | "older" | "old-tags" | "details" | "each" | "tag-questions";
const OTHERS: readonly string[] = ["--questions", "--lists", "--new-lists", "--filled", "--both", "--notes", "--long", "--other-days", "--rambling", "--who", "--named", "--old-photos", "--towns", "--together", "--tags", "--own-tags", "--older", "--old-tags", "--details", "--each", "--tag-questions"];
let instead: Other | null = null;
let unseen = false;
let library = false;
let only = "";
for (let index = 0; index < args.length; index++) {
  const arg = args[index] as string;
  const setting = /^([A-Z][A-Z0-9_]*)=(.*)$/.exec(arg);
  if (setting) overrides[setting[1] as string] = setting[2] as string;
  else if (arg === "--show") show = true;
  else if (OTHERS.includes(arg)) instead = arg.slice(2) as Other;
  else if (arg === "--unseen") unseen = true;
  else if (arg === "--library") library = true;
  else if (arg === "--only" && args[index + 1]) only = (args[++index] as string).toLowerCase();
  else if ((arg === "--times" || arg === "--at-once") && Number(args[index + 1]) >= 1) numbers[arg] = Math.floor(Number(args[++index]));
  else {
    console.error("Usage: model:try [--times N] [--at-once N] [--only TEXT] [--show] [--questions|--lists|--new-lists|--filled|--both|--notes|--long|--other-days|--rambling|--who|--named|--old-photos|--towns|--together|--tags|--own-tags|--older|--old-tags|--details|--each|--tag-questions] [--unseen] [--library] [MODEL_URL=... MODEL_NAME=...]");
    process.exit(2);
  }
}

const assistant = createAssistant(loadModelSettings({ ...process.env, ...overrides }));
if (!assistant) {
  console.error("No model is set up. Give ANTHROPIC_API_KEY, or MODEL_URL and MODEL_NAME.");
  process.exit(2);
}

const NOTES = {
  notes: { what: "parts of old notes", trial: TRIAL_OLD_NOTES, apart: UNSEEN_OLD_NOTES },
  long: { what: "long notes", trial: TRIAL_LONG_NOTES, apart: UNSEEN_LONG_NOTES },
  "other-days": { what: "notes about other days too", trial: TRIAL_OTHER_DAYS, apart: UNSEEN_OTHER_DAYS },
  rambling: { what: "notes that drift off", trial: TRIAL_RAMBLING, apart: UNSEEN_RAMBLING },
  who: { what: "short notes and who was there", trial: TRIAL_WHO, apart: [] },
};
if (instead === "notes" || instead === "long" || instead === "other-days" || instead === "rambling" || instead === "who") {
  let [facts, right, asked] = [0, 0, 0];
  const { what, trial, apart } = NOTES[instead];
  await tryEach(unseen ? apart : trial, what, (each) => each.text.replaceAll("\n", " / "), async (each) => {
    const got = await readOldNote(assistant!, { date: each.date, text: each.text }, instead === "who" ? NOBODY_YET : TRIAL_NAMES);
    // Where only people count, whoever the assistant has to ask you about ("Did you see Teo?") was found.
    const people = got.entries.map((entry) => ({ ...entry, links: entry.links.filter(({ role }) => role === "with").map((link) => ({ ...link, detail: { ...link.detail, medium: link.detail.medium ?? ("in_person" as const) } })) }));
    const result = wrongInOldNote(instead === "who" ? { entries: people } : got, each);
    [facts, right, asked] = [facts + result.facts, right + result.right, asked + result.asked];
    return { got: got.entries, wrong: result.wrong };
  });
  const withQuestion = asked > 0 ? `, ${asked} of those with a question about how you were with somebody` : "";
  console.log(`Of ${instead === "who" ? "the people" : "who, where and what was"} in them, ${right} of ${facts} came out right (${Math.round((100 * right) / Math.max(facts, 1))}%)${withQuestion}.`);
  process.exit(0);
}
if (instead === "old-photos") {
  let [facts, right] = [0, 0];
  await tryEach(unseen ? UNSEEN_PHOTO_WORDS : TRIAL_PHOTO_WORDS, "words about old photos", (each) => each.text, async (each) => {
    const { parts } = await readNote(assistant!, { date: each.date, text: each.text, aboutPhotos: true }, { ...TRIAL_NAMES, lists: [], inUse: [] });
    // However much there is to tell, it is one entry with the photos.
    const got = { title: null, body: each.text, tags: [], links: parts.flatMap((part) => part.links) };
    const result = wrongInOldNote({ entries: [got] } as unknown as Parameters<typeof wrongInOldNote>[0], each);
    [facts, right] = [facts + result.facts, right + result.right];
    return { got: parts, wrong: result.wrong };
  });
  console.log(`Of who, where and what was in them, ${right} of ${facts} came out right (${Math.round((100 * right) / Math.max(facts, 1))}%).`);
  process.exit(0);
}
if (instead === "named") {
  let [named, found] = [0, 0];
  await tryEach(unseen ? UNSEEN_NAMED : TRIAL_NAMED, "notes and everybody they name", (each) => each.text, async (each) => {
    const { parts } = await readNote(assistant!, { date: "2026-12-10", text: each.text }, { ...NOBODY_YET, lists: [], inUse: [] });
    const links = parts.flatMap((part) => part.links);
    const result = wrongInNamed(links, each);
    [named, found] = [named + result.named, found + result.found];
    return { got: links.filter(({ kind }) => kind === "person"), wrong: result.wrong };
  });
  console.log(`${found} of the ${named} people they name are on their entries.`);
  process.exit(0);
}
if (instead === "towns") {
  await tryEach(unseen ? UNSEEN_TOWNS : TRIAL_TOWNS, "notes that speak of a town", (each) => each.text.replaceAll("\n", " / ").slice(0, 160), async (each) => {
    const got = await readOldNote(assistant!, { date: "2026-12-10", text: each.text }, TRIAL_NAMES);
    return { got: got.entries, wrong: wrongInTowns(got, each) };
  });
  process.exit(0);
}
if (instead === "together") {
  let [pairs, found, joined, asked] = [0, 0, 0, 0];
  await tryEach(unseen ? UNSEEN_TOGETHER : TRIAL_TOGETHER, "days of notes", (each) => each.notes.map(([at, text]) => [at, text].filter(Boolean).join(" ")).join(" / "), async (each) => {
    // Each note is read by itself first, as when it arrives.
    const told: Told[] = [];
    for (const [index, [at, text]] of each.notes.entries()) {
      const { parts } = await readNote(assistant!, { date: "2026-12-10", text }, { ...TRIAL_NAMES, lists: [], inUse: [] });
      told.push(...parts.map(({ title, body, links }) => ({ at, words: [title, body].filter(Boolean).join("\n"), links: links.map(({ role, name, detail }) => ({ role, name, medium: detail.medium })), noteIds: [String(index)] })));
    }
    const got = await whichTogether(assistant!, told);
    const noteOf = (at: number) => Number(told[at]?.noteIds[0]);
    const wrong = wrongInTogether(got.groups.map((group) => group.map(noteOf)), each);
    [pairs, found, joined, asked] = [pairs + wrong.pairs, found + wrong.pairs - wrong.apart.length, joined + wrong.joined.length, asked + got.unsure.length];
    const say = (what: string, some: [number, number][]) => some.map(([a, b]) => `${what} ${a + 1} and ${b + 1}`);
    return { got, wrong: [...say("not joined:", wrong.apart), ...say("joined wrongly:", wrong.joined)] };
  });
  console.log(`${found} of ${pairs} pairs that belong together were joined, ${joined} were joined wrongly, and ${asked} would be asked about.`);
  process.exit(0);
}
if (instead === "older") {
  const [wanted, found, extra] = [new Map<string, number>(), new Map<string, number>(), new Map<string, number>()];
  const count = (all: Map<string, number>, name: string) => all.set(name, (all.get(name) ?? 0) + 1);
  const sets = unseen ? UNSEEN_OLDER_SETS : OLDER_SETS;
  await tryEach(sets.flatMap(({ entries, ...its }) => entries.map((each) => ({ ...each, ...its }))), "older entries", (each) => each.text, async (each) => {
    const got = await whichFit(assistant!, each.text, each.tags.map(({ name }) => name), each.tags, { isTitled: each.isTitled });
    const wrong = wrongInTags(got, each);
    for (const name of each.right) if (!name.startsWith("?")) count(wanted, name);
    for (const name of got) if (each.right.includes(name)) count(found, name);
    for (const name of wrong.extra) count(extra, name);
    return { got, wrong: [...wrong.missed.map((tag) => `missed: ${tag}`), ...wrong.extra.map((tag) => `one too many: ${tag}`)] };
  });
  for (const { name } of sets.flatMap(({ tags }) => tags)) console.log(`${name}: ${found.get(name) ?? 0} of ${wanted.get(name) ?? 0} found, ${extra.get(name) ?? 0} offered that do not belong`);
  process.exit(0);
}
if (instead === "tags" || instead === "own-tags") {
  let [wanted, found, extra] = [0, 0, 0];
  const usual = unseen ? [...UNSEEN_TAGS, ...UNSEEN_LONG_TAGS] : [...TRIAL_TAGS, ...TRIAL_LONG_TAGS];
  await tryEach(instead === "tags" ? usual : unseen ? [...UNSEEN_MEANT_TAGS, ...UNSEEN_MEANT_WORDS] : TRIAL_MEANT_TAGS, "notes to tag", (each) => each.text, async (each) => {
    const { own = {}, about = {} } = each;
    const names = [...new Set([...Object.keys(own), ...Object.keys(about)])];
    const got = await whichTags(assistant!, each.text, names.map((name) => ({ name, about: about[name] ?? null, before: own[name] ? [own[name]] : [] })));
    const wrong = wrongInTags(got.map(({ tag }) => tag), each);
    const needed = each.right.filter((name) => !name.startsWith("?")).length;
    [wanted, found, extra] = [wanted + needed, found + needed - wrong.missed.length, extra + wrong.extra.length];
    return { got, wrong: [...wrong.missed.map((tag) => `missed: ${tag}`), ...wrong.extra.map((tag) => `one too many: ${tag} (${got.find((one) => one.tag === tag)?.words})`)] };
  });
  console.log(`${found} of ${wanted} tags were found, and ${extra} were put on that do not belong.`);
  process.exit(0);
}
if (instead === "old-tags") {
  const [tags, details] = [[0, 0, 0], [0, 0, 0]] as [number[], number[]];
  await tryEach(unseen ? UNSEEN_OLD_TAGS : TRIAL_OLD_TAGS, "parts of old notes to tag", (each) => each.text.replaceAll("\n", " / "), async (each) => {
    const got = await readOldNote(assistant!, { date: "2019", text: each.text }, { people: [], places: [], tags: [], inUse: [] });
    const result = wrongInOldTags(got, each);
    result.tags.forEach((count, at) => (tags[at] = (tags[at] ?? 0) + count));
    result.details.forEach((count, at) => (details[at] = (details[at] ?? 0) + count));
    return { got: got.entries, wrong: result.wrong };
  });
  console.log(`${tags[0]} of ${tags[1]} tags were found, and ${tags[2]} were put on that do not belong. Of what they say for their details, ${details[0]} of ${details[1]} were found, with ${details[2]} that they do not say.`);
  process.exit(0);
}
if (instead === "tag-questions") {
  await tryEach(unseen ? UNSEEN_TAG_QUESTIONS : TRIAL_TAG_QUESTIONS, "questions about the details of a tag", (each) => each.question, async (each) => {
    const reading = await readQuestion(assistant!, { question: each.question, today: TRIAL_TODAY, log: TAG_LOG, lists: TRIAL_LISTS });
    const got = await readAskedTag(assistant!, each.question, TAGS_ASKED, reading);
    return { got, wrong: wrongInTagQuestion(got, each, TRIAL_TODAY) };
  });
  process.exit(0);
}
if (instead === "details") {
  let [facts, found, extra] = [0, 0, 0];
  await tryEach(unseen ? UNSEEN_DETAILS : TRIAL_DETAILS, "notes with a tag that has details", (each) => each.text, async (each) => {
    const got = await readDetails(assistant!, each.text, each.tag);
    const result = wrongInDetails(got, each);
    [facts, found, extra] = [facts + result.facts, found + result.found, extra + result.extra];
    return { got: got.map(({ detail, words }) => `${detail}: ${words}`), wrong: result.wrong };
  });
  console.log(`${found} of ${facts} details were found, and ${extra} were filled in that the note does not say.`);
  process.exit(0);
}
if (instead === "each") {
  let [things, found, whole, extra] = [0, 0, 0, 0];
  await tryEach(TRIAL_EACH, "notes that tell of several things with one tag", (each) => each.text, async (each) => {
    const got = await readDetails(assistant!, each.text, each.tag);
    const result = wrongInEach(got, each);
    [things, found, whole, extra] = [things + result.things, found + result.found, whole + result.whole, extra + result.extra];
    return { got: got.map(({ detail, words, set = 0 }) => `${set} ${detail}: ${words}`), wrong: result.wrong };
  });
  console.log(`${found} of ${things} things were found, ${whole} of them with all that goes with them and nothing else, and ${extra} were made up.`);
  process.exit(0);
}
if (instead === "filled") {
  let [facts, found, extra] = [0, 0, 0];
  await tryEach(unseen ? UNSEEN_FILLED : TRIAL_FILLED, "notes about lists that fill themselves", (each) => each.text, async (each) => {
    const got = await readNote(assistant!, { date: "2026-12-10", text: each.text }, { ...TRIAL_NAMES, lists: PLAIN_LISTS, filled: FILLED_LISTS, inUse: TAGS_THERE });
    const result = wrongInFilled(got, each);
    [facts, found, extra] = [facts + result.facts, found + result.found, extra + result.extra];
    return { got, wrong: result.wrong };
  });
  console.log(`${found} of ${facts} details were found, and ${extra} were filled in that the note does not say.`);
  process.exit(0);
}
if (instead === "both") {
  let [facts, right] = [0, 0];
  await tryEach(unseen ? UNSEEN_MIXED : TRIAL_MIXED, "notes about the day and a list", (each) => each.text, async (each) => {
    const got = await readNote(assistant!, { date: "2026-12-10", text: each.text }, { ...TRIAL_NAMES, lists: PLAIN_LISTS, inUse: [] });
    const result = wrongInMixed(got, each);
    [facts, right] = [facts + result.facts, right + result.right];
    return { got, wrong: result.wrong };
  });
  console.log(`Of who, where, what and what goes on a list, ${right} of ${facts} came out right (${Math.round((100 * right) / Math.max(facts, 1))}%).`);
  process.exit(0);
}
if (instead === "new-lists") {
  await tryEach(unseen ? UNSEEN_NEW_LISTS : TRIAL_NEW_LISTS, "notes that may ask for a new list", (each) => each.told, async (each) => {
    const asks = asksForList(each.told, LISTS_THERE);
    const tagged = asks && listOfTagged(asks, TAGS_THERE);
    const found = asks && !tagged ? extractedList.parse((await assistant!.extract(listRequest(asks))).value) : null;
    const list = tagged?.list ?? (asks && found ? checkList(found, asks) : null);
    const rest = asks && list ? withoutList(asks, each.told, list) : each.told;
    return { got: { found, list, rest }, wrong: wrongNewList(list, rest, each) };
  });
  process.exit(0);
}
const lists = library ? LIBRARY_LISTS : TRIAL_LISTS;
if (instead === "lists") {
  await tryEach(unseen ? UNSEEN_WISHES : TRIAL_WISHES, "sentences", (each) => each.told, async (each) => {
    const material = dayOf(each.told, each.lists ?? lists);
    const lines = linesThatAsk(material);
    const found = lines.length > 0 ? wishExtraction.parse((await assistant!.extract(wishRequest(lines, material.lists))).value).items : [];
    const wishes = checkWishes(found, lines, material);
    return { got: { asked: lines.map(({ text }) => text), found, wishes }, wrong: wrongWishes(wishes, each) };
  });
  process.exit(0);
}
if (instead === "questions" || unseen || library) {
  const about = unseen ? [...(library ? UNSEEN_WITH_LIBRARY : []), ...UNSEEN_QUESTIONS, ...UNSEEN_ABOUT_LISTS] : [...(library ? LIBRARY_QUESTIONS : []), ...TRIAL_QUESTIONS];
  const log = library ? [...TRIAL_LOG, ...TRIAL_LIBRARY] : TRIAL_LOG;
  await tryEach(about, "questions", (each) => each.question, async (each) => {
    const got = await readQuestion(assistant!, { question: each.question, today: TRIAL_TODAY, log, lists });
    return { got, wrong: wrongIn(got, each) };
  });
  process.exit(0);
}

/** Puts every one of them to the model as often as wanted, and says what came out wrong. */
async function tryEach<T>(list: readonly T[], what: string, textOf: (each: T) => string, read: (each: T) => Promise<{ got: unknown; wrong: string[] }>): Promise<void> {
  const wanted = list.filter((each) => only.split("|").some((part) => textOf(each).toLowerCase().includes(part)));
  const runs = numbers["--times"];
  console.log(`Trying ${assistant!.model} (${assistant!.provider}) on ${wanted.length} made-up ${what}, ${runs === 1 ? "once" : `${runs} times`} each.\n`);
  let right = 0;
  const seconds: number[] = [];
  for (const each of wanted) {
    for (let run = 0; run < runs; run++) {
      const started = Date.now();
      try {
        const { got, wrong } = await read(each);
        if (wrong.length === 0) right++;
        else console.log(`${textOf(each)}\n    ${wrong.join(", ")}`);
        if (show) console.log(`${textOf(each)}\n    ${JSON.stringify(got)}`);
      } catch (error) {
        console.log(`${textOf(each)}\n    no usable reply: ${error instanceof AssistantProblem ? `${error.message} (${error.detail})` : String(error)}`);
      }
      seconds.push((Date.now() - started) / 1000);
    }
  }
  seconds.sort((a, b) => a - b);
  const all = wanted.length * runs;
  console.log(`\n${assistant!.model}: ${right} of ${all} read right (${Math.round((100 * right) / Math.max(all, 1))}%), usually in ${(seconds[Math.floor(seconds.length / 2)] ?? 0).toFixed(1)} s, the slowest ${(seconds.at(-1) ?? 0).toFixed(1)} s.`);
}

const TRIAL_DAYS = ALL_DAYS.filter((trial) => only.split("|").some((part) => trial.name.toLowerCase().includes(part)));
if (TRIAL_DAYS.length === 0) {
  console.error(`No made-up day has "${only}" in its name.`);
  process.exit(2);
}

interface Outcome {
  seconds: number;
  reply: CheckedReply | null;
  problem: string | null;
}

async function ask(trial: TrialDay): Promise<Outcome> {
  const started = Date.now();
  const seconds = () => (Date.now() - started) / 1000;
  try {
    const { reply } = await readDay(assistant!, trial.material);
    return { seconds: seconds(), reply, problem: null };
  } catch (error) {
    const why = error instanceof AssistantProblem ? `${error.message} (${error.detail ?? "no detail"})` : String(error);
    return { seconds: seconds(), reply: null, problem: why };
  }
}

function describe(reply: CheckedReply): string[] {
  const lines = reply.entries.flatMap((entry) => {
    const links = entry.links.map((link) => {
      const details = [link.medium, link.kind, link.workMedium, link.progress, link.reaction, link.season === null ? null : `season ${link.season}`, link.episodes ? `episodes ${link.episodes}` : null];
      const said = details.filter(Boolean).join(", ");
      return `${link.role} ${link.name}${said ? ` [${said}]` : ""}`;
    });
    const tags = entry.tags.map((tag) => ` #${tag}`).join("");
    const photos = entry.photos.length > 0 ? ` [photos ${entry.photos.join(", ")}]` : "";
    const events = entry.events?.length ? ` [event ${entry.events.join(", ")}]` : "";
    return [`- ${entry.title}${links.length > 0 ? ` (${links.join("; ")})` : ""}${tags}${photos}${events}`, ...(show && entry.body ? [`    ${entry.body.replace(/\s+/g, " ")}`] : [])];
  });
  const wishes = (reply.wishes ?? []).map((wish) => `* ${wish.name} on ${wish.list ?? "no list"}${wish.suggestedBy ? `, from ${wish.suggestedBy}` : ""}`);
  return [...lines, ...wishes, ...reply.questions.map((question) => `? ${question.text}${question.choices.length > 0 ? ` (${question.choices.join(" / ")})` : ""}`)];
}

const { "--times": times, "--at-once": atOnce } = numbers;
console.log(`Trying ${assistant.model} (${assistant.provider}) on ${TRIAL_DAYS.length} made-up days, ${times === 1 ? "once" : `${times} times`} each.\n`);

const jobs = TRIAL_DAYS.flatMap((trial, day) => Array.from({ length: times }, () => ({ trial, day })));
const outcomes: Outcome[][] = TRIAL_DAYS.map(() => []);
let next = 0;
await Promise.all(
  Array.from({ length: Math.min(atOnce, jobs.length) }, async () => {
    for (let job = jobs[next++]; job; job = jobs[next++]) outcomes[job.day]?.push(await ask(job.trial));
  }),
);

let right = 0;
let total = 0;
let unusable = 0;
TRIAL_DAYS.forEach((trial, day) => {
  const runs = outcomes[day] ?? [];
  const counts = trial.checks.map((check) => runs.filter((run) => run.reply && check.holds(run.reply)).length);
  const got = counts.reduce((sum, count) => sum + count, 0);
  right += got;
  total += trial.checks.length * runs.length;
  unusable += runs.filter((run) => !run.reply).length;
  console.log(`${trial.name}: ${got} of ${trial.checks.length * runs.length}`);
  trial.checks.forEach((check, index) => {
    if ((counts[index] ?? 0) < runs.length) console.log(`  missed${times > 1 ? ` ${runs.length - (counts[index] ?? 0)} of ${runs.length} times` : ""}: ${check.what}`);
  });
  for (const run of runs) if (run.problem) console.log(`  no usable reply after ${run.seconds.toFixed(0)} s: ${run.problem}`);
  // With several runs, one that went wrong says more than all of them.
  const telling = show ? runs : [runs.find((run) => run.reply && trial.checks.some((check) => !check.holds(run.reply as CheckedReply))) ?? runs.find((run) => run.reply)];
  for (const run of telling) if (run?.reply) for (const line of describe(run.reply)) console.log(`    ${line}`);
});

const seconds = outcomes.flat().filter((run) => run.reply).map((run) => run.seconds).sort((a, b) => a - b);
console.log(`\n${assistant.model}: ${right} of ${total} right (${Math.round((100 * right) / Math.max(total, 1))}%), ${unusable} of ${jobs.length} replies not usable.`);
if (seconds.length > 0) console.log(`A day usually took ${(seconds[Math.floor(seconds.length / 2)] ?? 0).toFixed(1)} s, the slowest ${(seconds.at(-1) ?? 0).toFixed(1)} s${atOnce > 1 ? `, with ${atOnce} at once` : ""}.`);
