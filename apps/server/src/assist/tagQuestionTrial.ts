import { alike, type AskedOfTag, type TagToAsk } from "./askedTags.ts";
import { words } from "./match.ts";
import { TRIAL_LOG } from "./questionTrial.ts";
import type { NamedInLog } from "./question.ts";

/**
 * Made-up questions about what tags say more about, such as "Who gave me the
 * teapot?", each with what should be looked for. Some only sound like it and
 * are about something else. `model:try --tag-questions` runs them and counts.
 * The right readings were written down before any model saw them.
 */

/** In the log besides what every made-up question has there. */
export const TAG_LOG: NamedInLog[] = [
  ...TRIAL_LOG,
  ...["Mom", "Dad", "Theo Brandt", "Omar Haddad", "Marcus Lee"].map((name): NamedInLog => ({ kind: "person", name, aliases: [] })),
  ...["Devil's Lake", "Binny's", "Starved Rock"].map((name): NamedInLog => ({ kind: "place", name, aliases: [] })),
  { kind: "work", name: "Stoner", aliases: [], medium: "book" },
];

const saying = (said: Record<string, string[]>) => Object.entries(said).flatMap(([detail, its]) => its.map((one) => ({ detail, words: one })));

const USUAL = {
  gift: {
    name: "gift",
    details: [{ name: "What it is", kind: "words" }, { name: "From", kind: "person" }, { name: "To", kind: "person" }, { name: "Occasion", kind: "words" }],
    said: saying({ "What it is": ["teapot", "blue scarf", "kite", "wool blanket", "record player", "cookbook"], From: ["me", "sister"], To: ["me"], Occasion: ["Christmas", "birthday"] }),
  },
  car: { name: "car", details: [{ name: "What was done", kind: "words" }, { name: "Cost", kind: "words" }], said: saying({ "What was done": ["oil change", "brake pads", "new tires", "inspection"], Cost: ["$60", "$480"] }) },
  concert: { name: "concert", details: [{ name: "Who played", kind: "words" }, { name: "Seats", kind: "words" }], said: saying({ "Who played": ["Big Thief", "The National"], Seats: ["section 112", "row F"] }) },
} satisfies Record<string, TagToAsk>;

/** The tags with details in the made-up log. */
export const TAGS_ASKED: TagToAsk[] = [
  USUAL.gift,
  USUAL.car,
  USUAL.concert,
  { name: "hike", details: [{ name: "Where", kind: "place" }, { name: "Miles", kind: "words" }, { name: "With", kind: "person" }], said: saying({ Where: ["Devil's Lake"], Miles: ["6", "four and a half"] }) },
  { name: "vet", about: "taking our animals to the vet", details: [{ name: "Who", kind: "words" }, { name: "What for", kind: "words" }, { name: "Cost", kind: "words" }], said: saying({ Who: ["Biscuit", "Pickle"], "What for": ["shots", "a limp"], Cost: ["$180"] }) },
  { name: "wine", about: "wine we had and want to find again", details: [{ name: "Which one", kind: "words" }, { name: "Shop", kind: "place" }, { name: "Price", kind: "words" }], said: saying({ "Which one": ["Barolo", "Vinho Verde"], Shop: ["Binny's"], Price: ["$18"] }) },
  { name: "haircut", details: [{ name: "Who cut it", kind: "person" }, { name: "Price", kind: "words" }], said: saying({ Price: ["$45", "$50"] }) },
  { name: "book club", about: "our book club evenings", details: [{ name: "Which book", kind: "work" }, { name: "Host", kind: "person" }], said: saying({ "Which book": ["Stoner"] }) },
  { name: "sourdough", about: "loaves I baked, and how they came out", details: [{ name: "Flour", kind: "words" }, { name: "How it came out", kind: "words" }], said: saying({ Flour: ["rye", "whole wheat"], "How it came out": ["flat and sour", "best one so far"] }) },
  { name: "lent", about: "things I lent to somebody", details: [{ name: "What", kind: "words" }, { name: "To whom", kind: "person" }], said: saying({ What: ["drill", "ladder", "tent"] }) },
];

/** A question with what should come of it. */
export interface TrialTagQuestion {
  question: string;
  /** Null when it is about none of these tags. */
  tag: string | null;
  /** What it says for the details, in its own words, and "me" for whoever asks. With "?" in front it may be left out. */
  known?: Record<string, string>;
  /** The detail that is the answer. Several mean that any of them is right, and null that it is after the entries themselves. */
  wanted?: (string | null)[];
  /** What is left to look for. When no entry says it, that is told and it is left out. */
  words?: string[];
  /** Only the latest one, or the first. */
  only?: "last" | "first";
  count?: boolean;
  span?: [from: string, to: string | null];
}

const about = (question: string, tag: string, known: Record<string, string>, wanted: (string | null)[], more: Partial<TrialTagQuestion> = {}): TrialTagQuestion => ({ question, tag, known, wanted, ...more });
const other = (question: string): TrialTagQuestion => ({ question, tag: null });

export const TRIAL_TAG_QUESTIONS: TrialTagQuestion[] = [
  about("What did I give Mom last year?", "gift", { From: "me", To: "Mom" }, ["What it is"], { span: ["2025-01-01", "2025-12-31"] }),
  about("What did Dana give me for my birthday?", "gift", { From: "Dana", To: "me", Occasion: "birthday" }, ["What it is"]),
  about("who gave me the teapot", "gift", { "What it is": "teapot", To: "me" }, ["From"]),
  about("Who did I give the blue scarf to?", "gift", { "What it is": "blue scarf", From: "me" }, ["To"]),
  about("What did I get for Christmas?", "gift", { To: "me", Occasion: "Christmas" }, ["What it is"]),
  about("What did I get Theo for Christmas last year?", "gift", { From: "me", To: "Theo", Occasion: "Christmas" }, ["What it is"], { span: ["2025-01-01", "2025-12-31"] }),
  about("What did we give Dad last Christmas?", "gift", { From: "us", To: "Dad", Occasion: "Christmas" }, ["What it is"], { span: ["2025-09-26", "2026-01-24"] }),
  about("When did I give Theo the kite?", "gift", { "What it is": "kite", From: "me", To: "Theo" }, [null]),
  about("How many presents did I get this year?", "gift", { To: "me" }, [null, "What it is"], { count: true, span: ["2026-01-01", null] }),
  about("Did I ever give Priya a book?", "gift", { "What it is": "book", From: "me", To: "Priya" }, [null, "What it is"]),
  about("What have we given Omar so far?", "gift", { From: "us", To: "Omar" }, ["What it is"]),
  about("What was the record player for?", "gift", { "What it is": "record player" }, ["Occasion"]),
  about("presents from Grandma", "gift", { From: "Grandma" }, [null, "What it is"]),
  about("What did Sam get for his birthday?", "gift", { To: "Sam", Occasion: "birthday" }, ["What it is"]),
  about("How much was the last oil change?", "car", { "What was done": "oil change" }, ["Cost"], { only: "last" }),
  about("When did I last have the brakes done?", "car", { "What was done": "brakes" }, [null], { only: "last" }),
  about("How much did I spend on the car this year?", "car", {}, ["Cost"], { span: ["2026-01-01", null] }),
  about("What did the mechanic do in October?", "car", {}, ["What was done"], { span: ["2026-10-01", "2026-10-31"] }),
  about("Who played at the last concert I went to?", "concert", {}, ["Who played"], { only: "last" }),
  about("Where did we sit at Big Thief?", "concert", { "Who played": "Big Thief" }, ["Seats"]),
  about("How often have I seen The National live?", "concert", { "Who played": "The National" }, [null], { count: true }),
  about("How far did we hike at Devil's Lake?", "hike", { Where: "Devil's Lake", "?With": "us" }, ["Miles"]),
  about("Where did I go hiking with Marcus?", "hike", { With: "Marcus" }, ["Where"]),
  about("What did we take Biscuit to the vet for?", "vet", { Who: "Biscuit" }, ["What for"]),
  about("How much did the vet charge for the shots?", "vet", { "What for": "shots" }, ["Cost"]),
  about("What was that wine from Binny's?", "wine", { Shop: "Binny's" }, ["Which one"]),
  about("what did the barolo cost", "wine", { "Which one": "barolo" }, ["Price"]),
  other("What did I get at Joe's last time?"),
  other("Did I give up on Medium Raw?"),
  other("Who played in the last game I watched?"),
  other("When did I get back from Starved Rock?"),
  other("When did Sam get married?"),
  other("What did Dana tell me about her new car?"),
  other("Did Priya give a talk in October?"),
  other("Where did we get ramen last week?"),
  other("What did I play with Theo last weekend?"),
  other("How much did dinner at Joe's cost?"),
  other("Which movies did I give up on this year?"),
  other("Who did I have wine with at Joe's?"),
  // Kept apart at first. 25 of these 33 were read right the first time.
  about("what did sam get me for my birthday last year", "gift", { From: "Sam", To: "me", Occasion: "birthday" }, ["What it is"], { span: ["2025-01-01", "2025-12-31"] }),
  about("Which presents came from Grandma?", "gift", { From: "Grandma" }, ["What it is", null]),
  about("Who was the cookbook from?", "gift", { "What it is": "cookbook" }, ["From"]),
  about("Have I already bought something for Dad?", "gift", { From: "me", To: "Dad" }, ["What it is", null]),
  about("What did Theo give Dana for her wedding?", "gift", { From: "Theo", To: "Dana", Occasion: "wedding" }, ["What it is"]),
  about("When was it that Priya gave me the plant?", "gift", { "What it is": "plant", From: "Priya", To: "me" }, [null]),
  about("Gifts for Omar", "gift", { To: "Omar" }, ["What it is", null]),
  about("How many birthday presents did I buy in 2025?", "gift", { From: "me", Occasion: "birthday" }, [null, "What it is"], { count: true, span: ["2025-01-01", "2025-12-31"] }),
  about("What did Mom get for Mother's Day?", "gift", { To: "Mom", Occasion: "Mother's Day" }, ["What it is"]),
  about("What did I give everybody last Christmas?", "gift", { From: "me", Occasion: "Christmas" }, ["What it is"], { span: ["2025-09-26", "2026-01-24"] }),
  about("What did new tires cost me?", "car", { "What was done": "new tires" }, ["Cost"]),
  about("When was the car last inspected?", "car", { "What was done": "inspected" }, [null], { only: "last" }),
  about("What has been fixed on the car since June?", "car", {}, ["What was done"], { span: ["2026-06-01", null] }),
  about("Which bands have I seen live this year?", "concert", {}, ["Who played"], { span: ["2026-01-01", null] }),
  about("What seats did we have for The National?", "concert", { "Who played": "The National" }, ["Seats"]),
  about("When did I see Big Thief?", "concert", { "Who played": "Big Thief" }, [null]),
  about("Who cut my hair last time?", "haircut", {}, ["Who cut it"], { only: "last" }),
  about("What do I usually pay for a haircut?", "haircut", {}, ["Price"]),
  about("Which book did we read when Omar hosted book club?", "book club", { Host: "Omar" }, ["Which book"]),
  about("Whose place was it when book club did Stoner?", "book club", { "Which book": "Stoner" }, ["Host"]),
  about("How did the loaf with rye turn out?", "sourdough", { Flour: "rye" }, ["How it came out"], { words: ["loaf"] }),
  about("When did I last bake sourdough?", "sourdough", {}, [null], { only: "last" }),
  other("What did I get done yesterday?"),
  other("When did we get home from Devil's Lake?"),
  other("Who gave the toast at Dana's wedding?"),
  other("Who did I play cards with last weekend?"),
  other("Did I ever give Medium Raw another try?"),
  other("How much did I pay for the hotel in Austin?"),
  other("Who got the flu in November?"),
  other("What was the last thing I bought for the kitchen?"),
  other("Did Theo get the job?"),
  other("Which book was I reading in October?"),
  other("Did it rain on the drive to Starved Rock?"),
];

/** Kept apart until the rules were done. */
export const UNSEEN_TAG_QUESTIONS: TrialTagQuestion[] = [
  about("What did my sister get me for Christmas?", "gift", { From: "sister", To: "me", Occasion: "Christmas" }, ["What it is"]),
  about("what have i gotten from grandma over the years", "gift", { From: "Grandma", To: "me" }, ["What it is", null]),
  about("Who got the wool blanket?", "gift", { "What it is": "wool blanket" }, ["To"]),
  about("Which birthday gifts did Theo get?", "gift", { To: "Theo", Occasion: "birthday" }, ["What it is", null]),
  about("What was it that Mom made me last winter?", "gift", { From: "Mom", To: "me" }, ["What it is"], { span: ["2025-12-01", "2026-02-28"] }),
  about("When did Dad get the record player?", "gift", { "What it is": "record player", To: "Dad" }, [null]),
  about("How many gifts have I given Dana?", "gift", { From: "me", To: "Dana" }, [null, "What it is"], { count: true }),
  about("What did I buy Grandma for her 90th birthday?", "gift", { From: "me", To: "Grandma", Occasion: "90th birthday" }, ["What it is"]),
  about("Was the blue scarf from Dana?", "gift", { "What it is": "blue scarf", From: "Dana" }, [null]),
  about("How much were the new tires?", "car", { "What was done": "new tires" }, ["Cost"]),
  about("When did I get the oil changed?", "car", { "What was done": "oil changed" }, [null]),
  about("What did I have done on the car last spring?", "car", {}, ["What was done"], { span: ["2026-03-01", "2026-05-31"] }),
  about("Was the car inspected this year?", "car", { "What was done": "inspected" }, [null], { span: ["2026-01-01", null] }),
  about("Who did I see at my first concert?", "concert", {}, ["Who played"], { only: "first" }),
  about("Were we in row F for Big Thief?", "concert", { "Who played": "Big Thief", Seats: "row F" }, [null]),
  about("Which concerts did I go to in 2025?", "concert", {}, [null, "Who played"], { span: ["2025-01-01", "2025-12-31"] }),
  about("When did I last see The National?", "concert", { "Who played": "The National" }, [null], { only: "last" }),
  about("Did I buy the tickets for Big Thief?", "concert", { "Who played": "Big Thief" }, [null]),
  about("When was my last haircut?", "haircut", {}, [null], { only: "last" }),
  about("How much did Omar charge for the haircut?", "haircut", { "Who cut it": "Omar" }, ["Price"]),
  about("Who has my drill?", "lent", { What: "drill" }, ["To whom"]),
  about("What did I lend Theo?", "lent", { "To whom": "Theo" }, ["What"]),
  other("What did Omar think of Stoner?"),
  other("When did the band break up?"),
  other("Did I get any sleep on Friday?"),
  other("What did we play at Dana's birthday party?"),
  other("Who gave me a ride home from Joe's?"),
  other("How much was the cab to Starved Rock?"),
  other("What did Theo bring to Thanksgiving?"),
  other("What did I get wrong in the quiz?"),
];

/** Nothing in the log is from after today, so an open end and today come to the same. */
const open = (to: string | null | undefined, today: string) => (!to || to >= today ? null : to);

/** What came out wrong for a question. */
export function wrongInTagQuestion(got: AskedOfTag | null, right: TrialTagQuestion, today: string): string[] {
  if (!right.tag || !got) return (got?.tag ?? null) === right.tag ? [] : [`about ${got ? `${got.tag} ${JSON.stringify(got.known)}` : "none of the tags"}`];
  if (got.tag !== right.tag) return [`about ${got.tag}`];
  const wrong: string[] = [];
  // "Inspected" is as good as the "inspection" that entries speak of.
  const same = (a: string, b: string) => words(a).length === words(b).length && words(a).every((word, at) => alike(word, words(b)[at] ?? ""));
  const its = Object.entries(right.known ?? {}).map(([name, said]) => ({ detail: name.replace(/^\?/, ""), said, needed: !name.startsWith("?") }));
  // What no detail was found for is looked for in what entries say.
  const looked = (said: string) => words(said).every((word) => got.words.some((one) => alike(one, word)));
  for (const { detail, said, needed } of its) if (needed && !got.known.some((one) => one.detail === detail && same(one.words, said)) && !looked(said)) wrong.push(`missed ${detail}: ${said}`);
  const loose = got.words.filter((word) => !right.words?.includes(word) && !its.some(({ said }) => words(said).some((one) => alike(one, word))));
  if (loose.length > 0) wrong.push(`looks for ${loose.join(", ")}`);
  for (const { detail, words: said } of got.known) if (!its.some((one) => one.detail === detail && same(one.said, said))) wrong.push(`one too many, ${detail}: ${said}`);
  if (got.besides.length > 0) wrong.push(`besides ${got.besides.map(({ name }) => name).join(", ")}`);
  if (!(right.wanted ?? [null]).includes(got.wanted)) wrong.push(`wants ${got.wanted}`);
  if ((got.only ?? undefined) !== right.only) wrong.push(`only ${got.only}`);
  if ((got.after === "count") !== (right.count ?? false)) wrong.push(`after ${got.after}`);
  if ((got.from ?? null) !== (right.span?.[0] ?? null) || open(got.to, today) !== open(right.span?.[1], today)) wrong.push(`dates ${got.from} to ${got.to}`);
  return wrong;
}
