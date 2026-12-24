import { calledBy, isAlsoAWord, literally, namedIn } from "@forget-me-not/schema";
import { SMALL, words } from "./match.ts";
import { isShortName } from "./shortNames.ts";
import { stem } from "./signals.ts";

/**
 * Which screenshots of a day belong to an entry: the chat with Omar about his
 * tent, on the evening you wrote that he is lending it to you. What is written
 * in one is held against what you told, by rules alone: no database, no network,
 * and no model, since a chat has words of other people in it. None of it is kept.
 *
 * Whom a chat is with and what it is about are two things. You write to your
 * best friend every day, and most of that has nothing to do with the evening
 * you told of. So a name alone is never enough, and neither is what an article
 * happens to have in common with a note.
 *
 * A screenshot says nothing about who was there or where you were. Whoever is in
 * a chat is somewhere else.
 */

export interface Shot {
  /** When it was taken, in hours since that day began. */
  hour: number;
  /** What is written in it. Empty when nothing is, or nobody could read it. Null when nobody can say just now. */
  lines: readonly string[] | null;
  /** What it was taken of, where the name of the file says so: "Messages". */
  app?: string | null;
}

export type SortOfThing = "place" | "town" | "dish" | "work";

/** An entry, as far as it matters for what was on your screen. */
export interface Told {
  /** What each of its notes says, and when it was written. Null for a note from another day. */
  notes: readonly { words: string; hour: number | null }[];
  /** Everybody on it, each with all the names they go by. */
  people: readonly (readonly string[])[];
  /** The places, dishes and titles on it, each with all the names it goes by. */
  things: readonly { names: readonly string[]; sort: SortOfThing }[];
  /** Those you said are of it, and those you said are not, by their place among the screenshots. */
  its?: readonly number[];
  notIts?: readonly number[];
  /** Those it has, and those that are asked about. They stay as long as nothing can be read in them that says otherwise. */
  has?: readonly number[];
  asked?: readonly number[];
}

/** By their place among the screenshots. */
export interface OfIt {
  its: number[];
  /** They may be, and only you can say. */
  ask: number[];
}

/** From here on it is taken for granted, and from here on it is worth a question, close to when it was written and at any time that day. */
const [SURE, WORTH_ASKING, WORTH_ASKING_LATER] = [2.5, 1.5, 2];
/** The same when all they have in common is words, or when it is a page you looked up after you had written. */
const SURE_BY_WORDS = 3;
/** Around when a note is written there are screenshots for it: so many hours before, and so many after. */
const [BEFORE, AFTER] = [2, 1];
/** Taken so close to it, one may be what made you write. */
const CLOSE = 1;
/** The same for one in which nothing can be read. */
const RIGHT_BEFORE = 10 / 60;
/** So close to each other, several are of one chat or one page. */
const IN_A_ROW = 5 / 60;
/** Two texts have more in common by accident when one of them is long. */
const LONG = 150;
/** What is noted down in the middle of the night is still about that day. */
const NEXT_MORNING = 30;

const listOf = (text: string) => new Set(text.split(/\s+/).filter(Boolean).map(stem));

/** Words that are in any chat and on any page. That both have one of them says nothing. */
const SAYS_NOTHING = listOf(`
  able above across act actual actually add afraid again against age ages ago ahead ain air all almost alone along already alright also although always amazing among another answer any anybody anymore anyone anything anyway app
  appear apparently are area aren around arrive ask attention average awesome away awful awkward
  back bad badly bare barely base basic basically beautiful became because become been began begin behind being believe below beside best better between beyond big bit black blue board block body both bottom break bright bring broke
  broken brought brown btw build built bunch burn busy but
  call came can cannot care careful carry case catch caught change check choose chose clean clear clearly click close closed collect color come common complete completely contact continue control cool copy corner could
  couldn count couple cover crazy create cross crowd cry current cut cute cuz
  daily dark date day dead deal decide deep def definitely depend design did didn die died different differently difficult direct direction dirty discover does doesn doing don done double doubt down drop dry due during
  each early earlier easily easy edge either else empty end enjoy enough entire entirely especially even event ever every everybody everyone everything everywhere exact exactly example excited exist expect experience explain extra
  extremely
  face fact fail fair fall fallen false far fast favorite fear feel feet fell felt few fight figure fill final finally find fine finish first fit fix fixed flat fly follow foot force forever forget forgot form former forward found
  four free frequent fresh friend from front full fun funny further future
  gave general get give glad goes going gone gonna good got gotta grab great green grew ground group grow guess guy
  haha hair half hand hang happen happy hard hasn hate have haven head hear heard heavy held hello help here hey hidden high him his hit hold honest honestly hope hopefully hot hour how however huge hundred hurry hurt
  idea idk image imagine imo immediately important impossible include incredible incredibly inside instead interest interested interesting into isn issue item its
  join joke just keep kept kill kind kinda knew know known lack laid land large last late lately later laugh lay lead lean learn least leave left less let level lie life lift light like likely limit line link list listen literally
  little live lmao local lol long look loose lose loss lost lot loud love low luck lucky
  made main make manage many march mark massive match matter may maybe mean meant measure meet member mention mess middle might mile mind mine minor minute miss mistake mix moment month mood more most mouth move much must myself
  name narrow national natural near nearly necessary need nervous never new next nice nobody none nope normal not note nothing notice now nowhere number obviously odd off offer often okay old omg once one ones online only onto
  open option order ordinary original other ought our out outside over overall own
  pain pair part particular pass past patient pay peace people per perfect perfectly perhaps person pick piece place plain plan plenty plus point position possible possibly post power practically practice prefer prepare present
  press pretty previous probably problem process produce product promise proper properly proud prove public pull pure purpose push put
  question quick quickly quiet quit quite raise ran rang range rare rate rather reach react read ready real realize really reason receive recent record recently recommend red regular relate relax release remain remember remind reply
  report require respect rest result return rich ride right ring rise risk roll rough round row rude ruin rule run rush
  sad safe said same sat save saw say scared second secret see seem seen self sell send sense sent separate series serious seriously serve service set settle several shake shame shape share sharp she shock shoot short should
  shouldn show shut sick side sign silent silly similar simple simply since single sit situation six size slight slightly slow slowly small smart smell smile smooth soft solid solve some somebody somehow someone something
  sometimes somewhat somewhere soon sorry sort sound space speak special spend spent split spoke spot spread staff stand standard star stare start state stay steal step stick still stood stop story straight strange stress stretch
  strike strong struggle stuck stuff stupid style such sudden suddenly suggest suit summer super support suppose sure surprise surprised sweet switch
  take taken talk target task taste tbh tear tell terrible text than thank that their them then there these they thick thin thing think third this tho those though thought through throw tight time tiny tip tired title today together
  told tomorrow tone tonight too took top total totally touch tough toward track trade treat tried trip trouble true truly trust truth try turn twice two type typical
  ugh ugly under understand unless unlike until unusual upon upset use used useful usual usually various very via vibe view visit voice vote
  wait wake walk wall wander want warn was wasn waste watch way weak wear week weekend weird welcome well went were weren west wet what whatever when whenever where whether which while white who whole whose why wide wild will win
  wish with within without woke won wonder wonderful word work world worry worse worst worth would wouldn wow write wrong wrote yeah year yell yellow yep yes yesterday yet you young your yourself yup zero
  monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun january february april june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec
  winter spring
  morning noon afternoon evening night midnight three five seven eight nine ten twenty thirty thousand million percent
  account alert allow article battery browse button chat comment confirm deliver delivered delete detail download draft edit email emoji enter error exit feed file filter follower following history home iphone inbox info instagram
  facebook whatsapp imessage keyboard load location log login logo mail map menu message mobile mode mute network notification page password phone photo pin play popular preview privacy profile refresh remove request reviews rcs
  scan screen screenshot scroll search section select settings signal skip sms speaker sponsored status submit subscribe swipe tab tag tap term thread translate trending typing unread update upload url user username verified
  verify version video voicemail volume website wifi window com http https www net org html
`);

/** What people do and talk about on any day. Next to somebody's name it says something all the same: "Lunch at noon?" */
const EVERYDAY = listOf(`
  breakfast brunch lunch dinner supper coffee tea drink beer wine water food eat ate meal cook snack restaurant bar cafe hungry kitchen table desk seat chair bench bowl plate cup glass bottle box bag
  workout gym shower sleep slept asleep bed nap doctor hospital dentist medicine headache
  kid baby child children family mom mum mommy dad daddy mother father parent sister brother husband wife son daughter grandma grandpa aunt uncle cousin girl boy woman women man men boyfriend girlfriend partner mate neighbor bday
  house apartment room door floor stairs street road city town downtown yard garden park beach lake river mountain sea pool tree flower garage basement bathroom
  school class college teacher office job boss team meeting manager project company business computer laptop paper key club church library museum bank market hotel airport
  car drive drove bus train flight plane bike boat uber store shop buy bought paid money price cost cash card sale dollar cheap expensive
  clothes shirt dress shoe shoes jacket
  movie film episode season scene book chapter song music game party birthday picture pic television
  weather rain snow cold warm sunny wind storm ice fire
  dog cat pet bird
  christmas holiday vacation gift
  fridge freezer oven stove pan pot sink score goal cancel
`);

const isRead = ({ lines }: Shot) => lines?.some((line) => /\p{L}{2}/u.test(line)) === true;
/** A sum or the number of a house may well be the same one. A year or a round number is everywhere, and half past eight is every day. */
const isTellingNumber = (word: string) => /^\d{3,}$/.test(word) && !/^(?:19|20)\d\d$|00$/.test(word);
const isLikeATime = (word: string) => /^(?:1[0-2]|[1-9])[0-5]\d$/.test(word);
const isTelling = (word: string) => (/\d/.test(word) ? isTellingNumber(word) : word.length >= 3 && !SMALL.has(word));

/** Letters that look alike are taken for each other where a picture is read: "Lucer0", "Redrnoor". */
const alike = (word: string) => (/^\d+$/.test(word) ? word : word.replace(/rn/g, "m").replace(/0/g, "o").replace(/[1|]/g, "l"));

interface Subjects {
  telling: Set<string>;
  everyday: Set<string>;
}

/** The words of a text that say what it is about, apart from those of any day. */
function subjectsOf(text: string): Subjects {
  const all = new Set(words(text).filter(isTelling).map(stem));
  const its = [...all].filter((word) => !SAYS_NOTHING.has(word));
  return { telling: new Set(its.filter((word) => !EVERYDAY.has(word))), everyday: new Set([...all].filter((word) => EVERYDAY.has(word))) };
}

/** A chat, all the chats there are, something to read, what somebody put up for everyone, or any other page. */
type Sort = "chat" | "chats" | "reading" | "post" | "page";

/** The months by their number, the way they stand on tickets and between old messages here and elsewhere. */
const MONTHS = [
  "jan(?:uary|uar|eiro|vier)?|ene(?:ro)?|gennaio", "feb(?:ruary|ruar|rero|braio)?|fev(?:ereiro|rier)?", "mar(?:ch|zo|co|s)?|marz", "apr(?:il|ile)?|abr(?:il)?|avr(?:il)?", "may(?:o)?|mai(?:o)?|maggio", "june?|juni?o?|juin|giugno",
  "july?|juli?o?|juillet|luglio", "aug(?:ust)?|ago(?:sto)?|aout", "sept?(?:ember|iembre|embre|tembre)?|set(?:embro|tembre)?", "oct(?:ober|ubre|obre)?|out(?:ubro)?|okt(?:ober)?|ott(?:obre)?", "nov(?:ember|iembre|embro|embre)?", "dec(?:ember|embre)?|dez(?:ember|embro)?|dic(?:iembre|embre)?",
];
const MONTH = MONTHS.map((names, at) => `(?<m${at + 1}>${names})`).join("|");
const DATES = [new RegExp(`\\b(?:${MONTH})\\.? (?<day>\\d{1,2})(?:st|nd|rd|th)?\\b(?![:%])`, "giu"), new RegExp(`(?<![\\d:.])(?<day>\\d{1,2})(?:st|nd|rd|th|\\.|º)? (?:de |of )?(?:${MONTH})\\b`, "giu")];

/** The days that some words name, without the year: "12-22". */
function daysIn(text: string): string[] {
  const bare = text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  return DATES.flatMap((form) => [...bare.matchAll(form)]).map(({ groups = {} }) => `${MONTHS.findIndex((_, at) => groups[`m${at + 1}`]) + 1}-${Number(groups.day)}`);
}

const SAYS_TODAY = /\b(?:tonight|today|this (?:morning|afternoon|evening)|hoje|hoy|heute|aujourd'hui|ce soir|stasera|oggi)\b/i;
/** It is about another day, and says so: another film at the same cinema next week, messages from years ago. An article only says when it was printed. */
function isOfAnotherDay(text: string, day: string | null, sort: Sort): boolean {
  const days = daysIn(text);
  if (days.length === 0 || sort === "reading" || SAYS_TODAY.test(text)) return false;
  const [, month, date] = (day ?? "").split("-").map(Number);
  return !days.includes(`${month}-${date}`);
}

/** What is written in a screenshot, taken apart once for all entries. */
interface Page {
  sort: Sort;
  isGroup: boolean;
  isOfAnotherDay: boolean;
  /** It says that it is for that very day. */
  isToday: boolean;
  /** Whom a chat is with, or what a page is called. */
  top: readonly string[];
  /** The rest, without the phone's own line at the very top. */
  lines: readonly string[];
  text: string;
  /** Its words in a row, and all of them, to see at once that one is not in it. */
  row: readonly string[];
  all: ReadonlySet<string>;
  subjects: Subjects;
  /** What it says in its first lines is what it is about. */
  head: ReadonlySet<string>;
}

const CHAT_APP = /^(?:messages?|messaging|messenger|whatsapp|signal|telegram|discord|slack|viber|line|wechat|kakaotalk|teams|google chat|threema)\b/i;
const IN_A_CHAT =
  /^(?:i?message|rcs(?: message)?|(?:text|chat|sms|signal|enter|type a|write a|send a?) ?message.*|message (?:[.…]{1,3}|[#@\p{L}][^ ]*)|message[.…]{1,3}|aa|delivered|read(?: (?:yesterday|today|\d).*)?|online|active (?:now|\d.*ago)|last seen\b.*|typing.*|mensagem|mensaje|nachricht|messaggio|en línea|en ligne|visto por último.*|últ\. vez.*|zuletzt online.*|vu à .*|digitando.*|escribiendo.*)$/iu;
const ALL_CHATS = /^(?:(?:google )?messages|chats|all chats|conversations|direct messages|whatsapp)$/i;
const TO_READ = /\b\d{1,3} min(?:ute)?s? read\b|\b(?:continue|keep) reading\b|^read more$|\bcomments are closed\b|\bfree articles?\b|^reviewed by\b|^by \p{Lu}[\p{L}.'’-]+(?: \p{Lu}[\p{L}.'’-]+)+$/iu;
const FOR_EVERYONE = /\b\d[\d.,]*\s?[KM]?\+? (?:views?|likes?|shares|followers|subscribers|comments|reposts|upvotes)\b|\bliked by\b|\bshared [\d.,]+[KM]? times\b|\bsubscribe\b|^\d[\d.,]*[KM]$/i;

/** The phone's own line at the very top: the time, the signal, the battery, and how many messages are new. */
const isOfThePhone = (line: string) => !/\p{L}{3}|^\p{Lu}\p{Ll}$|^FT$/u.test(line.replace(/\b(?:LTE|VoLTE|VoWiFi|Wi-?Fi|UWB?|[ap]\.?m\.?)\b/gi, ""));
/** Several people: "Dana, Theo". And several that can be nothing but the members of a chat: "Dana, Theo, You", "Dana, Theo +3". */
const SEVERAL = /\p{L},\s*(?:\p{L}|\+\s?\d)|\+\s?\d+$/u;
const MEMBERS = /^\p{Lu}[^,]*(?:, ?\p{Lu}[^,]*)*(?:, ?(?:You|Me)|,? ?\+ ?\d+)$/u;

function pageOf(shot: Shot, day: string | null): Page | null {
  if (!shot.lines || !isRead(shot)) return null;
  const from = Math.max(0, shot.lines.findIndex((line) => !isOfThePhone(line)));
  const all = shot.lines.slice(from).map((line) => line.trim());
  // "8:30" is what somebody means who writes "asleep by 830".
  const row = words(all.join("\n").replace(/\b(\d{1,2})[:.](\d\d)\b/g, "$1$2"));
  const isAny = (what: RegExp) => all.some((line) => what.test(line));
  const isOfSeveral = (what: RegExp) => all.slice(0, 2).some((line) => what.test(line));
  const isChat = CHAT_APP.test(shot.app ?? "") || isAny(IN_A_CHAT) || isOfSeveral(MEMBERS);
  const sort: Sort = ALL_CHATS.test(all[0] ?? "") ? "chats" : isAny(FOR_EVERYONE) ? "post" : isAny(TO_READ) ? "reading" : isChat ? "chat" : row.length > LONG ? "reading" : "page";
  const isGroup = sort === "chat" && isOfSeveral(SEVERAL);
  const top = all.slice(0, isGroup ? 2 : 1);
  const text = all.join("\n");
  // Words that were read in two parts, "Do ncaster", are looked for as one, too.
  const parts = all.flatMap((line) => words(line).map((word, at, its) => word + (its[at + 1] ?? "")));
  // Whom it is with is no subject. "Chef Marisela" is called that in every line.
  const names = new Set(sort === "chat" ? words(top.join("\n")) : []);
  const said = row.filter((word) => !names.has(word)).join(" ");
  const isAnother = isOfAnotherDay(text, day, sort);
  return {
    sort,
    isGroup,
    isOfAnotherDay: isAnother,
    isToday: SAYS_TODAY.test(text) || (daysIn(text).length > 0 && !isAnother),
    top,
    lines: all.slice(top.length),
    text,
    row,
    all: new Set([...row, ...parts].flatMap((word) => [word, alike(word)])),
    subjects: subjectsOf(said),
    head: subjectsOf(all.slice(0, 3).join("\n")).telling,
  };
}

/** Whether somebody is named in some lines. "Will" and "May" are mostly words, and count only by themselves on a line. */
function isNamed(names: readonly string[], lines: readonly string[]): boolean {
  return lines.some((line) => namedIn(line, names).some((name) => !isAlsoAWord(name) || line.replace(/[^\p{L}]+/gu, "") === name));
}

const RECIPE = /\b(?:serves|servings|ingredients?|ingredientes|ingrédients|zutaten|prep(?: time)?|cook(?:ing)? time|tbsp|tsp|cups?|preheat|makes \d+|rende \d+|modo de preparo)\b/i;

/** As `words` has them, without accents and without "'s", but with their capitals. */
const plain = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/['’]s\b/gi, "");
const NO_WORD = "[^\\p{L}\\p{N}]+";
const letters = (text: string) => alike(words(text).join(""));

/** "Corn Hall Events" and "Old Dairy Natural Yogurt" are called something else than the hall and the dairy. */
function isPartOfAnother({ 0: name, index, input }: RegExpExecArray): boolean {
  const [before = "", after = ""] = [input.slice(0, index).split("\n").at(-1), input.slice(index + name.length).split("\n")[0]];
  // In capitals throughout, there is no telling.
  if (name === name.toUpperCase()) return false;
  return /(?<!\b(?:The|At|In|To|From|By|Near))(?<=\b\p{Lu}[\p{L}'’-]*) $/u.test(before) || /^ (?:& |and )?\p{Lu}\p{L}/u.test(after);
}

/** What it takes for a recipe to be the one of that evening: it was made, and not ordered. */
const WAS_MADE = /\b(?:made|make|making|cook(?:ed|ing|s)?|bak(?:ed|ing|es?)|roast(?:ed|ing)|recipe|from scratch|home ?made)\b/i;

/** How much it says that a place, a dish or a title is named in a page, for an entry that says so and so. */
function isCalled(name: string, sort: SortOfThing, { lines, top, text, all, subjects, head }: Page, said: string): number {
  const its = words(name);
  const isOrdinary = subjectsOf(name).telling.size === 0;
  // "Her" and "Home" are in every chat.
  if (its.length === 0 || (isOrdinary && its.length === 1)) return 0;
  const each = [...top, ...lines];
  if (its.length === 1) {
    const [word = ""] = its;
    if (!all.has(word) && !all.has(alike(word))) return 0;
    // "Dune types" is a page about sand. The film stands by itself.
    const isAlone = each.some((line) => letters(line) === alike(word));
    if (sort === "dish") return !isOrdinary && head.has(stem(word)) && RECIPE.test(text) && WAS_MADE.test(said) ? SURE : 1;
    return sort === "place" ? 2 : sort === "work" ? (isAlone ? 1.75 : 0.5) : 1;
  }
  const pattern = its.map(literally).join(`${NO_WORD}(?:the${NO_WORD})?`);
  const found = [...plain(text).matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, "giu"))];
  // "Are you home alone?" is not the film. That is written with capitals.
  const isMeant = ([written]: RegExpExecArray) => written.split(new RegExp(NO_WORD, "u")).every((word) => /^[\p{Lu}\p{N}]/u.test(word));
  if (isOrdinary) return found.some((one) => isMeant(one) && !isPartOfAnother(one)) ? SURE : 0;
  if (found.length > 0) return sort === "dish" || sort === "town" || found.some((one) => !isPartOfAnother(one)) ? SURE : 1.5;
  // "Potato gnocchi in brown butter", and "BlueDoor Kitchen", the way it was read.
  const stems = its.map(stem);
  const isInLine = (line: string) => letters(line).includes(alike(its.join(""))) || holdsAll(new Set(words(line).map(stem)), stems);
  if (each.some(isInLine)) return SURE;
  // "Red Lentil Stew", and you had lentil soup.
  const [part] = [...subjectsOf(name).telling].filter((word) => subjects.telling.has(word));
  return part === undefined ? 0 : head.has(part) ? 1.5 : 1;
}
const holdsAll = (all: ReadonlySet<string>, its: readonly string[]) => its.every((word) => all.has(word));
/** The same by whichever of its names says most. */
const namesThing = ({ names, sort }: Told["things"][number], page: Page, said: string) => Math.max(0, ...names.map((name) => isCalled(name, sort, page, said)));

/** What an entry says, taken apart once for all screenshots. */
interface Said {
  text: string;
  row: readonly string[];
  subjects: Subjects;
  /** Everybody on it, with what the note calls them: "bash" for Bashir. */
  people: readonly (readonly string[])[];
  /** Who and where count by themselves, and not once more as words. */
  names: ReadonlySet<string>;
  sums: ReadonlySet<number>;
}

function saidIn({ notes, people, things }: Told): Said {
  const text = notes.map(({ words: said }) => said).join("\n");
  const row = words(text);
  const isShortFor = (word: string, [first = ""]: readonly string[]) => word !== first && ((word.length >= 3 && first.startsWith(word)) || isShortName(word, first));
  const called = people.map((names) => [...new Set([...names.flatMap(calledBy), ...row.filter((word) => names.some((name) => isShortFor(word, words(name))))])]);
  return { text, row, subjects: subjectsOf(text), people: called, names: new Set([...called.flat(), ...things.flatMap(({ names }) => names)].flatMap(words).map(stem)), sums: sumsIn(text) };
}

const SUM = /[$£€]\s?(\d[\d,]*(?:\.\d\d)?)|(\d[\d,]*(?:\.\d\d)?)\s?(?:[$£€]|(?:dollars?|bucks|quid|pounds?|euros?|usd|gbp|eur)\b)/gi;
/** What something cost, without the cents. Small ones are the price of anything. */
const sumsIn = (text: string) => new Set([...text.matchAll(SUM)].map(([, one, other]) => Math.floor(Number((one ?? other ?? "").replaceAll(",", "")))).filter((sum) => sum >= 20));

const WEEKDAY = /\b(?:mon|tue|tues|wed|wednes|thu|thurs|fri|sat|satur|sun)(?:day)?\b,?/gi;
/** Another day than the one it was taken on. */
const ANOTHER_DAY = /\b(?:tomorrow|tmrw|tmr|yesterday|amanhã|mañana|morgen|demain|domani|next (?:week|month|year|time)|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)\b/iu;
/** When something was sent, by itself on a line or at the end of one. */
const SENT_AT = /(?:^|(?<!\b(?:at|by|for|from|til|till|until|around|about|@))\s)(?:(?:today|read|delivered|last seen today)(?: at)? )?\d{1,2}[:.]\d\d(?:\s?[ap]\.?m\.?)?(?:\s*(?:w\/|v{1,2}|[^\p{L}\d?]+))*$/iu;
const A_TIME = /(?<![\d$£€.,:])(\d{1,2})(?:[:.](\d\d))?(?:\s?([ap])\.?m\b\.?|\s?(h)\b)?(?![\d%]|[.:,]\d)/gi;
/** "630?", "1230 at yours", "so 715". */
const IN_ONE = /(?<![\d$£€.,:#])(1[0-2]|[1-9])([0-5]\d)(?=\s?\?|\s(?:at|tonight|today|then|sharp|works)\b)|(?<=\b(?:at|by|for|from|til|till|until|around|about|so|say) )(1[0-2]|[1-9])([0-5]\d)\b(?!\s?(?:[$£€%]|dollars|bucks|people|plates|miles?|km|ft|lbs?))/gi;
const BEFORE_A_TIME = /(?:\b(?:at|by|for|from|til|till|until|around|about|before|after)|@)\s*$/i;

/** The times of that day that some words name, in hours. "8?" may be in the morning and in the evening. */
function timesIn(line: string): number[] {
  if (ANOTHER_DAY.test(line)) return [];
  const said = line.replace(IN_ONE, (_, hour, minutes, other, others) => `${hour ?? other}:${minutes ?? others}`);
  return [...said.matchAll(A_TIME)].flatMap((found) => {
    const [all, hours, minutes, half, isHour] = found;
    const [hour, past] = [Number(hours), Number(minutes ?? 0) / 60];
    const [before, after] = [said.slice(0, found.index), said.slice(found.index + all.length)];
    if (hour > 24 || past >= 1 || !(minutes || half || isHour || BEFORE_A_TIME.test(before) || /^\s*\?/.test(after))) return [];
    if (half) return [(hour % 12) + (half.toLowerCase() === "p" ? 12 : 0) + past];
    return hour > 12 || hour === 0 ? [hour + past] : [hour + past, hour + 12 + past];
  });
}

/** For the notes that were written later that day, or on another one, until when what they tell of can have been. */
const untilOf = ({ notes }: Told) => Math.max(...notes.map(({ hour }) => hour ?? NEXT_MORNING));
const isBetween = (hour: number, { hour: from }: Shot, told: Told) => hour >= from + 0.1 && hour <= untilOf(told) + 0.25;

const THAT_DAY = /\btonight\b|\bstill on\b|\b(?:later|today|now)\s?\?|\b(?:on my way|omw|coming over|come over|be there|almost there|i[’']?m (?:here|outside)|running late|see (?:you|u|ya) (?:there|soon|in)|save me (?:a|the)|\d+ min(?:s|utes)?(?: late| away)?!)/i;
/** Whether they agree on something for that day: "8?", "still ok for 7.30?", "u free tonight?" */
const isAgreed = ({ lines }: Page, shot: Shot, told: Told) =>
  untilOf(told) >= shot.hour && lines.map((line) => line.replace(SENT_AT, "")).some((line) => (!ANOTHER_DAY.test(line) && THAT_DAY.test(line)) || timesIn(line).some((hour) => isBetween(hour, shot, told)));

const BOOKED = /\b(?:tickets?|reservation|reserved?|reserva|booking|booked|party of|seats?|admit|boarding|gate|check-?in|confirmed|invited|rsvp|doors|showtime|appointment)\b/i;
/** A ticket or a table for a time between when it was taken and when it was told. */
const isBooked = ({ sort, text, top, lines, isToday }: Page, shot: Shot, told: Told) =>
  sort === "page" && BOOKED.test(text) && isToday && [...top, ...lines].some((line) => timesIn(line.replace(WEEKDAY, "")).some((hour) => isBetween(hour, shot, told)));

const WORKOUT = /\b(?:pace|elev(?:ation)?\.? gain|avg\.? (?:hr|heart rate|pace|speed)|moving time|relative effort|cadence|splits)\b|\/(?:km|mi)\b/i;
/** What people call it, and what the page of it says. */
const SPORTS: readonly [RegExp, RegExp][] = [
  [/\b(?:run|ran|runs|running|jog(?:ged|ging)?|parkrun|marathon|treadmill|\d+k)\b/i, /\b(?:run|treadmill)\b/i],
  [/\b(?:ride|rode|bik(?:e|ed|ing)|cycl(?:e|ed|ing)|peloton)\b/i, /\b(?:ride|cycling|bike)\b/i],
  [/\b(?:swim|swam|swum|swimming|laps|lengths)\b/i, /\b(?:swim|pool|laps)\b/i],
  [/\b(?:hik(?:e|ed|ing)|trail|summit)\b/i, /\bhike\b/i],
  [/\b(?:walk(?:ed|ing)?|stroll(?:ed)?)\b/i, /\bwalk\b/i],
];
/** The run you wrote about, as your watch has it. */
const isThatWorkout = ({ text }: Page, { text: said }: Said) => WORKOUT.test(text) && SPORTS.some(([told, its]) => told.test(said) && its.test(text));

const OVER = /^(?:final(?: score)?|ft|full[ -]time|f\/\w+|final\/\w+)$/im;
/** "Won 4-2", and the page has the four and the two next to the teams. */
function isThatScore({ text, top, lines }: Page, { text: said }: Said): boolean {
  if (!OVER.test(text)) return false;
  const numbers = new Set([...top, ...lines].flatMap((line) => line.match(/^\d{1,3}$|\b\d{1,3}(?=\s?[-–]\s?\d{1,3}\b)|(?<=\b\d{1,3}\s?[-–]\s?)\d{1,3}\b/g) ?? []));
  return [...said.matchAll(/(?<![\d/-])(\d{1,3})\s?[-–]\s?(\d{1,3})(?![\d/-])/g)].some(([, one = "", other = ""]) => numbers.has(one) && numbers.has(other));
}

/** Whether both tell it in the same words, three in a row or more: "forgot to spin". */
function samePhrase({ row: mine }: Said, { row: its, sort }: Page): number {
  const isEmpty = (word: string) => SMALL.has(word) || word.length < 3;
  const runs = new Set(its.map((_, at) => its.slice(at, at + 3).join(" ")));
  const shared = mine.map((_, at) => mine.slice(at, at + 3)).filter((run) => run.length === 3 && runs.has(run.join(" ")) && run.filter((word) => !isEmpty(word)).length > 1);
  if (shared.some((run) => run.some((word) => isTelling(word) && !SAYS_NOTHING.has(stem(word))))) return 1.5;
  return shared.length > 0 && sort !== "reading" ? 1 : 0;
}

interface Common {
  /** How much there is that says whom it is with, and how much says what it is about. */
  who: number;
  about: number;
  /** It is with somebody on the entry, and nobody else. */
  isWith: boolean;
  /** The very place, dish or title is what the page is about. */
  isOnThing: boolean;
  /** Something was to be between when it was taken and when it was told. */
  isPlanned: boolean;
  /** There is nothing but words that are in both. */
  isWords: boolean;
}

const NOTHING: Common = { who: 0, about: 0, isWith: false, isOnThing: false, isPlanned: false, isWords: true };

/** What an entry and a screenshot have in common. */
function inCommon(told: Told, said: Said, page: Page, shot: Shot): Common {
  const { sort, isGroup, top, lines, subjects: its, head } = page;
  const isTop = (names: readonly string[]) => top.some((line) => namedIn(line, names).length > 0 && (sort === "chat" || isGroup || names.some((name) => letters(name) === letters(line))));
  const inTop = said.people.filter(isTop).length;
  const inText = said.people.filter((names) => !isTop(names) && isNamed(names, lines)).length;
  const isWith = inTop > 0 && !isGroup;
  const who = isWith ? 1.5 : Math.min(1.5, inTop + inText === 0 ? 0 : 0.75 + 0.25 * (inTop + inText));

  const things = told.things.map((thing) => namesThing(thing, page, said.text));
  // Where a chat is about work, everybody in it is from there.
  const inChatTop = sort === "chat" ? told.things.filter(({ names }) => names.some((name) => top.some((line) => holdsAll(new Set(words(line)), words(name))))).length : 0;
  const isShared = (word: string) => !said.names.has(word);
  const telling = [...said.subjects.telling].filter((word) => isShared(word) && (its.telling.has(word) || (word.length >= 6 && page.all.has(word)))).reduce((sum, word) => sum + (/\d/.test(word) && !isLikeATime(word) ? 2 : head.has(word) && sort !== "chat" ? 1.5 : 1), 0);
  const everyday = [...said.subjects.everyday].filter((word) => isShared(word) && its.everyday.has(word)).length;
  // "Fire drill", "heat flow".
  const pairs = new Set(page.row.map((word, at) => `${stem(word)} ${stem(page.row[at + 1] ?? "")}`));
  const pair = said.row.some((word, at) => {
    const both = [stem(word), stem(said.row[at + 1] ?? "")];
    return both.every((one) => (said.subjects.telling.has(one) || said.subjects.everyday.has(one)) && isShared(one)) && both.some((one) => said.subjects.telling.has(one)) && pairs.has(both.join(" "));
  });
  const sum = [...sumsIn(page.text)].some((one) => said.sums.has(one)) ? SURE : 0;
  const isPlanned = (sort === "chat" || isWith) && who > 0 ? isAgreed(page, shot, told) : isBooked(page, shot, told);
  const plan = isPlanned ? (who > 0 && sort === "chat" || isWith ? 1 : 1.5) : 0;
  const named = things.reduce((all, one) => all + one, 0) - 2 * inChatTop;
  const same = Math.max(sum, samePhrase(said, page), isThatWorkout(page, said) || isThatScore(page, said) ? SURE : 0);
  const about = Math.max(0, named) + telling + (pair ? 1 : 0) + same + plan;
  return {
    who: who + (inChatTop > 0 ? 1 : 0),
    about: about + (who > 0 || about > 0 ? Math.min(1, everyday / 2) : 0),
    isWith,
    isOnThing: told.things.some(({ names, sort }) => namesThing({ names: names.filter((name) => words(name).length > 1), sort }, { ...page, top, lines: lines.slice(0, 3), text: [...top, ...lines.slice(0, 3)].join("\n") }, said.text) >= SURE),
    isPlanned,
    isWords: who === 0 && named < 1.75 && same === 0 && plan === 0,
  };
}

/** "Screenshotted the directions": it speaks of one. */
const SPEAKS_OF_ONE = /\bscreen ?(?:shot|cap|grab)/i;

/** Whether it was taken so many hours before one of its notes at most, or so many after. */
const isAround = ({ notes }: Told, { hour: taken }: Shot, before: number, after: number) => notes.some(({ hour }) => hour !== null && hour - taken <= before && taken - hour <= after);
/** How far it is from the note closest to it. */
const farFrom = ({ notes }: Told, { hour: taken }: Shot) => Math.min(...notes.map(({ hour }) => (hour === null ? Infinity : Math.abs(hour - taken))));
const isBeside = (one: Shot, other: Shot) => Math.abs(one.hour - other.hour) <= IN_A_ROW;

interface Judged extends Common {
  much: number;
  /** It was taken around when it was written, or when something was to be. */
  isThen: boolean;
  isSure: boolean;
  isWorthAsking: boolean;
}
const NOT_AT_ALL: Judged = { ...NOTHING, much: 0, isThen: false, isSure: false, isWorthAsking: false };

/** What becomes of what they have in common, by what sort of page it is and when it was taken. */
function judge(told: Told, said: Said, shot: Shot, page: Page): Judged {
  const common = inCommon(told, said, page, shot);
  const { who, about, isWith, isOnThing, isPlanned, isWords } = common;
  const close = isAround(told, shot, CLOSE, CLOSE) ? 0.5 : 0;
  const much = who + about + close - (page.isOfAnotherDay ? 1.5 : 0);
  const isThen = isAround(told, shot, BEFORE, AFTER) || isPlanned;
  // What is there for everyone to read has a word or two in common with anything. It has to be about that very thing.
  const isForEveryone = page.sort === "reading" || page.sort === "post";
  // What you looked up after you had written is mostly about what comes next: the same cinema, another film.
  const isLater = page.sort !== "chat" && !isWith && shot.hour > untilOf(told) + RIGHT_BEFORE;
  const isSure = about >= 1 && much - (isLater ? close : 0) >= (isWords || isLater ? SURE_BY_WORDS : SURE) && !page.isOfAnotherDay && page.sort !== "chats" && page.sort !== "post" && (page.sort !== "reading" || isOnThing);
  return { ...common, much, isThen, isSure, isWorthAsking: isSure || (isThen && much >= WORTH_ASKING) || (much >= WORTH_ASKING_LATER && (!isForEveryone || isOnThing)) };
}

/** For each entry the screenshots that belong to it, and those to ask about, on a day like "2026-12-21". One that you gave to an entry stays there, and none is on two. */
export function whichShots(told: readonly Told[], shots: readonly Shot[], day: string | null = null): OfIt[] {
  const pages = shots.map((shot) => pageOf(shot, day));
  const of = new Map<number, number>();
  for (const [at] of shots.entries()) {
    const said = told.findIndex(({ its }) => its?.includes(at));
    // Immich reads pictures anew now and then, or does not answer. What was put on an entry for its words stays there meanwhile.
    const had = pages[at] ? -1 : told.findIndex(({ has, notIts }) => has?.includes(at) && !notIts?.includes(at));
    if (said >= 0 || had >= 0) of.set(at, said >= 0 ? said : had);
  }

  /** Which one a note that speaks of a screenshot means: the last before it, with those right beside. */
  const meant = told.map((one) => {
    if (!one.notes.some(({ words: said }) => SPEAKS_OF_ONE.test(said))) return [];
    const around = shots.filter((shot) => isAround(one, shot, BEFORE, AFTER / 2));
    const [closest] = around.toSorted((a, b) => farFrom(one, a) - farFrom(one, b));
    return closest ? around.filter((shot) => isBeside(shot, closest)) : [];
  });

  const found = told.map((one, entry) => {
    const said = saidIn(one);
    return shots.map((shot, at): Judged => {
      if (one.notIts?.includes(at)) return NOT_AT_ALL;
      const page = pages[at];
      const isMeant = meant[entry]?.includes(shot) === true && shot.lines !== null;
      if (!page) return { ...NOT_AT_ALL, isWorthAsking: one.asked?.includes(at) === true || isMeant || (shot.lines !== null && isAround(one, shot, RIGHT_BEFORE, RIGHT_BEFORE)) };
      const judged = judge(one, said, shot, page);
      return isMeant ? { ...judged, much: judged.much + 2, isSure: judged.isSure || judged.who + judged.about > 0, isWorthAsking: true } : judged;
    });
  });
  const of1 = (entry: number, at: number) => found[entry]?.[at] ?? NOT_AT_ALL;
  /** The entries it could be of: the one it has most in common with first, and of two alike the one written closer to it. */
  const bestOf = (at: number, isIt: (judged: Judged) => boolean): number[] => {
    const shot = shots[at];
    const far = (entry: number) => (told[entry] && shot ? farFrom(told[entry], shot) : Infinity);
    return told
      .map((_, entry) => entry)
      .filter((entry) => isIt(of1(entry, at)))
      .sort((one, other) => of1(other, at).much - of1(one, at).much || far(one) - far(other) || one - other);
  };

  for (const [at] of shots.entries()) {
    if (of.has(at)) continue;
    const [best, next] = bestOf(at, ({ isSure }) => isSure);
    // "Still on for later?", and you saw her twice that day.
    if (best !== undefined && !(next !== undefined && of1(best, at).much - of1(next, at).much < 0.5)) of.set(at, best);
  }
  // A long chat takes several, and not every one of them says what it is about.
  for (let isMore = true; isMore; ) {
    isMore = false;
    for (const [at, shot] of shots.entries()) {
      if (of.has(at)) continue;
      const beside = [...of].find(([other, entry]) => shots[other] && isBeside(shots[other], shot) && (of1(entry, at).isWith || of1(entry, at).about >= 0.5));
      if (!beside) continue;
      of.set(at, beside[1]);
      isMore = true;
    }
  }

  const maybe = new Map<number, number[]>();
  for (const [at] of shots.entries()) {
    const [best] = of.has(at) ? [] : bestOf(at, ({ isWorthAsking }) => isWorthAsking);
    if (best !== undefined) maybe.set(best, [...(maybe.get(best) ?? []), at]);
  }
  return told.map((_, entry): OfIt => {
    const could = maybe.get(entry) ?? [];
    // One question is about one thing: the likeliest, and those taken right beside it.
    const likely = (at: number) => of1(entry, at).much + (of1(entry, at).isThen ? 0.5 : 0);
    const [first] = could.toSorted((one, other) => likely(other) - likely(one));
    const likeliest = first === undefined ? undefined : shots[first];
    return { its: [...of].flatMap(([at, its]) => (its === entry ? [at] : [])).sort((one, other) => one - other), ask: could.filter((at) => shots[at] && likeliest && isBeside(shots[at], likeliest)) };
  });
}
