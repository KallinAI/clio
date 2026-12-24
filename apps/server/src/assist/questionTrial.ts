import { type AskedReading, DEEDS, SHOWN, type ThingKind, WANTED } from "@forget-me-not/schema";
import { words } from "./match.ts";
import type { Asked, NamedInLog } from "./question.ts";

/**
 * Made-up questions for trying a model out, each with the reading that finds
 * the right answer. `model:try --questions` runs them and counts.
 */

export const TRIAL_TODAY = "2026-12-22";

export const TRIAL_LOG: NamedInLog[] = [
  { kind: "person", name: "Grandma Jo", aliases: ["Grandma"] },
  { kind: "person", name: "Sam Okafor", aliases: [] },
  { kind: "person", name: "Sam Reyes", aliases: [] },
  { kind: "person", name: "Priya Nair", aliases: [] },
  { kind: "person", name: "Dana Whitfield", aliases: [] },
  { kind: "place", name: "Joe's Diner", aliases: ["Joe's"] },
  { kind: "place", name: "Riverside Park", aliases: [] },
  { kind: "dish", name: "Short rib", aliases: [] },
  { kind: "dish", name: "Tonkotsu ramen", aliases: [] },
  { kind: "work", name: "Arrival", aliases: [], medium: "movie" },
  { kind: "work", name: "Medium Raw", aliases: [], medium: "book" },
];

/** What a right reading has. Several values mean that any of them does. A field left out has to be null or empty, unless `any` lists it. */
export interface TrialQuestion {
  question: string;
  want: AskedReading["want"][];
  show: AskedReading["show"][];
  did: AskedReading["did"][];
  names?: `${ThingKind}:${string}`[];
  span?: [from: string | null, to: string | null];
  words?: string[];
  workMedium?: AskedReading["workMedium"];
  reaction?: AskedReading["reaction"];
  progress?: AskedReading["progress"];
  any?: ("names" | "span" | "words" | "workMedium" | "reaction" | "progress")[];
  /** For a question about lists: which ones by name (none for any), and whether it is about who suggested something, what is done, or the first few. */
  list?: { on: string[]; by?: true | "either"; done?: true | "either"; top?: number };
}

/** A question about lists. What it says was done, and what the answer is made of, makes no difference to those. */
export const ofLists = (question: string, list: NonNullable<TrialQuestion["list"]>, more: Partial<TrialQuestion> = {}): TrialQuestion => ({
  question, want: [...WANTED], show: [...SHOWN], did: [...DEEDS], list, ...more, any: ["workMedium", "reaction", "progress", ...(more.any ?? [])],
});

/** One that a list has no answer to, whatever it sounds like. Only the names, words and dates count. */
const ofTheLog = (question: string, more: Partial<TrialQuestion> = {}): TrialQuestion => ({
  question, want: [...WANTED], show: [...SHOWN], did: [...DEEDS], ...more, any: ["workMedium", "reaction", "progress", ...(more.any ?? [])],
});

export const TRIAL_QUESTIONS: TrialQuestion[] = [
  { question: "When did I last see Grandma?", want: ["last"], show: ["entries"], did: ["saw"], names: ["person:Grandma"] },
  { question: "When did I last talk to Grandma?", want: ["last"], show: ["entries"], did: ["talked"], names: ["person:Grandma"] },
  { question: "when did i last call priya", want: ["last"], show: ["entries"], did: ["called"], names: ["person:Priya"] },
  { question: "When did I last text Sam?", want: ["last"], show: ["entries"], did: ["messaged"], names: ["person:Sam"] },
  { question: "What did I eat at Joe's?", want: ["list"], show: ["dishes"], did: ["ate"], names: ["place:Joe's"] },
  { question: "Where have I had ramen?", want: ["list"], show: ["places"], did: ["had"], names: ["dish:ramen"] },
  { question: "Did I like the short rib at Joe's?", want: ["last"], show: ["entries", "dishes"], did: ["had"], names: ["dish:short rib", "place:Joe's"] },
  { question: "How many times did I see Sam this year?", want: ["count"], show: ["entries"], did: ["saw"], names: ["person:Sam"], span: ["2026-01-01", "2026-12-22"] },
  { question: "What did I do last weekend?", want: ["list"], show: ["entries"], did: ["anything"], span: ["2026-12-19", "2026-12-20"] },
  { question: "Who did I see last week?", want: ["list"], show: ["people"], did: ["saw"], span: ["2026-12-14", "2026-12-20"] },
  { question: "What movies did I watch in November?", want: ["list"], show: ["works"], did: ["watched"], workMedium: "movie", span: ["2026-11-01", "2026-11-30"] },
  { question: "Which books did I finish this year?", want: ["list"], show: ["works"], did: ["read"], workMedium: "book", progress: "finished", span: ["2026-01-01", "2026-12-22"] },
  { question: "When was the first time I went to Joe's?", want: ["first"], show: ["entries"], did: ["went"], names: ["place:Joe's"] },
  { question: "What did I watch with Dana?", want: ["list"], show: ["works"], did: ["watched"], names: ["person:Dana"] },
  { question: "How often do I go to Riverside Park?", want: ["count"], show: ["entries"], did: ["went"], names: ["place:Riverside Park"] },
  { question: "What was the last movie I saw?", want: ["last"], show: ["works"], did: ["watched"], workMedium: "movie" },
  { question: "What happened on December 3rd?", want: ["list"], show: ["entries"], did: ["anything"], span: ["2026-12-03", "2026-12-03"] },
  { question: "Where did I eat with Sam last summer?", want: ["list"], show: ["places"], did: ["ate"], names: ["person:Sam"], span: ["2026-06-01", "2026-08-31"] },
  { question: "What food did I love in 2025?", want: ["list"], show: ["dishes"], did: ["ate", "had"], reaction: "loved", span: ["2025-01-01", "2025-12-31"] },
  { question: "When did I start reading Medium Raw?", want: ["first", "last"], show: ["entries"], did: ["read"], names: ["work:Medium Raw"], progress: "started", any: ["workMedium"] },
  { question: "Have I ever been to Chicago?", want: ["last", "first"], show: ["entries"], did: ["went"], words: ["chicago"] },
  { question: "What did we do for Priya's birthday?", want: ["list"], show: ["entries"], did: ["anything"], names: ["person:Priya"], words: ["birthday"] },
  { question: "how many books have i read", want: ["count"], show: ["works", "entries"], did: ["read"], workMedium: "book" },
  { question: "Show me everything with Dana", want: ["list"], show: ["entries"], did: ["anything", "saw"], names: ["person:Dana"] },
  { question: "What did I drink at the Blue Door?", want: ["list"], show: ["dishes"], did: ["drank"], words: ["blue", "door"] },
  { question: "What was the best pizza I've had?", want: ["list", "last"], show: ["dishes"], did: ["had"], words: ["pizza"], any: ["reaction"] },
  { question: "Where was I on May 14, 2024?", want: ["list"], show: ["places"], did: ["went", "anything"], span: ["2024-05-14", "2024-05-14"] },
  { question: "What did I listen to yesterday?", want: ["list"], show: ["works"], did: ["listened"], span: ["2026-12-21", "2026-12-21"] },
  { question: "Who did I go hiking with?", want: ["list"], show: ["people"], did: ["saw", "went", "anything"], words: ["hiking"] },
  { question: "when's the last time i had coffee with dana", want: ["last"], show: ["entries"], did: ["had", "saw"], names: ["person:Dana"], words: ["coffee"] },
  { question: "What games have I played this month?", want: ["list"], show: ["works"], did: ["played"], workMedium: "game", span: ["2026-12-01", "2026-12-22"] },
  { question: "Did Grandma and I ever eat at Joe's together?", want: ["last", "first"], show: ["entries"], did: ["ate"], names: ["person:Grandma", "place:Joe's"] },
  { question: "How many times have I eaten ramen since October?", want: ["count"], show: ["entries"], did: ["ate"], names: ["dish:ramen"], span: ["2026-10-01", null] },
  { question: "What shows did I give up on?", want: ["list"], show: ["works"], did: ["watched"], workMedium: "tv", progress: "abandoned" },
  { question: "Where did I go in March 2023?", want: ["list"], show: ["places"], did: ["went"], span: ["2023-03-01", "2023-03-31"] },
  { question: "What did Sam and I do last Friday?", want: ["list"], show: ["entries"], did: ["anything", "saw"], names: ["person:Sam"], span: ["2026-12-18", "2026-12-18"] },
  { question: "When did I last have the short rib?", want: ["last"], show: ["entries"], did: ["had"], names: ["dish:short rib"] },
  { question: "Which places didn't I like?", want: ["list"], show: ["places"], did: ["went", "ate", "had", "anything"], reaction: "disliked" },
  { question: "What was I reading last year?", want: ["list"], show: ["works"], did: ["read"], span: ["2025-01-01", "2025-12-31"], any: ["workMedium"] },
  { question: "Have I seen Arrival?", want: ["last", "first"], show: ["entries", "works"], did: ["watched"], names: ["work:Arrival"], any: ["workMedium"] },
  { question: "how did I like Medium Raw", want: ["last"], show: ["entries", "works"], did: ["read", "anything"], names: ["work:Medium Raw"], any: ["workMedium"] },
  { question: "Who was at the concert in October?", want: ["list"], show: ["people"], did: ["saw", "went", "anything"], words: ["concert"], span: ["2026-10-01", "2026-10-31"] },
  ofLists("What's on my reading list that Sam recommended?", { on: ["To read"], by: true }, { names: ["person:Sam"] }),
  ofLists("what's on my watch list", { on: ["To watch"] }),
  ofLists("Which restaurants do I still want to try in Chicago?", { on: ["Restaurants to try"] }, { words: ["chicago"] }),
  ofLists("What did Dana recommend?", { on: [], by: true }, { names: ["person:Dana"] }),
  ofLists("What did Priya say I should read?", { on: [], by: true }, { names: ["person:Priya"] }),
  ofLists("what did sam tell me to watch", { on: [], by: true }, { names: ["person:Sam"] }),
  ofLists("Where did Dana say we should eat?", { on: [], by: true }, { names: ["person:Dana"] }),
  ofLists("Who told me to watch Arrival?", { on: [], by: true }, { names: ["work:Arrival"] }),
  ofLists("Has anyone said I should try Joe's?", { on: [], by: true }, { names: ["place:Joe's"] }),
  ofTheLog("What did Priya say about her trip?", { names: ["person:Priya"], any: ["words"] }),
  ofTheLog("When did Sam tell me to call Dana?", { names: ["person:Sam", "person:Dana"], any: ["words"] }),
  ofLists("Is Arrival on my watch list?", { on: ["To watch"] }, { names: ["work:Arrival"] }),
  ofLists("How many books are on my reading list?", { on: ["To read"] }, { want: ["count"] }),
  ofLists("What are my top 5 restaurants?", { on: ["Favorite restaurants"], top: 5 }),
  ofLists("What's my favorite restaurant?", { on: ["Favorite restaurants"], top: 1 }),
  ofLists("Which books did Priya suggest?", { on: [], by: true }, { names: ["person:Priya"] }),
  ofLists("What have I crossed off my watch list?", { on: ["To watch"], done: true }),
  ofLists("What should I watch next?", { on: ["To watch"] }),
  ofLists("What places do I want to go to?", { on: ["Places to go"] }),
  ofLists("Where do I want to eat?", { on: ["Restaurants to try"] }),
  ofLists("Show me my favorite restaurants in Austin", { on: ["Favorite restaurants"] }, { words: ["austin"] }),
];

/** Kept apart: written before the rules were tried on them, to see how the reading does on questions nobody tuned it for. */
export const UNSEEN_QUESTIONS: TrialQuestion[] = [
  { question: "whats that place i went to with dana in september", want: ["list", "last"], show: ["places"], did: ["went"], names: ["person:Dana"], span: ["2026-09-01", "2026-09-30"] },
  { question: "how long has it been since i saw grandma", want: ["last"], show: ["entries"], did: ["saw"], names: ["person:Grandma"] },
  { question: "Did I see Priya over the summer?", want: ["last", "list"], show: ["entries"], did: ["saw"], names: ["person:Priya"], span: ["2026-06-01", "2026-08-31"] },
  { question: "What did I have for dinner on Sunday", want: ["list", "last"], show: ["dishes"], did: ["had"], span: ["2026-12-20", "2026-12-20"], any: ["words"] },
  { question: "Which restaurant did I take Grandma to for her birthday?", want: ["list", "last"], show: ["places"], did: ["went", "had", "saw", "anything"], names: ["person:Grandma"], words: ["birthday"] },
  { question: "how many times did we eat at joe's last year", want: ["count"], show: ["entries"], did: ["ate"], names: ["place:Joe's"], span: ["2025-01-01", "2025-12-31"] },
  { question: "What have I read so far this year?", want: ["list"], show: ["works"], did: ["read"], span: ["2026-01-01", null], any: ["workMedium"] },
  { question: "Who have I called this week?", want: ["list"], show: ["people"], did: ["called"], span: ["2026-12-21", null] },
  { question: "When did Sam and I go to the park?", want: ["last"], show: ["entries"], did: ["went"], any: ["names", "words"] },
  { question: "Did I finish Medium Raw?", want: ["last"], show: ["entries", "works"], did: ["read", "anything"], names: ["work:Medium Raw"], progress: "finished", any: ["workMedium"] },
  { question: "What was I doing this time last year?", want: ["list"], show: ["entries"], did: ["anything"], span: ["2025-12-22", "2025-12-22"] },
  { question: "movies I loved", want: ["list"], show: ["works"], did: ["watched"], workMedium: "movie", reaction: "loved" },
  { question: "everything I drank in November", want: ["list"], show: ["dishes"], did: ["drank"], span: ["2026-11-01", "2026-11-30"] },
  { question: "Where did we go for Thanksgiving?", want: ["list", "last"], show: ["places"], did: ["went"], span: ["2026-11-26", "2026-11-26"] },
  { question: "What did we do on Easter?", want: ["list", "last"], show: ["entries"], did: ["anything"], span: ["2026-04-05", "2026-04-05"] },
  { question: "Where did we eat on Mother's Day?", want: ["list", "last"], show: ["places"], did: ["ate", "went"], span: ["2026-05-10", "2026-05-10"] },
  { question: "Who did I see on Memorial Day?", want: ["list", "last"], show: ["people"], did: ["saw"], span: ["2026-05-25", "2026-05-25"] },
  { question: "Have Dana and Priya ever met?", want: ["last", "first"], show: ["entries", "people"], did: ["saw", "anything"], names: ["person:Dana", "person:Priya"] },
  { question: "When was the last time I went hiking?", want: ["last"], show: ["entries"], did: ["went", "anything"], words: ["hiking"] },
  { question: "What song did I like in October?", want: ["list"], show: ["works"], did: ["listened"], workMedium: "song", reaction: "liked", span: ["2026-10-01", "2026-10-31"] },
  { question: "How often do I talk to Sam?", want: ["count"], show: ["entries"], did: ["talked"], names: ["person:Sam"] },
  { question: "When did I first try the ramen?", want: ["first"], show: ["entries"], did: ["had"], names: ["dish:ramen"] },
  { question: "what did i do the day after christmas last year", want: ["list"], show: ["entries"], did: ["anything"], span: ["2025-12-26", "2025-12-26"] },
];

/** Kept apart in the same way, for when lists were added. */
export const UNSEEN_ABOUT_LISTS: TrialQuestion[] = [
  ofLists("whats left on my to read list", { on: ["To read"] }),
  ofLists("Did anyone recommend Arrival?", { on: [], by: true }, { names: ["work:Arrival"] }),
  ofLists("Which movies on my watch list did Sam tell me about?", { on: ["To watch"], by: true }, { names: ["person:Sam"] }),
  ofLists("What's next on my reading list?", { on: ["To read"], top: 1 }),
  ofLists("my three favorite restaurants", { on: ["Favorite restaurants"], top: 3 }),
  ofLists("Which shows are on my to watch list?", { on: ["To watch"] }),
  { question: "Where did I eat with Dana last summer?", want: ["list"], show: ["places"], did: ["ate"], names: ["person:Dana"], span: ["2026-06-01", "2026-08-31"] },
  ofLists("What did I tick off my reading list this year?", { on: ["To read"], done: true }, { span: ["2026-01-01", null] }),
  ofLists("Is Kasama on any of my lists?", { on: [] }, { words: ["kasama"] }),
  ofLists("any books Dana suggested that I haven't read yet", { on: [], by: true }, { names: ["person:Dana"] }),
  ofLists("When did I put Arrival on my watch list?", { on: ["To watch"] }, { names: ["work:Arrival"] }),
  ofLists("What is my best restaurant in Chicago?", { on: ["Favorite restaurants"], top: 1 }, { words: ["chicago"] }),
  { question: "What's the last movie I watched?", want: ["last"], show: ["works"], did: ["watched"], workMedium: "movie" },
  { question: "List everything I ate in November", want: ["list"], show: ["dishes"], did: ["ate"], span: ["2026-11-01", "2026-11-30"] },
  { question: "What did Sam and I want to do last Friday?", want: ["list"], show: ["entries"], did: ["anything", "saw"], names: ["person:Sam"], span: ["2026-12-18", "2026-12-18"] },
  ofLists("restaurants to try with Grandma", { on: ["Restaurants to try"] }, { any: ["names"] }),
  // From here on made up by the small model itself, so that they sound like someone else. First as people type into a search box: 20 of 27 were read right the first time.
  ofLists("what to read next", { on: ["To read"] }),
  ofLists("sam's recommendations", { on: [], by: true }, { names: ["person:Sam"] }),
  ofTheLog("have i watched inception yet", { words: ["inception"] }),
  ofLists("diana's book suggestions", { on: [], by: true }, { words: ["diana"] }),
  ofLists("places to go this summer", { on: ["Places to go"] }, { any: ["span"] }),
  ofLists("who suggested the new film", { on: [], by: true }),
  ofLists("to watch list", { on: ["To watch"] }),
  ofLists("grandma's picks", { on: [], by: true }, { names: ["person:Grandma"] }),
  ofLists("cities to visit", { on: ["Places to go"] }),
  ofLists("restaurants to try downtown", { on: ["Restaurants to try"] }, { words: ["downtown"] }),
  ofLists("did i read the one priya mentioned", { on: [], by: true }, { names: ["person:Priya"] }),
  ofLists("places to go near here", { on: ["Places to go"] }),
  ofTheLog("best pizza place", { words: ["pizza"] }),
  ofLists("what's left to read", { on: ["To read"] }),
  ofLists("sam recommendations films", { on: [], by: true }, { names: ["person:Sam"] }),
  ofLists("places to go on tuesday", { on: ["Places to go"] }, { any: ["span"] }),
  ofTheLog("have i tried that french place", { words: ["french"] }),
  ofLists("to watch list today", { on: ["To watch"] }, { any: ["span"] }),
  ofTheLog("grandma's favorite restaurant", { names: ["person:Grandma"] }),
  ofLists("who recommended dune", { on: [], by: true }, { words: ["dune"] }),
  ofTheLog("books i like"),
  ofLists("to eat downtown", { on: ["Restaurants to try"] }, { words: ["downtown"] }),
  ofLists("favorite restaurants", { on: ["Favorite restaurants"] }),
  ofLists("did dana suggest anything", { on: [], by: true }, { names: ["person:Dana"] }),
  ofLists("to read", { on: ["To read"] }),
  ofLists("what's on my list", { on: [] }),
  ofLists("best places to visit", { on: ["Places to go"] }),
  // Then as whole questions, after the rules had learned from those: 27 of 39.
  ofLists("What’s still on my to watch list?", { on: ["To watch"] }),
  ofLists("Any new reads for me?", { on: ["To read"] }),
  ofLists("Which restaurants are left to sample?", { on: ["Restaurants to try"] }),
  ofLists("Who recommended that book I want to read?", { on: [], by: true }),
  ofTheLog("What have I watched recently?", { any: ["words", "span"] }),
  ofTheLog("Where was my last dinner?", { any: ["words"] }),
  ofTheLog("Have I met anyone this week according to the diary?", { span: ["2026-12-21", null], any: ["words"] }),
  ofLists("Are there any places I’m planning to go?", { on: ["Places to go"] }),
  ofLists("How many items are currently in my to watch pile?", { on: ["To watch"] }, { want: ["count"] }),
  ofLists("Was that movie recommended by Priya?", { on: [], by: true }, { names: ["person:Priya"] }),
  ofLists("List all the books I haven't opened yet.", { on: ["To read"] }),
  ofLists("What’s the order of my favorite restaurants?", { on: ["Favorite restaurants"] }),
  ofLists("Any recommendations from Sam for my next adventure?", { on: [], by: true }, { names: ["person:Sam"], any: ["words"] }),
  ofLists("When did I add that restaurant to try?", { on: ["Restaurants to try"] }),
  ofLists("Who suggested the film currently in my queue?", { on: [], by: true }),
  ofTheLog("What was the last place I ate with Dana?", { names: ["person:Dana"] }),
  ofLists("Did I ever check off that show I wanted to see?", { on: ["To watch"], done: true }),
  ofLists("How many places are on my 'to go' list?", { on: ["Places to go"] }, { want: ["count"] }),
  ofLists("Is the new book recommended by Grandma on my list?", { on: [], by: true }, { names: ["person:Grandma"] }),
  ofTheLog("Tell me about my recent reading history.", { any: ["words", "span"] }),
  ofLists("What shows are remaining in my watchlist?", { on: ["To watch"] }),
  ofLists("Which friend suggested the last restaurant I tried?", { on: [], by: true, done: "either" }),
  ofLists("Display the sequence of my favorite eateries.", { on: ["Favorite restaurants"] }),
  ofLists("Do I have any places marked to visit in the city center?", { on: ["Places to go"] }, { any: ["words"] }),
  ofLists("How many things are left across all my lists?", { on: [] }, { want: ["count"] }),
  ofTheLog("When was the last time I logged a meal?", { any: ["words"] }),
  ofTheLog("What did I watch with Priya?", { names: ["person:Priya"] }),
  ofLists("Are there any items from Sam on any of my lists?", { on: [], by: "either" }, { names: ["person:Sam"] }),
  ofLists("Which friends recommended things for my travel list?", { on: ["Places to go"], by: true }),
  ofTheLog("What was the last book I read?"),
  ofLists("Did I finish anything on my to watch list?", { on: ["To watch"], done: true }),
  ofLists("Which list contains items added recently?", { on: [] }, { any: ["span"] }),
  ofTheLog("Tell me about my last recorded outing.", { any: ["words"] }),
  ofLists("What’s in the to read pile that was recommended by Dana?", { on: ["To read"], by: true }, { names: ["person:Dana"] }),
  ofLists("Which friend suggested something I’ve already ticked off?", { on: [], by: true, done: true }),
  ofTheLog("What was the location of my most recent diary entry?", { any: ["words"] }),
  ofLists("Does the to watch list have any suggestions from Grandma?", { on: ["To watch"], by: true }, { names: ["person:Grandma"] }),
  ofLists("When did I add the restaurants I want to try?", { on: ["Restaurants to try"] }),
  ofTheLog("Show me all the places I've been according to the diary.", { any: ["words"] }),
  // And once more, after they had learned from those too: 29 of 33.
  ofLists("What's on my to watch list?", { on: ["To watch"] }),
  ofLists("Any recommendations from Priya for my reading list?", { on: ["To read"], by: true }, { names: ["person:Priya"] }),
  ofLists("How many restaurants have I marked as to try?", { on: ["Restaurants to try"] }, { want: ["count"] }),
  ofLists("Is there anything on my places to go list that I've already seen?", { on: ["Places to go"], done: true }),
  ofLists("Which friend recommended the latest addition to my to read list?", { on: ["To read"], by: true }),
  ofLists("When did I add that movie to to watch?", { on: ["To watch"] }),
  ofLists("Are there any unread books suggested by Sam?", { on: [], by: true }, { names: ["person:Sam"] }),
  ofLists("How many restaurants are on my favorite list right now?", { on: ["Favorite restaurants"] }, { want: ["count"] }),
  ofLists("Does my to watch list have any new additions this week?", { on: ["To watch"] }, { span: ["2026-12-21", null] }),
  ofLists("What are the top three restaurants on my favorite list?", { on: ["Favorite restaurants"], top: 3 }),
  ofLists("Are there any places to go that are in the city center?", { on: ["Places to go"] }, { any: ["words"] }),
  ofLists("Has Grandma suggested anything for my to read pile?", { on: ["To read"], by: true }, { names: ["person:Grandma"] }),
  ofLists("What's the total count of items in my to try list?", { on: ["Restaurants to try"] }),
  ofLists("When was the last time something was ticked off my to watch list?", { on: ["To watch"], done: true }),
  ofLists("Who on my friends' list has recommended something recently?", { on: [], by: true }),
  ofLists("Do I have any more than five items on my places to go list?", { on: ["Places to go"] }),
  ofLists("Which friend gave the last entry on my to read list?", { on: ["To read"], by: "either" }),
  ofLists("Is there anything I've watched that's also on my to watch list?", { on: ["To watch"], done: "either" }),
  ofLists("What's the current count for my restaurants to try?", { on: ["Restaurants to try"] }),
  ofLists("Are there any specific genres recommended for my reading list?", { on: ["To read"], by: true }, { any: ["words"] }),
  ofLists("Have I marked any restaurants as favorites recently?", { on: ["Favorite restaurants"] }, { any: ["span"] }),
  ofLists("Can you show me all the places I plan to visit this month?", { on: ["Places to go"] }, { any: ["span"] }),
  ofLists("How many items are sitting on my to watch list at the moment?", { on: ["To watch"] }, { want: ["count"] }),
  ofLists("Which friend gave the most recommendations overall?", { on: [], by: true }),
  ofLists("What was added to the to read list just before yesterday?", { on: ["To read"] }, { any: ["span"] }),
  ofLists("Are there any restaurants I haven't tried that are nearby?", { on: ["Restaurants to try"] }),
  ofLists("Which items on my to watch list are from last season?", { on: ["To watch"] }, { any: ["span", "words"] }),
  ofTheLog("What's the total number of entries in the diary this month?", { span: ["2026-12-01", null], any: ["words"] }),
  ofTheLog("Where did I eat most often last month?", { span: ["2026-11-01", "2026-11-30"], any: ["words"] }),
  ofTheLog("Who did I meet at the park last Saturday?", { span: ["2026-12-19", "2026-12-19"], any: ["names", "words"] }),
  ofTheLog("What was the last thing I read according to my diary?", { any: ["words"] }),
  ofTheLog("When was my most recent diary entry?", { any: ["words"] }),
  ofTheLog("Did I write down a diary entry about a specific person?", { any: ["words"] }),
  // The last ones: 37 of 40.
  ofLists("What's on the 'to watch' list right now?", { on: ["To watch"] }),
  ofLists("How many books are left to read?", { on: ["To read"] }, { want: ["count"] }),
  ofLists("Which restaurants should I try near me?", { on: ["Restaurants to try"] }),
  ofLists("Are there any new places to go added?", { on: ["Places to go"] }),
  ofLists("Who recommended my favorite pizza spot?", { on: [], by: true }, { any: ["words"] }),
  ofLists("Did Sam suggest any shows?", { on: [], by: true }, { names: ["person:Sam"] }),
  ofLists("What did Grandma recommend recently?", { on: [], by: true }, { names: ["person:Grandma"] }),
  ofLists("Is there anything left in 'to read'?", { on: ["To read"] }),
  ofLists("When was the last time I added a restaurant to try?", { on: ["Restaurants to try"] }),
  ofLists("Which friends have recommendations on my lists?", { on: [], by: true }),
  ofLists("What's in the 'to watch' list for this month?", { on: ["To watch"] }, { any: ["span"] }),
  ofLists("Have I checked off any items from my 'places to go'?", { on: ["Places to go"], done: true }),
  ofTheLog("Where did I eat with Priya last?", { names: ["person:Priya"] }),
  ofTheLog("What movie did I watch recently according to my diary?", { any: ["words", "span"] }),
  ofTheLog("When did I last see Dana?", { names: ["person:Dana"] }),
  ofLists("How many items are currently on my 'to read' list?", { on: ["To read"] }, { want: ["count"] }),
  ofLists("Who suggested that coffee shop I want to visit?", { on: [], by: true }, { any: ["words"] }),
  ofLists("What's the top-rated restaurant in my favorites?", { on: ["Favorite restaurants"], top: 1 }),
  ofLists("Which places in my 'to go' list are in the same city?", { on: ["Places to go"] }, { any: ["words"] }),
  ofLists("Has anything been ticked off my 'to watch' list today?", { on: ["To watch"], done: true }, { span: ["2026-12-22", "2026-12-22"] }),
  ofLists("Did Sam recommend a restaurant I haven't tried yet?", { on: [], by: true }, { names: ["person:Sam"] }),
  ofTheLog("How many restaurants have I tried so far?", { want: ["count"], any: ["words"] }),
  ofTheLog("When was the last time I visited Grandma?", { names: ["person:Grandma"] }),
  ofLists("Is there a film recommended by Dana?", { on: [], by: true }, { names: ["person:Dana"] }),
  ofLists("Which item on my 'to read' list is the longest?", { on: ["To read"] }, { any: ["words"] }),
  ofTheLog("What did I watch with Sam?", { names: ["person:Sam"] }),
  ofLists("How many friends have suggestions on my lists?", { on: [], by: true }, { want: ["count"] }),
  ofTheLog("Where was my last recorded dinner with Priya?", { names: ["person:Priya"], any: ["words"] }),
  ofLists("Did I ever tick off that documentary I wanted to watch?", { on: ["To watch"], done: true }, { any: ["words"] }),
  ofLists("Which book did I add to my 'to read' list?", { on: ["To read"] }),
  ofLists("How many places are currently in my 'to go' list?", { on: ["Places to go"] }, { want: ["count"] }),
  ofLists("Did Grandma suggest anything for my 'to watch' list?", { on: ["To watch"], by: true }, { names: ["person:Grandma"] }),
  ofLists("What's the current status of my 'places to go'?", { on: ["Places to go"] }, { any: ["words"] }),
  ofLists("When did I last check off a book?", { on: ["To read"], done: true }),
  ofLists("Which of my favorite restaurants is the highest ranked?", { on: ["Favorite restaurants"], top: 1 }, { any: ["words"] }),
  ofLists("Was anything recommended by Dana for me to watch?", { on: ["To watch"], by: true }, { names: ["person:Dana"] }),
  ofLists("How many items are sitting in my 'to watch' list?", { on: ["To watch"] }, { want: ["count"] }),
  ofTheLog("What did I do on the date I met Sam?", { names: ["person:Sam"], any: ["words"] }),
  ofLists("Which book recommendation from a friend is still on my list?", { on: [], by: true }),
  ofTheLog("Where did I have my last recorded meal?", { any: ["words"] }),
];

/** What a reading has wrong for a question. Empty when it finds the right answer. */
export function wrongIn(reading: Asked, right: TrialQuestion): string[] {
  const free = new Set(right.any ?? []);
  const wrong: string[] = [];
  const said = (value: unknown) => JSON.stringify(value);
  if (!right.want.includes(reading.want)) wrong.push(`want ${said(reading.want)}`);
  if (!right.show.includes(reading.show)) wrong.push(`show ${said(reading.show)}`);
  if (!right.did.includes(reading.did)) wrong.push(`did ${said(reading.did)}`);
  for (const field of ["workMedium", "reaction", "progress"] as const) {
    if (!free.has(field) && reading[field] !== (right[field] ?? null)) wrong.push(`${field} ${said(reading[field])}`);
  }
  const plain = (kind: string, name: string) => `${kind}:${words(name).join(" ")}`;
  const names = reading.names.map((name) => plain(name.kind, name.name)).sort();
  if (!free.has("names") && names.join("|") !== (right.names ?? []).map((name) => plain(name.slice(0, name.indexOf(":")), name.slice(name.indexOf(":") + 1))).sort().join("|")) wrong.push(`names ${said(names)}`);
  const others = (reading.lists ?? reading).words.map((word) => word.toLowerCase()).sort();
  if (!free.has("words") && others.join("|") !== [...(right.words ?? [])].sort().join("|")) wrong.push(`words ${said(others)}`);
  // Nothing in the log is from after today, so an open end, today and the end of the year all come to the same.
  const open = (to: string | null) => (to === null || to >= TRIAL_TODAY ? "open" : to);
  const [from, to] = right.span ?? [null, null];
  type Its = { on: string[]; by?: boolean | "either"; done?: boolean | "either" | null; top?: number | null } | null | undefined;
  const its = (list: Its) => (list ? said([[...list.on].sort(), right.list?.by === "either" || (list.by ?? false), right.list?.done === "either" || (list.done ?? false), list.top ?? null]) : "none");
  if (its(reading.lists) !== its(right.list)) wrong.push(`lists ${its(reading.lists)}`);
  if (!free.has("span") && (reading.from !== from || open(reading.to) !== open(to))) wrong.push(`dates ${said([reading.from, reading.to])}`);
  return wrong;
}
