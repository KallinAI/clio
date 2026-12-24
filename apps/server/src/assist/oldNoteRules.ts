import { type ExtractedEntry, type ExtractedLink, type ExtractedNote, type LinkRole, ratingIn, type SAID_MEDIA, type WorkMedium } from "@forget-me-not/schema";
import { BLANK, meant, namesOf } from "./fromPhotos.ts";
import { literally, norm, SMALL, words } from "./match.ts";
import type { LogNames } from "./oldNote.ts";
import { isOfTheFood, isPraised, reactionSaid } from "./reaction.ts";
import { isNearly, isSaid } from "./reply.ts";

/**
 * What a small model gets wrong about old notes, put right from the note's own
 * words: a film that was only talked about was not watched, somebody else's
 * book was not read, and "a Thai place downtown" is no name to look up later.
 */

export const sentencesOf = (text: string) => text.split(/\n+/).flatMap((line) => line.split(/(?<=[.!?…]["”'’)]*)(?<!\b(?:Mrs?|Ms|Dr|St|Prof|vs)\.)\s+(?=\S)/)).map((sentence) => sentence.trim()).filter(Boolean);

export type Medium = (typeof SAID_MEDIA)[number];

const count = (text: string) => text.split(/\s+/).filter(Boolean).length;
/** Where somebody goes on to the next thing in the middle of a sentence: "and then", "so we", "but Dale". */
const GOES_ON = /(?<![\p{L}'’])(?:and|so|but|because|then|while|when|until|anyway|oh)\s+(?=(?:[Ii]|we|he|she|they|it|then|there|my|our|the|now|today|tonight|later|after)(?![\p{L}])|\p{Lu}\p{Ll})/gu;
/** Who talks into a phone says a whole day in one sentence, and then only what is right in front of a name is about it. */
const RUNS_ON = 25;
const rightBefore = (before: string, after: string) => {
  if (count(before) + count(after) <= RUNS_ON) return before;
  const last = [...before.matchAll(GOES_ON)].at(-1);
  return last ? before.slice(last.index + last[0].length) : before.split(/(?<=\s)/).slice(-12).join("");
};

/** Every place a name stands in the note, with what is before and after it in its sentence. */
function standsIn(told: string, name: string): { before: string; its: string; after: string; next: string }[] {
  const parts = words(name);
  if (parts.length === 0) return [];
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${name.trim().split(/\s+/).map(literally).join("\\s+")}(?![\\p{L}\\p{N}])`, "giu");
  const sentences = sentencesOf(told);
  return sentences.flatMap((sentence, at) => [...sentence.matchAll(pattern)].map((found) => {
    const after = sentence.slice(found.index + found[0].length);
    return { before: rightBefore(sentence.slice(0, found.index), after), its: found[0], after, next: sentences[at + 1] ?? "" };
  }));
}

/** You may well have been one of these. */
const WITH_YOU = new Set("family everyone everybody team crew gang group people".split(" "));
const LEADS_UP = "(?:(?:my|our|his|her|their|the|a|an|some|this|that|one|other|old|poor|little|two|three|four)\\s+)*(?:\\p{Ll}+er\\s+|sis\\s+|aunt\\s+|uncle\\s+|cousin\\s+|friend\\s+)?$";
const AT_FRONT = new RegExp(`^\\W*(?:(?:and|but|so|then|also|today|tonight|later|earlier|meanwhile|apparently|when|while|because|since|after|before|until|that|who)\\s+)*${LEADS_UP}`, "iu");
const IN_CLAUSE = new RegExp(`(?:[,;:–—(]\\s*|\\b(?:and|but|so|because|since|that|while|when|if|as|then|where|until|before|after|today|tonight|later|earlier|meanwhile)\\s+)${LEADS_UP}`, "iu");
/** "Picked up Omar at six and drove to": what follows somebody who does nothing there. */
const DOES_NOTHING = /^\s*(?:$|[^\p{L}\s'’]|(?:and|or|to|from|for|at|in|on|with|by|off|up|down|out|over|home|there|here|back|again|the|an?|some|my|our|his|her|their|before|after|then|early|late|first|too|as|this|that|it)\b)/iu;
/** "He put his coat on and drove to": who does something in the words that lead up to a name, and what follows that. Null where nobody does. */
export function whoDid(before: string, names: readonly string[]): { isMe: boolean; did: string } | null {
  const people = [...names.flatMap((name) => [name, name.trim().split(/\s+/)[0] ?? ""]).filter((name) => name.length > 2 && !SMALL.has(name.toLowerCase())), ...[...CROWD].filter((one) => !WITH_YOU.has(one))];
  const somebody = people.sort((a, b) => b.length - a.length).map(literally).join("|");
  const last = [...before.matchAll(new RegExp(`(?<![\\p{L}'’])(?:(i|we)|he|she|they|you|u|ya|(${somebody}))(?!\\p{L})`, "giu"))]
    .map(({ 0: found, 1: me, 2: other, index }) => ({ isMe: me !== undefined || /\b(?:me|i|us|(?:my|me)self) and (?:my |our |the )?$/i.test(before.slice(0, index)), other, led: before.slice(0, index), did: before.slice(index + found.length) }))
    // "Took the kids along and drove to" says nothing of what they did.
    .filter(({ isMe, other, led, did }) => isMe || other === undefined || AT_FRONT.test(led) || (IN_CLAUSE.test(led) && !DOES_NOTHING.test(did)) || /^\s+(?:(?:was|were|is|are)\s+)?(?:eating|having|drinking)\b/i.test(did))
    .at(-1);
  return last ? { isMe: last.isMe, did: last.did } : null;
}

// ---------------------------------------------------------------------------
// Films, books and the like
// ---------------------------------------------------------------------------

const TALK_BEFORE =
  /\b(?:discuss(?:ed|ing|ion)?|(?:talk(?:ed|s|ing)?|chat(?:ted|ting)?|argued|debated|raved|raving|gushed|rambled)(?: \w+)? (?:about|abt|over)|(?:is|are|was|were|goes|going|went)(?: all)? on (?:about|abt)|mention(?:ed|s|ing)?|recommend(?:ed|s|ation)?|suggest(?:ed|s)?|(?:told|tell(?:s|ing)?) (?:me|us|him|her|them) (?:\p{L}+ ){0,6}?(?:about|abt)|like (?:in|watching|reading)|remind(?:ed|s) me of|copy of|(?:tell(?:s|ing)?|told|begg?(?:s|ed|ing)?|ask(?:s|ed|ing)?|nag(?:s|ged|ging)?|want(?:s|ed)?|get) (?:me|us|him|her|them|everyone|everybody) to (?:\p{L}+ )?(?:watch|see|read|play|try|listen to|start|finish)|trailers? (?:for|of)|reviews? (?:of|for)|poster|based on|bought|gave|got (?:her|him|them)|brought|tickets (?:to|for)|waiting for|heard (?:about|abt))\b[^.;!?]*$/iu;
const TALK_AFTER = /^["'”’]?\s*(?:trailers?|posters?|soundtrack|tickets|merch|reviews?|costume|theme|quotes?|blog|site|website)\b/i;
const THEIRS = /\b(?:he|she|they)(?:['’]s|['’]re|['’]ll| is| are| was| were| will)?\s+(?:\w+ly |now |also |still |just |been |must |should |wants? to |wanted to |has to |have to |needs? to |might |going to |plans? to )*(?:(?:re-?)?read(?:ing|s)?|watch(?:ing|es|ed)?|see|saw|play(?:ing|s|ed)?|listen(?:ing|s|ed)?(?: to)?|finish(?:ed)?|start(?:ed)?|loves?|hates?|into|obsessed with)\b[^.;!?]*$/i;
const DID_IT = /^(?:(?:i|we|so|then|finally|and)\s+)*(?:saw|watched|read|finished|started|loved|tried|played|heard)\s+(?:it|both|them)\b/i;
/** "A 40 minute recap of The Last of Us", "an article about the dog in The Artist": about it, and not the thing itself. */
const ONLY_ABOUT =
  /\b(?:(?:videos?|clips?|articles?|essays?|recaps?|documentar(?:y|ies)|interviews?|podcasts?|threads?|posts?|lectures?|pieces?|trailers?|parod(?:y|ies)|making|minutes|seconds|scenes?|pictures?|photos?|soundtrack|tickets)\s+(?:\p{L}+\s+){0,3}?(?:about|abt|on|of|from|with|where|how|for|to)|pages? (?:about|abt|on)|the making of|spoilers? (?:for|of))\b[^.;!?]*$/iu;
/** "Clips from it", "the trailer for the new one, then played": what comes last before the name is what was done with it. */
const DONE_WITH = /\b(?:(?:re)?watch(?:ed|ing)|saw|seeing|(?:re-?)?read(?:ing)?|play(?:ed|ing)|listen(?:ed|ing) to|finish(?:ed|ing)|start(?:ed|ing)|put on)\s+(?:(?:the|a|an|my|our|all|most|half|some|more|two|three|four|five|a few|\d+|chapters?|episodes?|games?|rounds?|hands?|pages?|seasons?|of|last|first|next|new|old|whole|rest)\s+)*$/iu;
/** "Gave it one last chance". */
const A_CHANCE = /^\s+(?:one|another|a|its)\s+(?:last |more |second |final |real |proper )*(?:chance|try|shot|go)\b/iu;
/** "Dale had The Sopranos on again", "somebody across from me was watching The Traitors". */
const HAD_ON = /(?:^|\s)(?!(?:i|we|me|us)\s)(?:\p{L}+)\s+(?:had|has|put|puts|left)\s+$/iu;
const SOMEBODY_ELSE = /\b(?:somebody|someone|everybody|everyone|(?:the|a|this|that|some|one) (?:\p{L}+ )?(?:man|woman|guy|lady|girl|boy|kids?|person|couple|teenagers?|neighbou?rs?))\b[^.;!?]*\b(?:watch(?:ing|ed)|read(?:ing)?|play(?:ing|ed)|listen(?:ing|ed))\b[^.;!?]*$|\b(?:find|found|left|leave|caught) (?:him|her|them|(?:the|my|our) \p{L}+)\b[^.;!?]*\b(?:in front of|watching|playing|reading|listening to)\s+(?:the )?$/iu;

/** "And tonight we watched": whatever else somebody wants to see, you did that. */
const I_DID = /(?<![\p{L}'’])(?:i|we)\s+(?:(?:just|finally|then|also|both|all|even)\s+)*(?:(?:re)?watched|saw|(?:re-?)?read|finished|started|played|listened to)\s+(?:(?:the|an?|my|our|half|most|some|more|one|two|three|four|five|six|seven|eight|nine|ten|\p{L}+ty|\d+|first|last|next|few|couple|pages?|chapters?|episodes?|eps?|minutes|hours?|seasons?|rounds?|of)\s+)*$/iu;
/** "Had that song in my head all day": nobody played it. */
const IN_MY_HEAD = /^\s+(?:\p{Ll}+\s+)?(?:stuck )?in my head\b/iu;
/** "Four of the seven had read The Goldfinch", "everyone else had seen it": others did. */
const OTHERS_DID = /\b(?:(?:most|some|half|none|two|three|four|five|six|seven|eight|nine|ten|\d+|few|many) of (?:the|us|them|my|our)|everyone else|everybody else|the others|(?:nobody|no one) (?:else )?)\b[^.;!?]*\b(?:read|seen|watch(?:ed|ing)?|play(?:ed|ing)?|heard|listen(?:ed|ing)?)\b[^.;!?]*$/iu;

/** "Olivia Colman acted circles around everyone": somebody in it, and not what it is called. */
const ACTS = /^(?:\s+(?:\p{L}+ly |also |just |really )*(?:acted|acts|starred|stars (?:as|in)|directed|directs|narrated|narrates|sang|sings|(?:played|plays) (?:the|an?|her|his|him)\b(?! (?:first|second|last|third) ))|['’]s?\s+(?:performance|acting|voice|accent|character|cameo)\b)/iu;

/** "I was watching the Packers lose by three", "watched the Bears game": a team, and not a title. */
const WATCHING = /\b(?:watch(?:ed|ing)?|saw|see|seeing)\s+(?:the\s+|my\s+|our\s+)?$/i;
const A_TEAM = /^\s+(?:games?|match|los(?:e|t|ing)|win(?:ning)?|won|beat(?:ing)?|blow|blew|choke|get (?:beaten|crushed|destroyed)|play (?:the|against))\b/i;

/** "Best show this year" and "That movie we saw": words about something, and not what it is called. */
const NO_TITLE = /^(?:(?:(?:the |my |our )?(?:best|worst|greatest|funniest|saddest|weirdest)|that|this|another|some)\s+(?:\p{Ll}+ )*(?:show|movie|film|book|game|song|album|concert|podcast|episode|series|thing)s?(?:\s+(?:\p{Ll}+|I|\d+))*|the (?:\p{Ll}+ )?ones?(?:\s.*)?)$/iu;
/** "Titanic podcast" where the note has "a podcast about the Titanic": what it was about, made into a name. */
const KIND_OF_WORK = /\b(?:podcasts?|videos?|movies?|films?|shows?|books?|articles?|documentar(?:y|ies)|episodes?|songs?|albums?|games?|clips?|recaps?)\b/iu;
const PLAYED = /\b(?:play(?:ed|ing)|rules|rounds?|won|lost|winn(?:er|ing)|losing|game night|came in (?:first|second|third|last))\b/i;

/** Whether the note says that you did something with it, and not only that it came up. */
function isDone(name: string, told: string, people: readonly string[], what: WorkMedium): boolean {
  if (NO_TITLE.test(name.trim()) && !new RegExp(`["“‘']${literally(name.trim())}`, "iu").test(told)) return false;
  const all = standsIn(told, name);
  const capitals = (told.match(/(?<=[\p{L},]\s)\p{Lu}\p{Ll}/gu) ?? []).length > 0;
  // "Dune: Part Two" for "Dune 2" is a title put right. "Cabin rental" for a cabin someone rented is made up.
  if (all.length === 0 && KIND_OF_WORK.test(name)) return false;
  if (all.length === 0) return !capitals || words(name).some((word) => !SMALL.has(word) && standsIn(told, word).some(({ its }) => /[\p{Lu}\d]/u.test(its)));
  return all.some(({ before, its, after, next }) => {
    // "Brought her lilies": where names have capitals, a title without any is none. Canasta and chess never have one.
    if (!(what === "game" && PLAYED.test(told)) && !/[\p{Lu}\d]/u.test(its) && !/["'“‘]\s*$/.test(before) && (capitals || /\b(?:an?|some|the most)\s+(?:\p{Ll}+\s+)?$/u.test(before))) return false;
    if (ACTS.test(after) || IN_MY_HEAD.test(after) || (WATCHING.test(before) && A_TEAM.test(after))) return false;
    // "The two of us on the train, and then she left and I watched The Chase".
    if (I_DID.test(before)) return true;
    if (OTHERS_DID.test(before)) return false;
    if (DID_IT.test(next) || A_CHANCE.test(after)) return true;
    if (ONLY_ABOUT.test(before) && !DONE_WITH.test(before)) return false;
    if ((HAD_ON.test(before) && /^\s+on\b/i.test(after)) || SOMEBODY_ELSE.test(before)) return false;
    // "Sam brought Catan and explained the rules": a game on the table, and not a present.
    if (what === "game" && /\bbrought\b[^.;!?]*$/i.test(before) && PLAYED.test(told)) return true;
    if (what === "game" && /\b(?:ran|run|running|walked|biked|swam)\b[^.;!?]*$/i.test(before)) return false;
    const byOther = people.some((person) => new RegExp(`(?<!(?:&|and|with|,)\\s+)${literally(person)}(?:['’]s)?\\s+(?:\\w+ly )?(?:is |was )?(?:(?:re-?)?read(?:ing|s)?|watch(?:ing|es|ed)|saw|finished|started)\\s[^.;!?]*$`, "iu").test(before));
    return (DONE_WITH.test(before) || !TALK_BEFORE.test(before)) && !TALK_AFTER.test(after) && !THEIRS.test(before) && !byOther;
  });
}

// ---------------------------------------------------------------------------
// People and places
// ---------------------------------------------------------------------------

/** People without a name are not someone to look up later. */
const CROWD = new Set(
  "family friends friend cousins cousin everyone everybody people guys gang crew team coworkers coworker colleagues colleague group kids kid siblings parents relatives neighbors neighbours neighbor neighbour roommates roommate roomies roomie housemates flatmates buddies buddy pals mates folks others classmates strangers stranger someone somebody twins baby babies toddler toddlers sister brother sisters brothers wife husband daughter daughters son sons niece nephew boyfriend girlfriend partner fiance fiancee boss supervisor teacher students student doctor nurse dentist mother father grandfather grandmother grandchild grandkids grandbaby landlord guy man woman lady boy girl".split(" "),
);
/** Words for somewhere, without its name: "that new Thai place downtown". */
const SOMEWHERE = new Set(
  "actual real place spot restaurant bar cafe pub diner joint bistro bakery home house kitchen garden living dining room backyard yard balcony car train bus work office downtown uptown park beach store shop market supermarket street town city cinema theater theatre club venue gym school church lake airport hotel mall new little tiny small old fancy local nearby same usual night late quiet indie jazz thai italian chinese japanese korean indian mexican french greek vietnamese spanish burger burrito pizza pizzeria sushi taco ramen noodle coffee tapas condo apartment apt flat building basement attic garage lobby hallway porch deck patio couch bedroom bathroom stairs elevator parking lot hospital clinic pharmacy bank doctor dentist library pool center centre station museum hall path trail pantry field court rink stadium salon bakery no sign name own ours my parents neighbors neighbours next door corner block neighborhood neighbourhood river riverside lakefront waterfront boardwalk creek bridge woods forest mountain mountains hill hills campus farm farmers".split(" "),
);
/** The same, but these are also what a bar may be called: only without a capital do they say what it was. */
const SORT_OF_PLACE = new Set([
  ...SOMEWHERE,
  ..."driveway canal barn shed stoop curb sidewalk alley field pasture pier dock shore pond stream cabin cottage tent campsite campground hostel motel terminal gate platform boat ferry ship tram subway taxi cab van table desk sofa bed floor classroom lab warehouse studio cemetery parish waiting laundry booth island stand cinema groomer groomers salon garage accounting marketing finance sales hr legal engineering reception department dept".split(" "),
  ..."harbor harbour marina jetty lighthouse castle ruins playground ballpark arena arcade casino nightclub fair fairgrounds carnival zoo aquarium brewery brewpub taproom winery vineyard distillery tavern lounge canteen cafeteria buffet steakhouse creamery teahouse takeaway chippy truck stall kiosk deli grocery grocer butcher butchers baker florist tailor cleaners laundromat bookstore bookshop boutique orchard ranch lodge resort airbnb rental villa guesthouse spa sauna barber barbers hairdresser hairdressers vet vets courthouse chapel cathedral temple mosque synagogue college university daycare preschool kindergarten depot stop".split(" "),
]);
const all = (name: string, set: ReadonlySet<string>) => words(name).every((word) => set.has(word) || SMALL.has(word));
/** "Santa brought Josie a bike": nobody to look up either. */
const NOBODY_REAL = /^(?:(?:the )?santa(?: claus)?|claus|father christmas|(?:st|saint)\.? nick(?:olas)?|(?:the )?(?:(?:easter )?bunny|(?:tooth )?fairy|elf on the shelf|grinch))$/iu;
/** "Two brothers from Omaha" are as little somebody as "my brothers". */
const HOW_MANY = /^(?:\d+|two|three|four|five|six|seven|eight|nine|ten|dozen|dozens|both|several|some|few|couple|bunch|pair|lots|many|his|her|their|of)$/;
const uncounted = (name: string) => words(name).filter((word) => !HOW_MANY.test(word)).join(" ") || name;
export const isCrowd = (name: string) => all(uncounted(name), CROWD) || NOBODY_REAL.test(name.trim());
/** "Taco Town" in capitals is a name. "Thai place" is not, nor is "Local Park" or "Italian Place down the street". */
export function isSomewhere(name: string, told: string): boolean {
  if (!all(name, hasCapitals(told) ? SOMEWHERE : SORT_OF_PLACE)) return false;
  const { its, after } = standsIn(told, name)[0] ?? { its: name, after: "" };
  const isTitle = words(its).length > 1 && its.split(/\s+/).every((word) => /^\p{Lu}/u.test(word));
  return !isTitle || /\b(?:local|new|nearby|usual|same)\b/i.test(its) || /^\s*,?\s*(?:down|up|around|round|near|off|by|across|next to|on)\b/i.test(after);
}

const NOT_THERE_BEFORE = /\b(?:buried|(?:funeral|memorial|wake|service|shiva|grave|ashes|memory) (?:of|for)|(?:talk(?:ed|ing)?|gossip(?:ed)?|chat(?:ted)?|heard|news|worried|thinking|dream(?:ed|t|ing)?) (?:about|of)|remind(?:s|ed)? me of|suspect(?:ed)?|guess(?:ed)?|(?:found out|heard|learned|turns out|apparently)(?: that)?|(?:gift|present|card)s? for|miss(?:ed|ing)?|recommended by|without|instead of|from)\s+(?:\p{L}+,? (?:and|&) )?$/iu;
const NOT_THERE_AFTER =
  /^['’]?s (?:age|name|old|generation)\b|^\s*(?:(?:\w+ly |also )?(?:recommend(?:ed|s)|suggest(?:ed|s))|(?:wasn|isn)['’]t (?:there|here|with us|around|able|coming|invited|home|free|in\b|up for|feeling)|(?:couldn|can)['’]t(?=\s*(?:[.,;!?]|$)| (?:\w+ly )?(?:come|make|join|be\b|attend|get (?:away|off|out)))|didn['’]t (?:come|make|show|join)|cancel+ed|bailed|not there|(?:has|had|got|caught|is (?:home|down|out|in bed) with) (?:the |a |a bad )?(?:flu|covid|cold|fever|stomach bug)\b|(?:is|was) (?:sick|out of town)\b|(?:was|were) (?:already |still )?(?:asleep|in bed) when (?:i|we) (?:got|came)|(?:always |also |still |really )?(?:says|thinks|swears)(?!\s+(?:come|let|sit|stop|go|hey|hi|hello|you|do|don['’]?t|no|yes|okay|ok|well|to (?:me|us))\b))\b/i;
/** "The chef, Kenji, talked to everyone", "our waiter Marco": at work there, and nobody you were out with. */
const JOB = "(?:chef|cook|waiter|waitress|server|bartender|barista|host|hostess|usher|cashier|clerk|bouncer|sommelier|dj|singer|drummer|guitarist|bassist|pianist|actor|actress|author|speaker|comedian|conductor|soloist)";
const AT_WORK_THERE = new RegExp(`\\b(?:the|our|a|an|this|that|their) (?:\\p{L}+ )?${JOB},?\\s+$`, "iu");
const WHO_WORKS_THERE = new RegExp(`^,\\s+(?:the|our|a|an|this|that|their) (?:\\p{L}+ )?${JOB}\\b`, "iu");
/** "Adrianne Lenker was ten feet away from us": on a stage. */
const ON_STAGE = /^(?:\s+[^\s.;!?]+){0,5}?\s+(?:feet|foot|rows|meters|metres|yards|inches)\s+(?:away\s+)?(?:from|in front of)\s+(?:us|me|our|my)\b|^\s+(?:sang|sings|performed|(?:came|was|walked|went) (?:back |out )?on ?stage)\b/iu;
/** Whether somebody whom only the note's own words have there was at work or on a stage. */
export const isOnShow = (name: string, told: string): boolean => standsIn(told, name).some(({ before, after }) => AT_WORK_THERE.test(before) || WHO_WORKS_THERE.test(after) || ON_STAGE.test(after));

const IS_IN_IT = /^(?:\s+(?:\p{L}+ly |also |just |really )*(?:acted|acts|starred|stars|co-?starred|directed|directs|narrated|narrates|wrote (?:it|this)|(?:is|was) (?:\p{L}+ )?(?:in it|miscast|the (?:star|lead|villain|director|author|narrator)))|['’]s?\s+(?:\p{L}+ )?(?:performance|acting|accent|character|cameo|directing|writing|prose|novels?|movies?|films?))\b/iu;
const IS_BY_THEM = /\b(?:starring|(?:performances?|acting|cameos?|book|novel|memoir|movie|film|show|album) (?:by|from)|(?:written|directed|played|narrated) by)\s+(?:the (?:\p{L}+ )?)?$/iu;
/** "Joan Baker acted well": on the screen or on the cover, and nobody you were with. */
export const isInIt = (name: string, told: string): boolean => standsIn(told, name).some(({ before, after }) => IS_IN_IT.test(after) || IS_BY_THEM.test(before));

const FROM_THEM = /\b(?:call|visit|text|message|email|letter)\s+from\s+$/i;

/** "We heard Isla's orchestra", "Ben's soccer game": theirs, and they were in it. */
const THEIR_SHOW = /^['’]s?\s+(?:\p{Ll}+\s+){0,2}?(?:orchestra|choir|band|recital|concert|show|play|game|match|meet|race|performance|gig|party|wedding|graduation|birthday|turn)\b/iu;

/** Whether the note only speaks of someone: "Chloe wasn't there", "Liam recommended Parasite". */
function onlySpokenOf(name: string, told: string): boolean {
  const stands = standsIn(told, name);
  return stands.length > 0 && stands.every(({ before, after }) => (NOT_THERE_BEFORE.test(before) && !FROM_THEM.test(before) && !THEIR_SHOW.test(after)) || NOT_THERE_AFTER.test(after));
}

/** "Called about the drill", and not "called dibs" or "called it a night". */
const CALLED = /\b(?:call(?:ed|s)?(?! (?:dibs|shotgun|it (?:a|quits)|in sick|off|out|bullshit|bs)\b)|phoned?|rang|on the phone)\b/i;
const VIDEO = /\b(?:(?:by|over|via|on) video|facetime[ds]?|zoom(?:ed)?|skyped?|video (?:call|chat)|on (?:an?|the|my|her|his) (?:\w+ ){0,2}screen|on (?:skype|teams|google meet))\b/i;
const WROTE = /\b(?:text(?:ed|s|ing)?|messaged|pinged|slacked|e-?mail(?:ed|s)?|dm['’]?d|wrote (?:an? )?(?:letter|note|message)|sen(?:t|ds) (?:me|us)|sen(?:t|ds) (?:\p{L}+ ){0,3}?(?:messages?|texts?|e-?mails?|pictures?|photos?|links?)|sending (?:me|us))\b/iu;
const MET = /\b(?:(?:at|to) (?:mine|his|hers|theirs)|made me|sat (?:next|with|beside)|met|saw|seen|visit(?:ed)?|came|dropped|stopped|ran into|bumped into|hung|hang(?:ing)? out|stay(?:ed)?|with us|took|hosted|picked|breakfast|brunch|lunch|dinner|supper|coffee|drinks|party|bday|b-day|birthday|wedding|funeral|reunion|date|picnic|hike[ds]?|walk(?:ed)?|trip|gathering|gig|concert|movie|visiting|joined|there|over|house|place|home)\b/i;

/** "Worked from home. Interview with Marta at ten": that may well have been on a screen, and the note does not say. */
const NOT_ANSWERED = /\b(?:(?:couldn|didn|don|won)['’]?t (?:face (?:it|her|him|them)|pick up|answer|take it)|let it (?:ring|go to voicemail)|ignored (?:it|her|him|them)|missed (?:it|her|his|their|the) call)\b/i;

const FROM_HOME = /\b(?:work(?:ed|ing|s)? from home|wfh|(?:worked|working) remote(?:ly)?)\b/i;
const AT_WORK = /\b(?:interview(?:ed|s)?|meetings?|1:1|one[- ]on[- ]one|stand-?up|sync|demo|presentation|onboarding|retro|check-?in|clients?|workshop|engineers?|managers?|recruiters?|developers?|designers?|coworkers?|co-workers?|colleagues?|candidates?|hiring|teammates?)\b/i;

const MET_FOR_SURE = /\b(?:(?:at|to) (?:mine|his|hers|theirs)|made me|sat (?:next|with|beside)|stood (?:next|with|beside)|met|saw|visit(?:ed|ing)?|came|dropped|stopped|joined|ran into|bumped into|hung|breakfast|brunch|lunch|dinner|supper|coffee|drinks|picked (?:me|us) up|with (?:me|us))\b/i;
/** Whether somebody only comes up in the work of a day at home. Then it may well have been on a screen, and only you know. */
export const mayBeOnScreen = (name: string, told: string): boolean => {
  const about = standsIn(told, name).map(({ before, its, after }) => `${before}${its}${after}`);
  return FROM_HOME.test(told) && about.length > 0 && about.every((sentence) => AT_WORK.test(sentence));
};
/** "Pics of her lunch": what somebody sends a picture of, you were not at. */
const PICTURED = /\b(?:pics?|pictures?|photos?|videos?|selfies?|snaps?)\s+(?:of|from)\s+[^,.;:!?]*/giu;
/** "Isla sent three messages to ask whether it was over". */
const isFromThem = (name: string, told: string) => {
  const wrote = new RegExp(`${literally(name.trim())}\\s+(?:\\p{L}+ly\\s+|also\\s+|just\\s+)?(?:(?:(?:keeps?|kept|is|was)\\s+)?texting|texted|messaged|e-?mailed|pinged|slacked|sen(?:t|ds)\\s+(?:me|us|(?:\\p{L}+\\s+){0,3}?(?:messages?|texts?|e-?mails?|pictures?|photos?|links?)))(?![\\p{L}])`, "iu");
  return standsIn(told, name).some(({ before, its, after }) => wrote.test(`${its}${after}`) && !MET_FOR_SURE.test(`${before}${after}`.replace(PICTURED, "")));
};

/** How you were with someone, going by the sentence that names them. Null when it does not say. */
function mediumOf(name: string, told: string, given: Medium | null, isOut: boolean): Medium | null {
  if (isFromThem(name, told)) return "message";
  const about = standsIn(told, name).map(({ before, its, after }) => {
    const goesOn = count(before) + count(after) > RUNS_ON ? ([...after.matchAll(GOES_ON)].find(({ index }) => count(after.slice(0, index)) > 3)?.index ?? after.length) : after.length;
    return `${before}${its}${after.slice(0, goesOn)}`;
  });
  if (FROM_HOME.test(told) && about.length > 0 && about.every((sentence) => AT_WORK.test(sentence))) return about.some((sentence) => VIDEO.test(sentence)) ? "video" : about.some((sentence) => CALLED.test(sentence)) ? "call" : null;
  const afar = about.find((sentence) => (VIDEO.test(sentence) || CALLED.test(sentence) || WROTE.test(sentence)) && !MET.test(sentence));
  // "Mum rang, couldn't face it, texted her I'm alive".
  if (afar) return VIDEO.test(afar) ? "video" : CALLED.test(afar) && !(NOT_ANSWERED.test(afar) && WROTE.test(afar)) ? "call" : "message";
  if (given === "in_person" || (given === null && (isOut || about.some((sentence) => MET.test(sentence))))) return "in_person";
  // Only the note can say that it was a call.
  return given !== null && about.some((sentence) => VIDEO.test(sentence) || CALLED.test(sentence) || WROTE.test(sentence)) ? given : isOut ? "in_person" : null;
}

/**
 * How you were with somebody whom a long note only names in passing, once it is
 * known whether you were out somewhere. Null when nothing says so, and then you
 * are asked: "Noor made a spreadsheet of every pastry place" may be about today,
 * and you need not have seen Noor for that.
 */
export function howWith(name: string, told: string, isOut: boolean): Medium | null {
  const about = standsIn(told, name).map(({ before, its, after }) => `${before}${its}${after}`);
  // "It was at Isla's recital".
  if (standsIn(told, name).some(({ after }) => THEIR_SHOW.test(after))) return "in_person";
  const medium = mediumOf(name, told, null, isOut);
  return medium === "in_person" && !isOut && !about.some((sentence) => MET_FOR_SURE.test(sentence)) ? null : medium;
}

/** Whether the note writes names in capitals at all, so that something without any is none: "two brothers from Omaha". */
const hasCapitals = (told: string) => /(?<=[\p{L},]\s)\p{Lu}\p{Ll}/u.test(told);
const isLower = (name: string, told: string) => {
  const stands = standsIn(told, name);
  return stands.length > 0 && hasCapitals(told) && stands.every(({ its }) => /^\p{Ll}/u.test(its));
};
/** "The boiler man", "a nurse": what somebody was, also where nobody uses capitals. */
const HAS_NO_NAME = /(?<![\p{L}'’])(?:the|an?|some|this|that|one|another|every|two|three|his|her|their)\s+$/iu;
const isSomeSort = (name: string, told: string) => {
  const stands = standsIn(told, name);
  return stands.length > 0 && stands.every(({ before, its }) => HAS_NO_NAME.test(before) && !/\p{Lu}/u.test(its));
};
const ANIMAL = "(?:dog|doggo|pup|puppy|cat|kitten|kitty|rabbit|bunny|hamster|guinea pig|parrot|pony|horse|retriever|labrador|poodle|terrier|corgi|beagle|dachshund)";
const TO_THE_VET = "(?:the\\s+)?(?:vet|vet['’]s|vets|groomer|groomer['’]s|dog park|kennels?)(?![\\p{L}'’])";
/** "Her cat habeas", but not "had a hot dog Theo made". */
const PET_BEFORE = new RegExp(`(?<!\\b(?:hot|corn|chili)\\s)\\b${ANIMAL}\\s+(?:(?:called|named)\\s+)?$`, "iu");
/** "Miso the cat", "Pepper, our old dog". Not "Dana the dog walker". */
const PET_AFTER = new RegExp(`^,?\\s+(?:the|my|our)\\s+(?:\\p{L}+\\s+)?${ANIMAL}(?![\\p{L}'’-])(?!\\s+(?:and|lady|person|guy|sitter|walker|trainer|groomer|owner|people|mom|mum|dad|expert)\\b)`, "iu");
/** "Took Murphy to the vet", "Biscuit had surgery at the vet". Theo, who drove you there, is somebody. */
const AT_THE_VET = { before: /\b(?:took|take|taking|brought|bring|bringing|drove|rushed|carried|got)\s+$/iu, after: new RegExp(`^\\s+(?:back\\s+|straight\\s+)?(?:to|from)\\s+${TO_THE_VET}`, "iu"), had: new RegExp(`^\\s+(?:had|has|got|needs|needed|is|was|stayed)\\s+(?:\\p{L}+\\s+){0,3}?at\\s+${TO_THE_VET}`, "iu") };
/** "Walked Pepper round the pond". */
const WALKED = { before: /\bwalk(?:ed|ing|s)?\s+$/iu, after: /^\s+a?round the (?:block|pond|park|lake|field|neighbou?rhood)\b/iu };
/** "Gravy brought a live mouse in", "Biscuit barked all night". */
const LIKE_ONE = /^(?:\s+(?:\p{L}+ly\s+|also\s+|just\s+)?(?:bark(?:ed|s|ing)|purr(?:ed|s|ing)|meow(?:ed|s|ing)|(?:brought|dragged|caught|killed)\s+(?:(?:me|us|in|home)\s+)?(?:an?(?:other)?|two)\s+(?:(?:live|dead|half-dead)\s+)?(?:mouse|mice|squirrel|bird|rat|lizard|mole|rabbit))|['’]s\s+(?:leash|litter|kibble|paws?|fur|tail(?!\s+(?:light|pipe|gate))|collar|vet))(?![\p{L}])/iu;
/** Whether a name is a dog's or a cat's, by the words around it. They are not people, however much they are family. */
export const isPet = (name: string, told: string): boolean =>
  standsIn(told, name).some(({ before, after }) => PET_BEFORE.test(before) || PET_AFTER.test(after) || (AT_THE_VET.before.test(before) && AT_THE_VET.after.test(after)) || AT_THE_VET.had.test(after) || (WALKED.before.test(before) && WALKED.after.test(after)) || LIKE_ONE.test(after));

/** "Two brothers from Omaha", "the guy who opened the door": someone without a name. */
const isNobody = (name: string, told: string, log: LogNames) => (isLower(name, told) || isSomeSort(name, told) || isCrowd(name) || isPet(name, told)) && !new RegExp(`^(?:my |our )?${RELATIVE}`, "iu").test(name.trim()) && meant(name, log.people).length === 0;
/** "The donation center", "the dog park": what sort of place it was, and not what it is called. */
const isSortOf = (name: string, told: string) => isLower(name, told) && !/[\p{Lu}\d]/u.test(standsIn(told, name)[0]?.its ?? "") && SORT_OF_PLACE.has(words(name).at(-1) ?? "");

/** The same for a place that a note only names, also where nobody uses capitals: "swept the back porch". */
export function isWhatSortOfPlace(name: string, told: string): boolean {
  const stands = standsIn(told, name.replace(/^(?:the|an?)\s+/i, ""));
  return SORT_OF_PLACE.has(words(name).at(-1) ?? "") && stands.length > 0 && stands.every(({ before, its }) => HAS_NO_NAME.test(before) && !/\p{Lu}/u.test(its));
}

/** "There's glass all over St Georges Rd": a street is where you came by. */
const A_STREET = /\s(?:st|str|street|rd|road|ave|avenue|lane|ln|blvd|boulevard|highway|hwy|freeway)\.?$/i;
/** Whether a place that a long note names has no name after all: "in the truck", "a meeting at the county", next to names that have capitals. */
const hasNoName = (name: string, told: string) => (isLower(name, told) && !/[\p{Lu}\d]/u.test(standsIn(told, name)[0]?.its ?? "")) || A_STREET.test(name.trim());

const RELATIVE = "(?:mom|mum|dad|mama|papa|grandma|grandpa|granny|nana|(?:aunt|auntie|uncle|cousin|tía|tío|grandma|grandpa)\\s+\\p{Lu}\\p{L}+)";
/** "His mom's van", "Hannah's dad": in somebody else's family, and not in yours. */
function isTheirs(name: string, told: string): boolean {
  const stands = standsIn(told, name);
  return stands.length > 0 && new RegExp(`^${RELATIVE}$`, "iu").test(name.trim()) && stands.every(({ before }) => /(?:\b(?:his|her|their|your)|\p{L}['’]s?)\s+$/iu.test(before));
}
/** "Zion, the Narrows", "Lisbon, 2016", "Rome, day two": a note that begins with where it was. */
const HEADING =
  /^(\p{Lu}[\p{L}'’.-]*(?:\s\p{Lu}[\p{L}'’.-]*)*),\s+(?:the \p{Lu}|(?:19|20)\d\d\b|(?:in )?(?:early |late )?(?:spring|summer|fall|autumn|winter|January|February|March|April|May|June|July|August|September|October|November|December)\b|(?:first |second |third |last )?(?:day|night|morning)\b(?!\s+(?:before|after|of|he|she|they|we|i)\b))/u;
const isWhereItWas = (name: string, told: string, log: LogNames) => sentencesOf(told).some((sentence) => norm(HEADING.exec(sentence)?.[1] ?? "") === norm(name)) && meant(name, log.people).length === 0;
/** "Dana's", "Mom's place", "at Grandma's": somewhere that is a person's home. */
const HOME_OF = /^(.+?)['’]s?(?:\s+(?:house|place|home|apartment|apt|flat|parents['’]? (?:house|place)))?$/iu;

/** Whose home a place is, when it is one: "Mum and Dad's". "Joe's" is a restaurant unless you know a Joe. */
export function homeOf(place: string, log: LogNames): string[] {
  const owner = HOME_OF.exec(place.trim())?.[1];
  if (!owner || !/['’]/.test(place) || meant(place, log.places).length > 0) return [];
  const owners = owner.split(/\s+(?:and|&)\s+/i);
  const isKnown = owners.every((one) => meant(one, log.people).length > 0 || new RegExp(`^${RELATIVE}$`, "iu").test(one));
  return isKnown || /\s(?:house|place|home|apartment|apt|flat)$/i.test(place) ? owners : [];
}

/** The relatives and the people in the log whose visit or company the note tells of in so many words, whatever the model made of it. */
function seenIn(told: string, log: LogNames): { name: string; wasThere: boolean }[] {
  // The longest first, or "Sam Reyes" is Sam.
  const known = log.people.flatMap(namesOf).flatMap((name) => [name, name.split(" ")[0] ?? ""]).filter((name) => name.length > 2).sort((a, b) => b.length - a.length).map(literally);
  const who = [RELATIVE, ...known].join("|");
  const seen = new RegExp(`\\b(?:visit(?:ed|ing|s)?(?: (?:to|with|from))?|saw|met|with|called|call (?:with|from)|chat with)\\s+(${who})(?![\\p{L}'’])`, "giu");
  const together = new RegExp(`${BEGINS}(?:(${who})\\s+(?:and|&)\\s+(?:i|me)|(?:i|me)\\s+(?:and|&)\\s+(${who}))\\s+${WE_DID}`, "giu");
  const did = new RegExp(`(?<![\\p{L}])(${who})\\s+(?:made|brought|cooked|baked|grilled|came|visited|hosted|joined|stopped by|dropped by|showed up|was there|were there|took (?:me|us)|picked (?:me|us) up|drove|fell asleep|danced|helped (?:me|us)|hugged)\\b`, "giu");
  return [
    ...[...told.matchAll(seen)].map(([, name = ""]) => ({ name, wasThere: false })),
    ...(WITH_PARENTS.test(told) ? [...told.matchAll(PARENT)].map(([name]) => ({ name, wasThere: true })) : []),
    ...[...told.matchAll(did), ...told.matchAll(DOING), ...told.matchAll(TURNED), ...told.matchAll(together), ...told.matchAll(AND_I)].flatMap(([, ...names]) => names.filter(Boolean)).map((name) => ({ name, wasThere: true })),
  ];
}
/** What you do together with someone. Not what the two of you want, plan, or used to do. */
export const WE_DID =
  "(?:(?:just|both|finally|then|also|all|\\p{Ll}+ly)\\s+)*(?!(?:used|wanted|needed|planned|hoped|called|texted|emailed|messaged|talked|decided|agreed|loved|liked|hated)\\b)(?:\\p{Ll}{2,}ed|went|saw|had|met|ate|drank|made|did|got|took|drove|ran|sat|spent|came|read|flew|won|lost|built|caught|found|left|split|sang|swam|bought|biked|rode)(?![\\p{L}'’])";
/** Where something new begins, so that "saw Dune and I had popcorn" is not about Dune and you. */
const BEGINS = "(?:^|(?<=[.!?…;:,(\\n]\\s*|\\s[-–—]\\s+|\\b(?:when|while|then|so|where|after|before|because|since|but|that|today|tonight|yesterday|morning|afternoon|evening|night)\\s+))";
/** "Watched Arrival and I cried" begins with a capital too. */
const A_NAME = "(?!(?:\\p{L}+ed|Saw|Read|Ate|Made|Had|Got|Took|Met|Went|Did|Bought|Drove|Ran|Found|Lost|Won|Left|Drank|Heard|Work|School|Dinner|Lunch|Breakfast|Brunch|Coffee|Today|Tonight|Yesterday|\\p{L}+day)\\b)\\p{Lu}\\p{Ll}+(?:\\s\\p{Lu}\\p{Ll}+)?";
/** "Sam and I watched Arrival", "me and Sarah went": whoever did it together with you. */
const AND_I = new RegExp(`${BEGINS}(?:(${A_NAME})(?:(?:,\\s+|,?\\s+(?:and|&)\\s+)(${A_NAME}))?,?\\s+(?:and|&)\\s+(?:I|me)|(?:I|[Mm]e)\\s+(?:and|&)\\s+(${A_NAME}))\\s+${WE_DID}`, "gu");
/** "Neil and I watched it", "I don't think Neil or I took a breath": the two of you, whatever else is said of them. */
export const didWithMe = (name: string, told: string, names: readonly string[] = []): boolean => {
  const [its, joined] = [literally(name.trim()), "(?:and|or|nor|&|n|\\+)"];
  // "Library since 8, me achieng and brian".
  const one = `(?:${names.map((other) => literally(other.trim())).filter(Boolean).join("|") || its})`;
  const listed = new RegExp(`(?:^|[.,;:!?(–—-]\\s*|\\b(?:just|with|was|only|then|and)\\s+)(?:me|myself)((?:,?\\s+(?:${joined}\\s+)?${one}(?!['’\\p{L}]))+)`, "giu");
  if ([...told.matchAll(listed)].some(([, all = ""]) => new RegExp(`\\s${joined}\\s`, "iu").test(all) && new RegExp(`(?<!\\p{L})${its}(?!\\p{L})`, "iu").test(all))) return true;
  return new RegExp(`(?<![\\p{L}'’])(?:${its}\\s+${joined}\\s+(?:i|me)|(?:i|me)\\s+${joined}\\s+${its})\\s+${WE_DID}`, "iu").test(told);
};
/** "Took my parents to Osteria Bella", with Mom and Dad named further on. */
const WITH_PARENTS = /\b(?:with|took|brought|hosted|visited|visiting|saw|met|invited|drove) (?:my|our|both) parents\b|\b(?:my|our) parents (?:came|visited|were here|stayed|drove|flew|took|joined|are (?:here|visiting))\b/i;
const PARENT = /(?<![\p{L}])(?:Mom|Mum|Dad|Mama|Papa)(?![\p{L}'’])/gu;
/** "Leo turned five today": whose birthday it was. */
const TURNED = /(?<![\p{L}'’])(\p{Lu}\p{Ll}+) turn(?:ed|s) (?:one|two|three|four|five|six|seven|eight|nine|ten|\p{Ll}+teen|(?:twen|thir|for|fif|six|seven|eigh|nine)ty(?:-\p{Ll}+)?|\d{1,3})\b(?!\s*(?:°|degrees|o['’]clock|pages))/gu;
/** "Little Timmy tried", "Mrs. Henderson dropped off": in capitals within a sentence, and doing something there. Not "Teresa from Omaha brought pie", and no Baker where Joan Baker fell asleep. */
const DOING =
  /(?:(?<=\p{Ll},?\s)(?<!\b(?:from|in|at|near|of)\s)(?<!(?:^|[.!?…"“”(\n]\s*)(?!(?:Then|And|But|So|Also|When|While|As|After|Before|Because|Since|Today|Tonight|Later|Meanwhile|Maybe|Little|Poor|Old|Uncle|Aunt|Auntie|Cousin|My|Our|The|\p{L}+ly)\s)\p{Lu}\p{Ll}+\s)|(?=(?:Mrs?|Ms|Miss|Dr)\.?\s)|(?=\p{Lu}\p{Ll}+ (?:and|&) ))((?:(?:Mrs?|Ms|Miss|Dr)\.?\s+)?\p{Lu}\p{Ll}+)(?: (?:and|&) (\p{Lu}\p{Ll}+))? (?:made|brought|cooked|baked|grilled|came|hosted|joined|stopped by|dropped (?:by|off)|showed up|insisted|kept|tried|watched|hugged|laughed|cried|slept|fell|tripped|won|lost|told (?:us|(?:the|his|her|that|a|one of (?:his|her)) (?:\p{Ll}+ )?(?:story|stories|joke|jokes)))\b/gu;

/** "Ben's graduation party", "Theo's first day": whoever a day was about. */
const THEIR_DAY = new RegExp(
  `(?<![\\p{L}])(${A_NAME})['’]s?\\s+(?:\\p{Ll}+\\s+){0,2}?(?:birthday|b-?day|wedding|graduation|retirement|housewarming|christening|baptism|recital|shower|party|first|\\d+(?:st|nd|rd|th))(?![\\p{L}])`,
  "gu",
);
/** "Chloe is wearing that dress", "Nora laughing at me": something that only somebody who is there can do. */
const IN_IT = new RegExp(
  `(?<![\\p{L}'’])(${A_NAME})\\s+(?:(?:is|was|had|has|kept)\\s+)?(?:\\p{Ll}+ly\\s+)?(?:wearing|laughing|smiling|crying|dancing|sleeping|hugging|waving|pretending|sitting|standing|holding|making|eating|drinking|singing|wore|laughed|smiled|cried|danced|slept|asleep|fell|hugged|waved|held|made|brought|cooked|baked|sang|helped|came|joined|showed)(?![\\p{L}])`,
  "gu",
);

/**
 * Whoever the words about old photos name without the model saying so: people
 * from your log and your family, and names that go with something they did or
 * with a day of theirs. Most of them were there, but not all.
 */
export function overlookedIn(told: string, log: LogNames, links: readonly ExtractedLink[]): string[] {
  const known = log.people.flatMap(namesOf).flatMap((name) => [name, name.split(" ")[0] ?? ""]).filter((name) => name.length > 2).sort((a, b) => b.length - a.length).map(literally);
  const alone = (names: string, flags: string) => new RegExp(`(?<![\\p{L}'’])(${names})(?![\\p{L}'’])`, flags);
  const mine = [...(known.length > 0 ? told.matchAll(alone(known.join("|"), "gu")) : []), ...told.matchAll(alone(RELATIVE, "giu"))];
  const taken = new Set(links.flatMap(({ name }) => words(name)));
  const found: string[] = [];
  for (const [, name = ""] of [...mine, ...told.matchAll(THEIR_DAY), ...told.matchAll(IN_IT)]) {
    // "My uncle was there" gives no name.
    if (/\s\p{Ll}/u.test(name) || isCrowd(name) || onlySpokenOf(name, told) || isTheirs(name, told) || words(name).every((word) => taken.has(word))) continue;
    found.push(name.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()));
    for (const word of words(name)) taken.add(word);
  }
  return found;
}

// ---------------------------------------------------------------------------
// How something was
// ---------------------------------------------------------------------------

const JUDGY =
  /\b(?:good|great|best|better|worst|bad|amazing|awesome|incredible|insane|unreal|fantastic|perfect|excellent|delicious|divine|gorgeous|fabulous|spectacular|terrible|tasty|yum(?:my)?|heaven(?:ly)?|bliss|love[ds]?|like[ds]?|enjoyed|hated|decent|fine|ok(?:ay)?|meh|nice|weird|gross|awful|terrible|bland|dry|cold|soggy|greasy|burnt|salty|overcooked|undercooked|spicy|rich|crispy|fresh|huge|tiny|solid|worth|overrated|overhyped|overpriced|reliable|predictable|disappoint\w*|wow|fire|killer|epic|chef['’]?s kiss|10\/10|too much cheese)\b(?!\s+(?!(?:and|but|for|as|at|too|though|tho|tbh|again|overall|to|with|it|one|lol|the|ever)\b)\p{L})/iu;

/** Whether the note says anything about how a dish or a place was: in the words right before or after its name. */
function isJudged(name: string, told: string, others: readonly string[]): boolean {
  return standsIn(told, name).some(({ before, after, next }) => {
    if (/(\p{L}+)\s+$/u.test(before) && JUDGY.test(/(\p{L}+)\s+$/u.exec(before)?.[1] ?? "")) return true;
    for (const piece of [...after.split(/[,;:.!?()]+|\s[-–—]\s/), ...next.split(/[,;:.!?()]+|\s[-–—]\s/)].filter((one) => /\p{L}/u.test(one)).slice(0, 2)) {
      if (others.some((other) => standsIn(piece, other).length > 0)) return false;
      if (JUDGY.test(piece)) return true;
    }
    return false;
  });
}

/** "I made short ribs. The ribs were incredible": spoken of again, by the last word of its name. And "ramen, the spicy one, was good" is about spicy ramen. */
function againSaid(name: string, told: string, others: readonly string[]): ExtractedLink["reaction"] {
  const own = words(dishName(name));
  const last = own.length > 1 ? (own.at(-1) ?? "") : "";
  if (last.length > 3 && standsIn(told, name).length === 0 && standsIn(told, last).length > 0) return reactionSaid(last, told, others);
  return last.length > 3 && standsIn(told, `the ${last}`).length > 0 ? reactionSaid(`the ${last}`, told, others) : null;
}

/** How it was, in the note's own words where it says so, and otherwise what the model made of it if there is anything to go by. In a long note that takes a question of its own (`howFound`). */
const howItWas = <T extends { name: string; reaction: ExtractedLink["reaction"] }>(one: T, told: string, others: readonly string[], isAll: boolean): T => ({
  ...one,
  reaction: reactionSaid(one.name, told, others) ?? againSaid(one.name, told, others) ?? (isAll && one.reaction && isJudged(one.name, told, others) ? one.reaction : null),
});

/** "Called Saint Mark's about the hall": on the phone, and not there. */
const RANG = /\b(?:called|phoned|rang|e-?mailed|texted|on the phone with|on hold with)\s+(?:the )?$/iu;
/** "The Petro outside York" is the Petro. */
const WHERE_ABOUTS = /\s+(?:(?:just )?outside(?: of)?|near|next to|across from|just off|past|passed|behind)\s+.*$/iu;

/** "The cake was from Dinkel's", "Ben brought bagels from Manny's": where something came from, and not where you were. */
const CAME_FROM = /\b(?:(?:was|were|is|are|came|comes) (?:\p{L}+ly |all |both |just )?|brought\b[^.;!?]*\s)from\s+(?:the )?$/iu;
const onlyCameFrom = (place: string, told: string) => {
  const stands = standsIn(told, place);
  return stands.length > 0 && stands.every(({ before }) => CAME_FROM.test(before) || RANG.test(before));
};

/** "I have gone past the sign for Palo Duro Canyon my whole working life": where you came by. */
const PASSED = /\b(?:past|passed)\s+(?:the\s+)?(?:(?:signs?|exits?|turn-?offs?)\s+(?:for|to)\s+)?(?:the\s+)?$/iu;
export const onlyPassed = (place: string, told: string) => {
  const stands = standsIn(told, place);
  return stands.length > 0 && stands.every(({ before }) => PASSED.test(before));
};

const PRAISE_AHEAD = /^(?:(?:some|a|an|the|my|our|really|very|so|good|great|nice|amazing|awesome|decent|classic|basic|best|incredible|perfect|delicious|weird|fancy|cheap|sad|little|tiny|entire|whole|last|rest of the)\s+)+(?=\p{L})/iu;
/** "A slice of", "two bowls of", "leftover". */
const PORTION = /^(?:(?:an?|the|my|some|one|two|three|four|five|six|a few|a couple of|half an?|whole|entire|\d+)\s+)*(?:(?:slice|piece|bowl|plate|cup|glass|mug|pint|bottle|can|scoop|bite|bit|side|order|pile|stack|handful|round|bunch|sleeve|box|bag|jar|pack|packet|tub|pot|pan|tray|basket|bucket|thermos|carton|loaf|loave|helping)s?\s+of\s+|(?:leftover|homemade|home-made)\s+)(?:the |my |some )?(?=\p{L})/iu;
const NO_DISH =
  /^(?:mass|(?:(?:an?|the|my|one|two|three|four|five|six|ten|\d+|half|quarter|another|extra|big|small|little|huge|tiny|whole|first|second|third|last)[\s-]+)*(?:bowls?|plates?|cups?|slices?|pieces?|portions?|helpings?|bites?|courses?)(?:\s+(?:once|twice|\p{L}+ times) a day)?|(?:(?:\p{L}+|\d+)[\s-]+)?(?:food|meals?|dinner|lunch|breakfasts?|brunch|supper|snacks?|something|everything|leftovers|appetizers?|tasting menu|buffet|banquet|potluck|feast))$/iu;
/** "Good wine pairing" is wine, and "short ribs from the New York Times" are short ribs. */
const dishName = (name: string) => name.replace(PRAISE_AHEAD, "").replace(PORTION, "").replace(/(?<=\p{L})\s+from\s+.*$/iu, "").replace(/\s+pairing$/i, "").replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
/** Names in a note without capitals get theirs. */
export const withCapitals = (name: string) => (/\p{Lu}/u.test(name) ? name : name.replace(/(?<![\p{L}'’])\p{Ll}(?=\p{L}{2})/gu, (letter) => letter.toUpperCase()));

/** The same for a title: "a gentleman in moscow" is A Gentleman in Moscow. */
const inCapitals = (title: string) => (/\p{Lu}/u.test(title) ? title : title.replace(/(?<![\p{L}\p{N}'’])\p{Ll}[\p{L}'’]*/gu, (word, at: number) => (at > 0 && SMALL.has(word) ? word : word.replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()))));

/** "The Overstory" where the note has it so within a sentence, even when the model left the first word out. */
function withThe(name: string, told: string): string {
  if (/^the\s/i.test(name)) return name;
  return standsIn(told, name).some(({ before }) => /[\p{Ll},]\s+The\s+$/u.test(before)) ? `The ${name}` : name;
}
/** "Watched the Haunting of Hill House" is of The Haunting of Hill House, and "the Dune movie" of Dune. */
const GOES_WITH_IT = /^['’]?s?\s+(?:\p{Ll}+\s+)?(?:movies?|films?|shows?|series|books?|novels?|games?|match|albums?|songs?|soundtrack|podcasts?|episodes?|finale|premiere|trailers?|sequel|prequel|remake|reboot|seasons?|trilogy|saga|concert|musical|play|part)\b/iu;
const titled = (name: string, told: string) => {
  const its = withThe(name, told);
  if (its !== name || /^(?:the|an?)\s/i.test(name)) return its;
  return standsIn(told, name).some(({ before, its: stands, after }) => /(?:^|\s)the\s+$/.test(before) && /^\p{Lu}/u.test(stands) && !GOES_WITH_IT.test(after)) ? `The ${name}` : name;
};
/** "Radiolab about the moon trees" is Radiolab. */
const showName = (name: string) => name.replace(/^(\S.*?)\s+(?:about|on|episode|ep\.?|with)\s+.*$/iu, "$1");

const GAVE_UP = /\b(?:(?:giv(?:e|ing|en)|gave) up on|abandon(?:ed|ing)|bailed on|dnf['’]?d|quit|stopped (?:reading|watching|playing|listening to)|couldn['’]t (?:finish|get through)|didn['’]t finish)\s+(?:\p{L}+\s+){0,2}$/iu;
const FINISHED = /\b(?:finish(?:ed|ing)|got to the end of|completed)\s+(?:(?:reading|watching|listening to|playing|the last (?:chapter|episode|season) of)\s+)?(?:the |my |our )?$/iu;
const STARTED = /\b(?:start(?:ed|ing)|began)\s+(?:(?:reading|watching|listening to|playing|on)\s+)?(?:the |my |our )?$/iu;

/** How far you got with something, where the note says so right before its name. */
function progressSaid(name: string, told: string): ExtractedLink["progress"] {
  const before = standsIn(told, name).map((stand) => stand.before);
  if (before.some((words) => GAVE_UP.test(words))) return "abandoned";
  return before.some((words) => FINISHED.test(words)) ? "finished" : before.some((words) => STARTED.test(words)) ? "started" : null;
}

const NUMBERS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];
const EPISODES = "(?:e|eps?\\.?|episodes?)\\s?(\\d{1,3}(?:\\s?(?:-|–|to|and|&)\\s?\\d{1,3})?)";
/** "S2", "season two", "s2e3", "season 2, episodes 3-5". */
const SEASON = new RegExp(`(?<![\\p{L}\\p{N}'’])(?:s|season\\s)(\\d{1,2}|(?<=season\\s)(?:${NUMBERS.join("|")}))(?:\\s?,?\\s?${EPISODES})?(?![\\p{L}\\p{N}])`, "iu");
const NTH_SEASON = new RegExp(`\\b(${ORDINALS.join("|")}) season\\b`, "i");
const ALONE = new RegExp(`(?<![\\p{L}\\p{N}'’])${EPISODES}(?![\\p{L}\\p{N}])`, "iu");

/** Which season and which episodes of a show, where the note says so next to its name. */
export function partSaid(name: string, told: string): Pick<ExtractedLink, "season" | "episodes"> {
  for (const { before, after, next } of standsIn(told, name)) {
    // Right after the name, or else right before it: "S2 of The Bear". The next sentence goes on about it: "Season two is weirder".
    for (const piece of [after, before.slice(-40), /^(?:the )?(?:\p{L}+ )?season\b/iu.test(next) ? next : ""]) {
      const [, number = "", episodes] = SEASON.exec(piece) ?? [];
      const nth = ORDINALS.indexOf((NTH_SEASON.exec(piece)?.[1] ?? "").toLowerCase());
      const season = number ? (Number(number) || NUMBERS.indexOf(number.toLowerCase()) + 1) : nth + 1;
      const its = episodes ?? ALONE.exec(piece)?.[1];
      if (season > 0 || its) return { season: season > 0 ? season : null, episodes: its?.replace(/\s?[–-]\s?/, "-") ?? null };
    }
  }
  return { season: null, episodes: null };
}

/** What a rating in the note is of: the film, book or game named last before it, or else the place or the dish. */
export function ratedIn(told: string, links: readonly ExtractedLink[]): { name: string; reaction: ExtractedLink["reaction"] } | null {
  const rating = ratingIn(told);
  if (!rating) return null;
  const lower = told.toLowerCase();
  // "Nachos with too many jalapeños" are "nachos w/ way too many jalapeños" in the note.
  const placeOf = (name: string) => {
    const whole = lower.lastIndexOf(name.toLowerCase(), rating.at);
    return whole >= 0 ? whole : Math.max(-1, ...words(name).filter((word) => word.length > 3 && !SMALL.has(word)).map((word) => lower.lastIndexOf(word, rating.at)));
  };
  const had = links.filter(({ role }) => role !== "with" && role !== "at").map(({ name }) => name);
  const last = (some: readonly ExtractedLink[]) =>
    some
      .filter(({ role, name }) => role !== "at" || !isOfTheFood(name, told, had))
      .map(({ name }) => ({ name, at: placeOf(name) }))
      .filter(({ at }) => at >= 0)
      .sort((a, b) => b.at - a.at)[0];
  const nearest = (some: readonly ExtractedLink[]) => last(some.filter(({ workMedium }) => workMedium !== null)) ?? last(some.filter(({ role }) => role === "at" || role === "ate" || role === "drank"));
  // "Then we played Mario Kart. Jonny made nachos, 10/10": what is in that very sentence comes first.
  const sentence = sentencesOf(told).find((one) => ratingIn(one)) ?? "";
  const from = rating.at - (ratingIn(sentence)?.at ?? 0);
  const its = nearest(links.filter(({ name }) => placeOf(name) >= from)) ?? nearest(links);
  return its ? { name: its.name, reaction: rating.reaction } : null;
}

// ---------------------------------------------------------------------------
// The whole form
// ---------------------------------------------------------------------------

const DID: Record<WorkMedium, LinkRole> = { movie: "watched", tv: "watched", book: "read", album: "listened", song: "listened", podcast: "listened", game: "played", other: "watched" };
/** "Burger joint" is where you were, and not yet what you ate. */
const IS_WHERE = /^\s+(?:joint|place|spot|restaurant|shop|truck|bar|house|town|counter)\b/i;
/** "I had a bowl of everybody's, and the pineapple one was good": which chili, and not a pineapple. */
const WHICH_ONE = /^\s+ones?\b/i;
const COFFEE = /\bcoffee\b(?!\s+(?:shop|table|place|house|machine|beans|bar))/i;

/** "Told us about the ramen", "I brought her soup": on nobody's plate here. "Mom made her lasagna" is the one that she makes. */
const FOOD_TALK =
  /\b(?:discuss(?:ed|ing|ion)?|(?:talk(?:ed|s|ing)?|chat(?:ted|ting)?|argued|debated|raved|raving|gushed|rambled)(?: \w+)? (?:about|abt|over)|mention(?:ed|s|ing)?|recommend(?:ed|s|ation)?|suggest(?:ed|s)?|(?:told|tell(?:s|ing)?) (?:me|us) (?:\p{L}+ ){0,6}?(?:about|abt)|remind(?:ed|s) me of|reviews? (?:of|for)|recipe for|waiting for|heard (?:about|abt)|(?:bought|brought|gave|got|made|sent) (?:him|them)|(?:^\W*|\b(?:i|we|and|then|so|also|just|finally)\s+)(?:bought|brought|gave|got|made|sent) her)\b[^.;!?]*$/iu;
/** "Brought Dana soup". */
const FOOD_FOR = /\b(?:[Bb]ought|[Bb]rought|[Gg]ave|[Mm]ade|[Ss]ent) \p{Lu}\p{Ll}+ [^.;!?]*$/u;
/** "She had the duck", "her cracker", "somebody else's sandwich". Whatever Grandma made her best of was for all of you. */
const THEIR_FOOD =
  /(?:(?<![\p{L}'’])(?:[Ss]he|[Hh]e|[Tt]hey|(?!(?:Everyone|Everybody|Both|All|We|Then|And|So|But|Finally|Also|Just)\b)\p{Lu}\p{L}+)\s+(?:had|got|ordered|ate|chose|picked|went for|wanted|sent back)\s+(?:(?:the|a|an|some|his|her|their)\s+)?(?:\p{Ll}+\s+)?|\b(?:[Hh]is|[Hh]er|[Tt]heir|[Ss]ome(?:body|one)(?: else)?['’]s)\s+(?!own\b)(?:\p{L}+\s+)?)$/u;
const MADE_FOR_US = /\b(?:made|did|cooked|baked|brought|served|shared|grilled|had us)\b[^.,;!?]*$/i;
/** "Me and Omar had the soup". */
const WE_BOTH = /\b(?:me|i|us|(?:my|me)self) and (?:my |our |the )?\p{L}+\s+(?:had|got|ordered|ate|chose|picked|went for)\b[^.,;!?]*$/iu;
const isTheirFood = (before: string, after: string) => THEIR_FOOD.test(before) && !MADE_FOR_US.test(before) && !WE_BOTH.test(before) && !isPraised(after);

/** "Craving tacos", "we ran out of coffee", "she wouldn't touch her wine": nothing anybody had. */
const NOT_HAD =
  /\b(?:(?:craving|in the mood for|hungry for|starving for|dreaming (?:of|about)|out of|no more|allergic to|sick of)\s+(?:some |any |a |the |good |real )*|(?:(?:would|did|could|wo|do|does)n['’]t|refused to|refuses to|never) (?:even )?(?:touch|eat|drink|order|try)\s+(?:(?:some|any|a|the|her|his|their|my|our) )?)$/i;
/** "Picked apples with Dana", "she had me do six kilo of broad beans": in your hands, and not yet on a plate. */
const WORKED_ON = /\b(?:pick(?:ed|ing)(?! up\b)|plant(?:ed|ing)|water(?:ed|ing)|harvest(?:ed|ing)|carv(?:ed|ing)|dy(?:ed|eing)|peel(?:ed|ing)|shell(?:ed|ing)|chopp(?:ed|ing)|sold|selling|(?:had|made) (?:me|us) (?:do|make|cook|peel|chop|prep|cut|shell))\s+(?:(?!and\b)[\p{L}\d.]+\s+){0,4}$/iu;

/** "She gave me tomatoes from her garden", "a little bottle of some liquor": a present, and not yet a meal. */
const GAVE_ME = /\b(?:gave|brought|handed|left|sent) (?:me|us)\s+(?:\p{L}+\s+){0,2}$/iu;
const GAVE_ME_A_JAR = /\b(?:gave|brought|handed|left|sent) (?:me|us|over|round)\s+(?:\p{L}+\s+){0,3}?(?:bottles?|jars?|tins?|box(?:es)?|bags?|cases?|baskets?|loa(?:f|ves)|packs?|packets?)(?: of(?: \p{L}+)?)?\s+$/iu;
const isPresent = (before: string, after: string) => GAVE_ME_A_JAR.test(before) || (GAVE_ME.test(before) && /^\s+from (?:his|her|their|the|my|our) (?:\p{L}+\s+)?(?:garden|yard|tree|farm|allotment)\b/iu.test(after));

const HEARD: ReadonlySet<WorkMedium> = new Set(["album", "song", "podcast"]);
const LIVE = /\b(?:concerts?|gigs?|live|band|tour|encore|opener|opened for|set ?list|stage|sang|sing(?:s|ing)?|songs?|music|played|singer|venue|festival|orchestra|symphony|choir)\b/i;
/** "Watched Sinners" and "Saw Sinners tonight" are of a film, unless the note has something of a concert. */
function seenOr(what: WorkMedium, name: string, told: string, isOut: boolean): WorkMedium {
  if (!HEARD.has(what)) return what;
  const before = standsIn(told, name).map((stand) => stand.before);
  const isWatched = before.some((words) => /\b(?:re)?watch(?:ed|ing)\s+(?:the )?$/i.test(words));
  return isWatched || (!isOut && !LIVE.test(told) && before.some((words) => /\b(?:saw|seeing|went to see)\s+(?:the )?$/i.test(words))) ? "movie" : what;
}

const A_DREAM = /^\W*(?:\p{L}+\s+){0,4}(?:dream(?:t|ed)?|nightmare)\b/iu;
/** "In a better world I am in Osaka", "I wish we were at Lou's". */
const A_WISH = /\bin (?:a|an|some) (?:better|perfect|ideal|other|another|different|parallel) (?:world|life|universe|timeline)\b|\b(?:i|we) wish\b|\bif only\b/iu;
/** Whatever a long note dreams of or wishes for is cut out of it, before anybody looks who and what is in it. */
export const wideAwake = (told: string): string => {
  const awake = sentencesOf(told).filter((sentence) => !A_DREAM.test(sentence) && !A_WISH.test(sentence));
  return awake.length > 0 ? awake.join(" ") : told;
};

const inOrder = (word: string) => [...word].sort().join("");
/** "Dana and Sam Okafor" says no more of Dana than that, unless a Dana Okafor is in your log. */
function asItStands(name: string, told: string, log: LogNames): string {
  const [first = "", ...others] = name.split(/\s+/);
  const last = others.at(-1);
  if (standsIn(told, name).length > 0 || meant(name, log.people).length > 0) return name;
  if (!last) {
    // "Last night for tess": the model writes names out the way it knows them, and makes a Tessa of her. And an Andee, where all there is of her is "and".
    const its = (told.match(/[\p{L}'’]+/gu) ?? []).map((word) => ({ word: word.replace(/['’]s?$/i, ""), plain: words(word)[0] ?? "" }));
    const [full, short] = [norm(name), its.filter(({ plain }) => plain.length > 2 && norm(name).startsWith(plain)).sort((a, b) => b.plain.length - a.plain.length)[0]];
    // "Theos party" is Theo's all the same, and "calra" is a slip.
    const isThere = its.some(({ plain }) => (plain !== short?.plain && isNearly(plain, full)) || inOrder(plain) === inOrder(full));
    return isThere ? name : (short?.word ?? name);
  }
  return new RegExp(`(?<![\\p{L}\\p{N}])${literally(first)}(?:,\\s+\\p{Lu}\\p{L}+)*,?\\s+(?:and|&)\\s+\\p{Lu}[\\p{L}'’-]+\\s+${literally(last)}(?![\\p{L}\\p{N}])`, "iu").test(told) ? first : name;
}

/** The filled-in form as entries like those of a day, so that the rules for those go over them too. `isAll` says that these are all there will be. For a long note they are not: more is asked about, so what only stands there in passing is left to that, and a rating waits until everything it may be of is there. */
export function entriesOf({ entries }: ExtractedNote, told: string, log: LogNames, isAll = true): ExtractedEntry[] {
  // Nobody in a dream was there. A long note goes on to other things.
  if (isAll && A_DREAM.test(told)) return entries.slice(0, 1).map(({ title }) => ({ title, body: null, tags: [], notes: [], photos: [], links: [] }));
  const said = new Set(words(told));
  const named = entries.flatMap((entry) => entry.people);
  /** Whoever and whatever the note does not name is made up. */
  const real = <T extends { name: string }>(some: readonly T[]) => some.filter(({ name }) => isSaid(name, said));
  /** What is spoken of in any of them: past the next one, praise is no longer of the one before. */
  const inIt = real(entries.flatMap(({ ate, drank, works }) => [...ate, ...drank, ...works])).map(({ name }) => name);

  const made = entries.map((entry) => {
    // "Thai place off 5th St" is no more of a name than "Thai place", and "near the park" is none at all.
    const isKnown = log.places.some((known) => namesOf(known).some((name) => norm(name) === norm(entry.place?.name ?? "")));
    const isNowhere = !entry.place || onlyCameFrom(entry.place.name, told) || (!isKnown && ((all(entry.place.name, SORT_OF_PLACE) && isWhatSortOfPlace(entry.place.name, told)) || (isAll ? isSortOf(entry.place.name, told) : hasNoName(entry.place.name, told)))) || !isKnown && isSomewhere(entry.place.name.replace(/(?:^|\s+)(?:off|near|by|on|around|next to|in)\s+.*$/i, ""), told);
    const place = isNowhere || !entry.place ? null : { ...entry.place, name: entry.place.name.replace(WHERE_ABOUTS, "") };
    const hosts = place ? homeOf(place.name, log) : [];
    const isOut = entry.place !== null || entry.ate.length + entry.drank.length > 0;
    const people = [...entry.people.flatMap((names) => names.split(/\s*(?:,|&|\+|\band\b)\s*/)), ...hosts].map((name) => asItStands(name.trim(), told, log)).filter(Boolean);
    const [company, works] = [real([...new Set(people)].map((name) => ({ name }))), real(entry.works)];
    const there = company.filter(({ name }) => !(isAll && (onlySpokenOf(name, told) || isTheirs(name, told))) && !isNobody(name, told, log) && !isWhereItWas(name, told, log));
    const done = works.map((work) => ({ ...work, what: seenOr(work.what, work.name, told, entry.place !== null) })).filter(({ name, what }) => isDone(name, told, named, what));
    // "Pizza" in "Pizza Palace" was not on the table, and neither were the kids.
    const menu = place ? told.replace(new RegExp(literally(place.name), "giu"), " ") : told;
    const eaten = (some: typeof entry.ate) =>
      real(some)
        .map((dish) => (place && dish.name !== place.name ? { ...dish, name: dish.name.replace(place.name, "").replace(/^[\s(]+|[\s)]+$/g, "") } : dish))
        .filter(({ name }) => {
          const stands = standsIn(told, name);
          if (words(name).length === 0 || NO_DISH.test(name.trim()) || words(name).some((word) => CROWD.has(word)) || stands.some(({ after }) => IS_WHERE.test(after) || WHICH_ONE.test(after)) || (stands.length > 0 && standsIn(menu, name).length === 0)) return false;
          const isTalkedOf = ({ before }: { before: string }) => FOOD_TALK.test(before) || FOOD_FOR.test(before);
          // A long note may well speak of a dish and have it later on.
          if (isAll ? stands.some(isTalkedOf) : stands.length > 0 && stands.every(isTalkedOf)) return false;
          return stands.length === 0 || !stands.every(({ before, after }) => NOT_HAD.test(before) || WORKED_ON.test(before) || isTheirFood(before, after) || isPresent(before, after));
        });
    const [ate, drank] = [eaten(entry.ate), eaten(entry.drank)];
    const others = [...[...there, ...done, ...ate, ...drank, ...(place ? [place] : [])].map(({ name }) => name), ...inIt];
    const had = [...ate, ...drank, ...done].map(({ name }) => name);
    // "Ramen at Slurping Turtle, really good": where it was does not come between.
    const isBetween = (name: string) => name !== place?.name || !isOfTheFood(name, told, had);
    const judged = <T extends { name: string; reaction: ExtractedLink["reaction"] }>(one: T) => howItWas(one, told, others.filter((name) => name !== one.name && isBetween(name)), isAll);
    const links: ExtractedLink[] = [
      ...there.map(({ name }) => ({ ...BLANK, role: "with" as const, name: withCapitals(name), medium: mediumOf(name, told, entry.how, isOut) })),
      ...(place && hosts.length === 0 ? real([place]) : []).map(judged).map((where) => (isOfTheFood(where.name, told, had) ? { ...where, reaction: null } : where)).map((where) => ({ ...BLANK, role: "at" as const, ...where, name: withCapitals(withThe(where.name, told)) })),
      ...ate.map(judged).map((dish) => ({ ...BLANK, role: "ate" as const, ...dish, name: dishName(dish.name) })),
      ...drank.map(judged).map((drink) => ({ ...BLANK, role: "drank" as const, ...drink, name: dishName(drink.name) })),
      ...done.map(({ name, what, progress, reaction }) => ({
        ...BLANK,
        role: DID[what],
        name: inCapitals(titled(what === "podcast" ? showName(name) : name, told)),
        workMedium: what,
        progress: progressSaid(name, told) ?? progress,
        reaction: isAll ? reaction : null,
        ...(DID[what] === "watched" ? partSaid(name, told) : {}),
      })),
    ];
    if (COFFEE.test(entry.title) && drank.length === 0) links.push({ ...BLANK, role: "drank", name: "Coffee" });
    // Nothing but a trailer, or a tip from someone.
    // "Listened to a podcast about the Titanic" was not only talk, though it has no name.
    const spoken = works.filter(({ name }) => !(KIND_OF_WORK.test(name) && standsIn(told, name).length === 0));
    const isTalk = there.length < company.length || done.length < spoken.length ? links.length === 0 && entry.place === null : false;
    return { entry: { title: entry.title, body: null, tags: [], notes: [], photos: [], links }, isTalk };
  });

  // An entry about something that only came up is none, as long as there is another to hold its words.
  const rated = isAll ? ratedIn(told, made.flatMap(({ entry }) => entry.links)) : null;
  if (rated) for (const { entry } of made) entry.links = entry.links.map((link) => (link.role !== "with" && link.name === rated.name ? { ...link, reaction: rated.reaction } : link));
  const kept = made.filter(({ isTalk }) => !isTalk);
  const left = (kept.length > 0 ? kept : made.slice(0, 1)).map(({ entry }) => entry);
  const there = new Set(left.flatMap(({ links }) => links).filter(({ role }) => role === "with").flatMap(({ name }) => words(name)));
  const elsewhere = new Set(entries.flatMap(({ place, works }) => [...(place ? [place] : []), ...works]).flatMap(({ name }) => words(name)));
  for (const { name, wasThere } of seenIn(told, log)) {
    if (words(name).every((word) => there.has(word) || elsewhere.has(word)) || isCrowd(name) || isOnShow(name, told) || (isAll && onlySpokenOf(name, told))) continue;
    left[0]?.links.unshift({ ...BLANK, role: "with", name, medium: mediumOf(name, told, null, wasThere) });
    for (const word of words(name)) there.add(word);
  }
  return left;
}
