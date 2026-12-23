import type { AskedName, FromLists, ListSuggests } from "@clio/schema";
import { literally } from "./besides.ts";
import { SMALL, words } from "./match.ts";
import { FAVORITE, isToDo, isUnderWay, type KnownList, likeness, namesList } from "./wishes.ts";

/**
 * Questions about your lists: "what's on my reading list that Sam recommended?",
 * "which restaurants do I still want to try?". That it is about a list, and
 * about which one, is read off the question's own words. The model is told
 * nothing of lists and finds only the names and the dates, as for any question.
 */

export interface AskedLists {
  /** What it wants to know about what is on them. */
  after: FromLists["after"];
  /** The lists it means, by name. None for any of them. */
  on: string[];
  /** What it calls a list that there is none of, like "bucket". */
  missing: string | null;
  /** It is about lists for certain. Otherwise the log is asked when they have nothing. */
  sure: boolean;
  /** About what somebody suggested. */
  by: boolean;
  /** Only what is done, or only what is left. Null when it does not say. */
  done: boolean | null;
  /** The time it names is when something was put there. */
  added: boolean;
  /** Only the first so many. */
  top: number | null;
  /** The sort of thing it asks for, when it says: books, restaurants. */
  sort: ListSuggests | null;
  /** Anything else to look for in what the lists say, like "chicago". */
  words: string[];
  /** Names in it that nothing in the log goes by. Their words are in `words` too. */
  unknown: string[];
}

/** They want one made, and not one of theirs: "List everything I ate", "a list of the books I read". */
const MAKES_ONE = /^\s*(?:please |can you |could you )*(?:(?:give|show|make|get) (?:me |us )?)?(?:a )?list\s+(?:of\s+)?(?=\w)|\ba list of\b/i;
const ONE = "(?:lists?|pile|queue|backlog)";
const SPEAKS_OF_ONE = new RegExp(`\\b\\w*lists?\\b|\\b${ONE}\\b`, "i");
/** What they call it: "to read" in "my to read list", "watch" in "the watchlist". */
const CALLED = new RegExp(`.*\\b(?:my|our|the)\\s+((?:[\\w'’-]+\\s+){0,4}?\\w*?)${ONE}\\b`, "i");
const CALLED_LOOSELY = new RegExp(`\\b((?:[\\w'’-]+\\s+){1,3}?\\w*?)${ONE}\\b`, "i");
const OF_WHAT = /\blists?\s+(?:of|for|called|named)\s+([^?.,!]+)/i;

const VERB = "(?:watch|see|read|try|go|visit|eat|listen|play|check out)";
/** Recommended for that: "anything Dana suggested for me to watch". */
const FOR_ME_TO = new RegExp(`\\b(?:for me|for us|something|anything) to ${VERB}\\b`, "i");
/** Whatever is left to do with it says that it is still to do: "left to sample". */
const LEFT_TO = /\b(?:left|still|remaining|marked|saved|noted|planned) to (\w+)\b/i;
/** What they mean to do: "should I watch", "do I still want to try", "I'm planning to go", "what's left to read", "cities to visit". */
const STILL_TO = new RegExp(
  [
    `\\b(?:should|could|shall|might) (?:i|we)(?: [\\w'’]+)? ${VERB}\\b`,
    `\\b(?:i|we) (?:should|could|might)(?: still| also| really)* ${VERB}\\b`,
    `\\bhave (?:i|we)(?: still)? (?:got|left) to ${VERB}\\b`,
    `\\b(?:i|we)(?: still| also| really)*(?: want(?:ed)?| need| have| mean| plan| hope) to(?: still)? ${VERB}\\b`,
    `\\b(?:i|we)(?:['’]d| would)(?: still| also| really)* (?:like|love) to ${VERB}\\b`,
    `\\b(?:planning|hoping|meaning|meant|supposed|dying|looking) to ${VERB}\\b`,
    `\\b(?:what|where|something|anything|somewhere|anywhere|movie|film|show|book|restaurant|place|game|music|podcast|album|[\\w-]+s) to ${VERB}\\b`,
    LEFT_TO.source,
    `^(?:still )?to ${VERB}\\b`,
  ].join("|"),
  "i",
);
/** "Books I haven't opened yet", "any film ideas": only when it says what sort. */
const NOT_SO_FAR = /\bhaven['’]?t (?:i|we)\b|\b(?:i|we) (?:haven['’]?t|have not|have never|have yet to|never)\b|\b(?:i|we)['’]ve (?:never|not|yet to)\b/i;
const FOR_IDEAS = /^(?:any|got any|have any|some|give me)\b.*\b(?:ideas?|options?|for (?:me|us|tonight))\b/i;
/** "What am I reading right now?" */
const IN_THE_MIDDLE = /\b(?:am i|i['’]m|are we|we['’]re)(?: (?:currently|still|now|right now))* (?:reading|watching|playing|listening to)\b|\bin the middle of\b/i;
/** Nothing but a list has things added to it, or ticked off. */
const ADDED = /\b(?:i|we) (?:\w+ )?add(?:ed)?\b|\badded\b/i;
const TICKED_OFF = /\b(?:cross|tick|check|scratch|struck|knock)\w*\b[^?]*\boff\b/i;
/** "What did I have to eat at Joe's" is about what was. */
const WAS_SO = /\bdid\b/i;
const WANTED_IT = /\b(?:want|mean|plan|hope)\b/i;

const RECOMMENDED = /\b(?:recommend(?:s|ed|ing|ations?)?|suggest(?:s|ed|ing|ions?)?|recs?|picks|tips)\b/i;
/** "What did Priya say I should read?", "who told me to watch Arrival". */
const SHOULD = `(?:should|must|have to|had to|need to|ought to|gotta)(?: \\w+)? ${VERB}`;
const TOLD_TO = new RegExp(`\\b(?:sa(?:id|ys?)|thinks?|thought) (?:that )?(?:i|we) ${SHOULD}\\b|\\bt(?:old|ells?) (?:me|us) (?:to(?: \\w+)? ${VERB}|(?:that )?(?:i|we) ${SHOULD})\\b`, "i");
const TOLD_OF = /\b(?:t(?:old|ells?|elling) (?:me|us) (?:about|to)|mention(?:s|ed)?|sa(?:id|ys) (?:that )?(?:i|we) should|rav(?:es|ed|ing) about|sw(?:ore|ears) by)\b/i;
const BY_ME = /\b(?:i|we) (?:\w+ )?(?:recommend|suggest)/i;
/** What gets recommended. "What did Sam tell me about his trip" is not about a list. */
const WHAT_THEY_KEEP = /\b(?:movies?|films?|shows?|series|books?|novels?|albums?|songs?|podcasts?|games?|restaurants?|places?|ones?)\b/i;

const SAID_DONE = /\b(?:done|finish(?:ed)?|completed?|already)\b/i;
/** "Have I read the one Priya mentioned" is after that one, read or not. */
const DID_IT = /^(?!have|did)[^?]*\b(?:have|did) (?:i|we) (?:read|watched?|seen?|saw|tried|try|visit(?:ed)?|been|eaten?|play(?:ed)?|listen(?:ed)?)\b/i;
const NOT_YET = /n['’]?t\b|\b(?:not|never|yet|left|still|remain(?:s|ing)?)\b/i;

const PUT_THERE = /\b(?:add(?:ed)?|put)\b/i;

/** What sort of thing a word asks for. */
const SORTS: [RegExp, ListSuggests][] = [
  [/\b(?:movies?|films?)\b/i, { kind: "work", medium: "movie" }],
  [/\b(?:tv|shows|(?:a|the|which|what|any) show|series)\b/i, { kind: "work", medium: "tv" }],
  [/\b(?:books?|novels?)\b/i, { kind: "work", medium: "book" }],
  [/\balbums?\b/i, { kind: "work", medium: "album" }],
  [/\bsongs?\b/i, { kind: "work", medium: "song" }],
  [/\bpodcasts?\b/i, { kind: "work", medium: "podcast" }],
  [/\bgames?\b/i, { kind: "work", medium: "game" }],
  [/\brestaurants?\b/i, { kind: "place", category: "restaurant" }],
  [/\b(?:dish|dishes)\b/i, { kind: "dish" }],
];

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const SO_MANY = `(\\d{1,2}|${NUMBERS.slice(1).join("|")})`;
const FIRST_FEW = [
  new RegExp(`\\b(?:top|first|best|next|favou?rite)\\s+${SO_MANY}\\b`, "i"),
  new RegExp(`\\b${SO_MANY}\\s+(?:[\\w'’-]+\\s+)?(?:best|favou?rites?|top|next|first)\\b`, "i"),
];
const THE_FIRST = /^(?:what|which|who)\b.*\b(?:next|first|top|number one)\b/i;
const IS_FIRST = /\bis (?:the |my )?(?:best|first|top|number one|highest)\b/i;

const FAVORITES = new Set(["best", "top", "favorite", "favorites", "favourite", "favourites"]);
/** Doing words, which say what sort of list is meant only for one with things still to do. */
const DOING = /^(?:watch|see|saw|seen|read|try|tried|go|went|been|visit|eat|ate|eaten|listen|play)(?:s|ed|ing)?$/;
/** These say little: "see" is as well a sight as a film, and "places" may be restaurants. */
const VAGUE = /^(?:go|been|places?)$/;
const SEES = /^(?:see|seen|saw)$/;

/** Words about lists, and not about what is on them. */
const LIST_TALK = new Set([
  ...SMALL, ...FAVORITES, ...NUMBERS,
  "list", "lists", "what", "whats", "how", "many", "much", "long", "when", "is", "are", "am", "be", "being", "do", "did", "does", "done", "can", "could", "should", "would", "shall", "might",
  "there", "any", "anyone", "anybody", "someone", "somebody", "all", "every", "everything", "anything", "something", "else", "other", "others", "more", "ones", "one", "stuff", "thing", "things",
  "still", "left", "yet", "already", "remaining", "remains", "next", "first", "last", "number", "want", "wanted", "need", "like", "love", "mean", "meant", "plan", "planned", "hope", "supposed",
  "put", "add", "added", "adding", "off", "cross", "crossed", "tick", "ticked", "check", "checked", "scratch", "scratched", "finish", "finished", "complete", "completed", "not", "never", "haven", "havent",
  "recommend", "recommends", "recommended", "recommending", "recommendation", "recommendations", "suggest", "suggests", "suggested", "suggesting", "suggestion", "suggestions",
  "tell", "tells", "told", "telling", "said", "says", "say", "mention", "mentioned", "mentions", "rave", "raves", "raved", "raving", "swear", "swears", "swore",
  "show", "give", "get", "got", "please", "new", "own", "currently", "now", "right", "ideas", "idea", "pick", "picks", "tips", "rec", "recs", "out",
  "queue", "pile", "backlog", "item", "items", "idea", "option", "options", "order", "sequence", "marked", "saved", "noted", "planning", "hoping", "recently", "lately", "ever",
  "unread", "unseen", "unwatched", "untried", "open", "opened", "new", "newest", "latest", "current", "total", "count", "moment", "friend", "friends", "gave", "overall", "specific",
  "near", "nearby", "here", "around", "close", "soon", "sometime", "someday", "ve", "ll", "re", "d", "s", "t",
]);

const telling = (text: string) => words(text).filter((word) => !LIST_TALK.has(word));

/** The lists that some words fit best. Several when they fit as well. */
function best(lists: readonly KnownList[], fit: (list: KnownList) => number): string[] {
  const scored = lists.map((list) => ({ name: list.name, score: fit(list) }));
  const most = Math.max(0, ...scored.map(({ score }) => score));
  return most > 0 ? scored.filter(({ score }) => score === most).map(({ name }) => name) : [];
}

/** The lists a question speaks of. Null when it speaks of none. */
function spokenOf(question: string, lists: readonly KnownList[]): { on: string[]; missing: string | null } | null {
  const own = question.replace(MAKES_ONE, " ");
  const plain = words(own).join(" ");
  // One word that tells, as in "To read", is too little to go by, unless it stands where only a name does.
  const isNamed = (name: string) => new RegExp(`['"‘“]${literally(name)}['"’”]`, "i").test(own) || new RegExp(`\\b(?:on|in|off|from) ${literally(name)}(?!\\p{L})`, "u").test(own);
  const inFull = lists.filter(({ name }) => isNamed(name) || (words(name).filter((word) => !SMALL.has(word)).length > 1 && plain.includes(words(name).join(" ")))).map(({ name }) => name);
  if (inFull.length > 0) return { on: inFull, missing: null };
  if (!SPEAKS_OF_ONE.test(own)) return null;
  const called = CALLED.exec(own)?.[1];
  for (const phrase of [called, OF_WHAT.exec(own)?.[1], CALLED_LOOSELY.exec(own)?.[1]]) {
    const on = phrase ? best(lists, (list) => namesList(phrase, list)) : [];
    // "How many restaurants are on my favorites list" says which of the favorites.
    const which = on.length > 1 ? fitting(own, lists.filter(({ name }) => on.includes(name))) : on;
    if (on.length > 0) return { on: which.length > 0 ? which : on, missing: null };
  }
  // "My to try list" says no more than how its name goes on.
  const rest = called ? words(called).filter((word) => !SMALL.has(word)) : [];
  const on = lists.filter(({ name }) => rest.length > 0 && rest.every((word) => words(name).includes(word))).map(({ name }) => name);
  const missing = called ? telling(called).join(" ") : "";
  return { on, missing: on.length === 0 && missing ? missing : null };
}

/** The lists that fit what a question says, by its clear words first. `see` is left out: it is as well a sight as a film. */
function fitting(question: string, lists: readonly KnownList[], fit = likeness): string[] {
  const said = words(question).filter((word) => !SEES.test(word));
  const by = (some: string[]) => best(lists, (list) => fit(some.join(" "), list));
  const clear = by(said.filter((word) => !VAGUE.test(word)));
  return clear.length > 0 ? clear : by(said);
}

/** The lists with things still to do that fit what they want to do. */
function toDo(question: string, lists: readonly KnownList[]): string[] {
  const open = lists.filter(isToDo);
  const fit = fitting(question, open);
  if (fit.length > 0) return fit;
  // "What do I still want to try?" can be anything one tries.
  const said = words(question);
  const kinds = said.includes("try") || said.includes("tried") ? ["place", "dish"] : said.some((word) => SEES.test(word)) ? ["work", "place"] : [];
  return open.filter(({ suggests }) => !suggests || kinds.includes(suggests.kind)).map(({ name }) => name);
}

/** The favorites of what they ask the best of, and whether they ask for only one. */
function favorites(question: string, lists: readonly KnownList[]): { on: string[]; one: boolean } {
  const nouns = words(question).filter((word) => !FAVORITES.has(word) && !DOING.test(word));
  const on = best(lists.filter((list) => list.ranked && !list.ticksOff), (list) => likeness(nouns.join(" "), list));
  const meant = nouns.filter((noun) => lists.some((list) => on.includes(list.name) && likeness(noun, list) > 0));
  return { on, one: meant.length > 0 && !meant.some((noun) => /[^s]s$/.test(noun) && noun !== "series") };
}

function howMany(question: string): number | null {
  const said = FIRST_FEW.map((pattern) => pattern.exec(question)?.[1]?.toLowerCase()).find((value) => value !== undefined);
  if (said === undefined) return null;
  const count = /^\d/.test(said) ? Number(said) : NUMBERS.indexOf(said) + 1;
  return count > 0 ? count : null;
}

/** Where a title stands when they ask about one: "is slow horses still on my list", "who recommended dune". */
const TITLE_IN = [
  /^(?:is|are|was|were|do (?:i|we) (?:still )?have|have (?:i|we) got|did (?:i|we) (?:ever )?(?:add|put))\s+(.+?)\s+(?:(?:still|already|also|now|even)\s+)*(?:on|to|in|off)\s+(?:my|our|the|any|one|a)\b/i,
  /^(?:who(?:\s+\w+)?|(?:did|has|have|was|is) (?:anyone|anybody|someone|somebody))\s+(?:recommend(?:ed)?|suggest(?:ed)?|t(?:old|ell) (?:me|us) about|mention(?:ed)?)\s+(.+?)(?:\s+to me)?\??$/i,
  new RegExp(`^(?:who(?:\\s+\\w+)?|(?:did|has|have|was|is) (?:anyone|anybody|someone|somebody))\\s+(?:sa(?:id|y)|t(?:old|ell) (?:me|us)) (?:to|(?:that )?(?:i|we) should) ${VERB}\\s+(.+?)\\??$`, "i"),
  /^when did (?:i|we) (?:add|put|tick off|cross off|check off)\s+(.+?)(?:\s+(?:on|to|off|from)\s+(?:my|our|the)\b.*)?\??$/i,
];
const NO_TITLE = /^(?:there|any|anything|something|some|that|this|these|those|it|the (?:new|last|latest|same|restaurants?|places?|books?|films?|movies?|shows?)|a|an|more|everything|all|my|items?|things?)\b/i;

/** The words of a title that they ask about. None when it is "that film" or "anything". */
function titleIn(question: string): string[] {
  const title = TITLE_IN.map((pattern) => pattern.exec(question)?.[1]).find((found) => found !== undefined);
  return title === undefined || NO_TITLE.test(title) ? [] : telling(title);
}

const WHETHER = /^(?:have|has|had|did|do|does|was|were|am|is|are|should|can|could)\b/i;
const WHO = /^who\b|^(?:have|has|did|does|was|is) (?:anyone|anybody|someone|somebody)\b/i;
const WHICH_LIST = /\b(?:which|what) (?:of (?:my|the|our) )?lists?\b/i;

/** What was found in a question so far. */
export interface QuestionParts {
  names: readonly AskedName[];
  /** Names that nothing in the log goes by. */
  unknown: readonly string[];
  /** Other words to look for. */
  words: readonly string[];
  /** It names a day, a month or the like. */
  dated: boolean;
}

/** What a question wants to know about your lists. Null when it is about something else. */
export function listsAsked(asked: string, lists: readonly KnownList[], parts: QuestionParts): AskedLists | null {
  // Otherwise "show me" would be about shows.
  const question = asked.replace(/\bshow (?:me|us)\b/gi, " ").replace(/\s+/g, " ").trim();
  const spoken = spokenOf(question, lists);
  const by = !BY_ME.test(question) && (RECOMMENDED.test(question) || TOLD_TO.test(question) || (TOLD_OF.test(question) && (spoken !== null || WHAT_THEY_KEEP.test(question))));
  const named = parts.names.some((name) => name.kind !== "person");
  const someone = parts.names.some((name) => name.kind === "person");
  const top = howMany(question) ?? (IS_FIRST.test(question) ? 1 : null);

  const about = ({ on, missing = null, sure, top }: { on: string[]; missing?: string | null; sure: boolean; top: number | null }): AskedLists => {
    const title = named ? [] : titleIn(question);
    const left = wordsLeft([...new Set([...parts.words, ...title])], question, on, lists);
    const unknown = parts.unknown.filter((name) => words(name).some((word) => left.includes(word)));
    const passedOver = title.filter((word) => left.includes(word) && !unknown.some((name) => words(name).includes(word)));
    if (passedOver.length > 0) unknown.push(passedOver.join(" "));
    const something = named || unknown.length > 0;
    const after = WHO.test(question) && by ? "who" : /^when\b/i.test(question) ? "when" : !something ? "what" : WHICH_LIST.test(question) ? "where" : WHETHER.test(question) ? "whether" : "what";
    const done = TICKED_OFF.test(question) ? true : NOT_YET.test(question) ? false : (spoken || by) && (SAID_DONE.test(question) || DID_IT.test(question)) ? true : null;
    const sort = SORTS.find(([said]) => said.test(question))?.[1] ?? null;
    return { after, on, missing, sure, by, done, added: PUT_THERE.test(question), top, sort, words: left, unknown };
  };

  if (spoken) return about({ ...spoken, sure: true, top: top ?? (THE_FIRST.test(question) ? 1 : null) });
  if (by) return about({ on: FOR_ME_TO.test(question) ? fitting(question, lists.filter(isToDo)) : [], sure: false, top });
  if (ADDED.test(question) || TICKED_OFF.test(question)) return about({ on: fitting(question, TICKED_OFF.test(question) ? lists.filter((list) => list.ticksOff) : lists, namesList), sure: true, top });
  if (IN_THE_MIDDLE.test(question) && !WAS_SO.test(question)) {
    const on = fitting(question, lists.filter(isUnderWay));
    if (on.length > 0) return about({ on, sure: false, top: null });
  }
  if (STILL_TO.test(question) && !/^when\b/i.test(question) && !(WAS_SO.test(question) && (parts.dated || !WANTED_IT.test(question)))) {
    const on = toDo(question, lists);
    if (on.length > 0) return about({ on, sure: !named, top: null });
  }
  if ((NOT_SO_FAR.test(question) && !someone && !named) || FOR_IDEAS.test(question)) {
    const on = fitting(question, lists.filter(isToDo));
    if (on.length > 0) return about({ on, sure: true, top: null });
  }
  // "The best film I saw last year" is a matter for the log.
  if (FAVORITE.test(question) && !/\bleast fav/i.test(question) && (!parts.dated || /\bas (?:my |a )?favou?rites?\b/i.test(question)) && !someone) {
    const { on, one } = favorites(question, lists);
    if (on.length > 0) return about({ on, sure: false, top: top ?? (one ? 1 : null) });
  }
  return null;
}

/** The words that are left to look for on the lists: "chicago", and not "want", "try" or what a list is called. */
function wordsLeft(found: readonly string[], question: string, on: readonly string[], lists: readonly KnownList[]): string[] {
  const meant = lists.filter((list) => on.includes(list.name));
  const called = [...(SPEAKS_OF_ONE.test(question) ? telling(CALLED.exec(question)?.[1] ?? "") : []), LEFT_TO.exec(question)?.[1]?.toLowerCase()];
  return found.filter((word) => !LIST_TALK.has(word) && !(/^\d$/.test(word) && howMany(question) !== null) && !DOING.test(word) && !WHAT_THEY_KEEP.test(word) && !called.includes(word) && !meant.some((list) => likeness(word, list) > 0));
}
