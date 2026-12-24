import { isIn, ME, NOTHING, WE } from "./held.ts";
import { literally, SMALL, words } from "./match.ts";
import { sentencesOf } from "./oldNoteRules.ts";

/**
 * What is given in a note, by rules alone: what is handed over all day long and
 * is no present, and the presents that a model reads past next to others.
 */

/** "Gave me a ride", "sent us the link", "got a table". */
export const NO_PRESENT =
  "(?:ride|lift|hug|kiss|call|texts?|messages?|voicemails?|e?-?mails?|letters?|notes?|numbers?|hand|look|tour|heads|break|chance|keys?|hard time|high five|beers?|drinks?|coffee(?! (?:table|maker|machine|grinder|mug|beans|press))|cup|glass(?! \\p{L})|glass of|room|table(?! (?:lamp|saw|runner))|seats?|cold|flu|headache|fever|creeps|bath(?! \\p{L})|walk|quote|bill|bit|lot|few|pictures?|photos?(?! (?:album|book|frame|calendar))|pics?|selfies?|videos?(?! games?)|links?|songs?|memes?|screenshots?|update|warning|invit(?:e|ation)|(?:grocery |shopping |to-?do |long )?lists?|questions?|ideas?|plans?|jobs?|tasks?|patients?|shifts?|homework|raise|refund|discount|receipt|prescriptions?|appointments?|(?:business )?card for the next|(?:parking|speeding) tickets?|medicine|medication|meds|paracetamol|ibuprofen|aspirin|tylenol|advil|pain ?killers?|pills?|shots?|dose|nod|smile|push|kick|speech|lecture|talk|earful|piece of (?:his|her|their|my) mind|wrong|menus?|(?:new |more )?exercises?(?! (?:bike|mat|ball))|sherry|sodas?|pint|dram|juice|water(?! \\p{L})|cuppa|tea(?! (?:sets?|towels?|kettle|cozy|cosy|lights?|tin|leaves|cups?))|minutes?|hours?|days?(?! (?:pass|trip|at))|weeks?|months?)\\b";

/** What people cook for each other. */
export const DISHES = "(?:chili|soup|stew|pasta|lasagna|curry|risotto|pancakes|waffles|bread|banana bread|pizza|tacos|roast|casserole|pies?|tarts?|cookies|cakes?|muffins|brownies|dumplings|gnocchi|ramen|paella|omelets?|breakfast|lunch|dinner)";
/** What somebody is handed to eat, and is no present: "brought him a cheeseburger". A pizza oven may well be one. */
export const EATEN = `(?:${DISHES}|(?:cheese|ham)?burgers?|sandwich(?:es)?|tamales|burritos?|hot ?dogs?|fries|nachos|popsicles?|ice cream|milkshakes?|donuts?|doughnuts?|bagels?|croissants?|snacks?|steaks?|slices?|bites?)(?!\\p{L}| (?:makers?|ovens?|stones?|dish(?:es)?|stands?|pots?|kni(?:fe|ves)|tins?|pans?|box(?:es)?|cutters?|(?:cook)?books?|press|machines?|kits?|bowls?|molds?|baskets?|slicers?)(?!\\p{L}))`;

const SUM = "([$£€]\\d(?:[\\d.,]*\\d)?|(?:\\d+|ten|twenty|thirty|forty|fifty|sixty|an? hundred|two hundred) (?:bucks|dollars|euros|quid|pounds))";
export const RELATIVE = "m[ou]m|mama|dad|papa|gran(?:dma|dpa|ny|ma|pa)?|gram|nana?|lola|lolo|oma|opa|sis|bro|aunt(?:ie)?|uncle|cousin";
/** "$40 from Aunt Carol", "From Ruth: $200", "she slipped me $100". Not "$40 from the ATM", and "gloves, $55" is a price. */
const SUMS = [
  new RegExp(`${SUM} from (?!(?:the|an?|my (?:account|savings|check|paycheck)|our|savings|checking|venmo|work)(?!\\p{L}))\\p{L}`, "giu"),
  new RegExp(`\\bfrom [^:\\n.;,$£€]{2,40}: ?${SUM}`, "giu"),
  new RegExp(`\\b(?:g(?:av|va)e|slipped|handed|sent|mailed) (?:me|us|him|her|them|\\p{L}+)(?: (?:both|all|each))? ${SUM}`, "giu"),
];
/** "$20 - Ruth" and "$20 (gram)", when that is somebody. */
const sumWith = (people: readonly string[]) => new RegExp(`${SUM} ?(?:\\(|[-–—] ?)(?:${[...people.map(literally), RELATIVE, "us", "me"].join("|")})(?!\\p{L})`, "giu");
const WHAT = `(?!${NO_PRESENT})((?:[\\p{L}\\d'’-]+ ){0,4}?[\\p{L}\\d'’-]+)(?=\\s*(?:[.,;:!?\\n)]|$)|\\s(?:and|n|for|from|with|that|which|who|she|he|they|we|i|in|on|at|to|because|so|but|when|as|last|this|yesterday|today|tonight)(?!\\p{L}))`;
const WHOM = "(?:me|us|him|her|them|\\p{Lu}\\p{L}+)(?: (?:all|both|each))?";
const GAVE_ONE = [
  // "Her uncles gave them a goat."
  new RegExp(`\\b(?:g(?:av|va)e|sent|brought|handed|slipped|bought|got|made|built|knit(?:ted)?) ${WHOM} (?:an?|two|three) ${WHAT}`, "gu"),
  // "The crew had clubbed together for a sewing machine", "Rhys drove all night with a telescope for Edie".
  new RegExp(`\\b(?:(?:chipped|pitched|threw|chucked) in|clubbed together|went (?:in together|halves))(?: together)? (?:for|on|to (?:buy|get) ${WHOM}) (?:an?|two|three) ${WHAT}`, "gu"),
  // "Alois rolled in a whole wheel of cheese for them", "Dad had a drill for me".
  new RegExp(`\\b(?:brought|bought|got|had|ordered|found|picked (?:up|out)|(?:rolled|carried|hauled|lugged) in|built|knit(?:ted)?|sewed|crocheted|carved|wrapped) (?:an?|two|three|some) (?!${NO_PRESENT}|${EATEN})((?:[\\p{L}\\d'’-]+ ){0,5}?[\\p{L}\\d'’-]+)(?= for (?:me|us|him|her|them|\\p{Lu}\\p{L}+)(?!\\p{L}))`, "gu"),
  new RegExp(`(?<=\\b(?:came?|show(?:ed|s)|turn(?:ed|s)|arrived?|stopped|dropped|popped|swung|flew|flown|drove|driven|walked|rolled|returned)(?!\\p{L})[^.!?\\n]{0,60}) with (?:an?|two|three) (?!${NO_PRESENT})((?:[\\p{L}\\d'’-]+ ){0,4}?[\\p{L}\\d'’-]+)(?= for (?:me|us|him|her|them|\\p{Lu}\\p{L}+)(?!\\p{L}))`, "gu"),
  // "I sent him home with shortbread."
  new RegExp(`\\bsent ${WHOM} (?:home|off|away|back) with (?:(?:an?|the|some|his|her|their|my|our) )?(?!(?:an?|the|some|his|her|their|my|our) )${WHAT}`, "gu"),
];

const FAMILY = new RegExp(`^(?:${RELATIVE}|(?:grand|step)?(?:mother|father|parents|mom|dad)|sister|brother|folks|in-?laws|(?:mother|father|sister|brother)-in-law|niece|nephew)(?= |$)`, "iu");
const NAME = "(?:(?:aunt(?:ie)?|uncle|cousin|mrs?\\.?|ms\\.?|dr\\.?) )?\\p{L}[\\p{L}-]*";
const PARCEL = "(?:box|package|parcel|envelope)";
/** "The box from Grandma and Grandpa", "my mother's package finally showed up". */
const SENT_BY = [
  new RegExp(`\\b${PARCEL} from (?:my |our )?(${NAME})(?: (?:and|n|&|\\+) (?:my |our )?(${NAME}))?`, "iu"),
  new RegExp(`(?<!\\p{L})(${NAME})['’]s (?:\\p{L}+ )?${PARCEL}(?=[^.!?\\n]{0,40}\\b(?:came|comes|arrived|showed up|turned up|got here|made it|is here|was (?:here|waiting|on)|on the (?:steps?|porch|stoop|doorstep|mat))\\b)`, "iu"),
];
/** Whose parcel came, and where the note says so: what is taken out of it is from them. A shop or a country is nobody. */
export function senderIn(text: string, people: readonly string[]): { names: string[]; at: number } | null {
  for (const pattern of SENT_BY) {
    const match = pattern.exec(text);
    const names = [match?.[1], match?.[2]].flatMap((name) => (name && (FAMILY.test(name) || people.some((other) => isIn(name, other) || isIn(other, name))) ? [people.find((other) => isIn(name, other)) ?? name] : []));
    if (match && names.length > 0) return { names, at: match.index };
  }
  return null;
}

/** Presents that the note tells of and nobody found, in the order they come up. */
export function overlookedPresents(text: string, found: readonly string[], people: readonly string[]): { said: string; at: number }[] {
  const names = people.filter((one) => !ME.test(one) && !WE.test(one));
  const all = [...SUMS, sumWith(names), ...GAVE_ONE].flatMap((pattern) => [...text.matchAll(pattern)].map((match) => ({ said: match[1] ?? "", at: match.index + match[0].lastIndexOf(match[1] ?? "") })));
  const isFound = (said: string) => {
    const own = words(said).filter((word) => !SMALL.has(word));
    return own.length === 0 || found.some((other) => isIn(said, other) || isIn(other, said) || words(other).some((word) => own.includes(word)));
  };
  return all
    .filter(({ said }, index) => !isFound(said) && !NOTHING.test(said) && all.findIndex((other) => other.at === all[index]?.at) === index)
    .sort((a, b) => a.at - b.at);
}

const AND = "(?:,|\\+|&|and|n)";
/** "Mom - slippers", "annie + tom: a gift card" */
const LISTED = {
  before: /(?:^|[\n,;.:!+&]|(?<!\p{L})(?:and|n))\s*(?:for )?(?:my |our )?$/iu,
  after: new RegExp(`^(?:\\s*${AND}\\s*(?:my |our )?\\p{L}+(?: \\p{L}+)?)*\\s*(?:[-–—=:]|->|→)\\s*[\\p{L}\\d$£€]`, "iu"),
};
/** "Dana - lunch at last, gave her the scarf": what stands there is no present, and she was there. */
const MET_THEN = /^[^,;\n]*(?<!\p{L})(?:breakfast|brunch|lunch(?! ?(?:box|bag))|dinner(?! (?:plates?|set|service))|supper|drinks|coffee(?! (?:beans|makers?|mugs?|grinders?|tables?|machines?|press|cups?|pots?|sets?))|walk(?:ed)?|party|came|met|saw|visit(?:ed)?|called|hug(?:ged)?|(?:gave|handed|brought) (?:him|her|them))(?!\p{L})/iu;
/** One line of such a list, whoever it is about. */
const LINE = /(?:^|[\n,;.!?])\s*\p{L}[^\n,;.!?:=–—-]{0,30}?\s*(?:[-–—=:]|->|→)\s*[\p{L}\d$£€]/gu;
/** "A scooter (Grandma)", "a drum (from Omar and Dana)", and not "with the crew (Ben, Dana)" or "the teacher (June) says". */
const IN_BRACKETS = {
  before: new RegExp(`(?<!(?<!\\p{L})with [^,;.()]*)\\((?:(?:from|for|to|by) )?(?:[\\p{L} .]+${AND}\\s*)?$`, "iu"),
  after: new RegExp(`^(?:\\s*${AND}\\s*[\\p{L} .]+)?\\)(?=\\s*(?:$|[.,;:!?/]|${AND}(?!\\p{L})))`, "iu"),
};
const BUYING = "(?<!\\p{L})(?:bought|ordered|found|picked (?:up|out)|wrapped|mailed|shipped|sent|got|knit(?:ted)?|sewed|crocheted)";
/** "Ordered the boots for Dad" */
const FOR_THEM = new RegExp(`${BUYING} [^.!?\\n]{2,60}\\bfor (?:my |our )?(?:\\p{L}+ ${AND} )?$`, "iu");
/** "Mailed Tess a book", "got my mom the good scissors" */
const TO_THEM = { before: new RegExp(`${BUYING} (?:my |our )?$`, "iu"), after: /^\s+(?:an?|the|some|his|her|their|two|three|that|those|this|these|\d+|[$£€]\d)(?!\p{L})/iu };
/** "Caroline's Christmas parcel came", "wrapped Dana's present" */
const THEIR_PARCEL = /^['’]?s\s+(?:\p{L}+ ){0,2}?(?:parcels?|packages?|box(?:es)?|presents?|gifts?|cards?|letters?|envelopes?|stockings?)(?!\p{L})/iu;
/** "Rhys and Olwen sent a magic set", "my sis had put in a hat", and not "sent me home with a jar", "sent back the soup" or "sent me the pics". */
const SENT_IT = new RegExp(
  `^(?:\\s+${AND}\\s+(?:my |our )?\\p{L}+)?\\s+(?:(?:has|had|have|also|just|finally|even) )*(?:sent|mailed|shipped|put in)(?!\\p{L}|(?: \\p{L}+)? (?:home|back|out|off|away|over|for)(?!\\p{L})|(?: (?:me|us|him|her|them))? (?:(?:an?|the|some|more|two|three|his|her|their|my|our) )?${NO_PRESENT})`,
  "iu",
);
/** "Thank-you notes to write: Ruth (placemats), Omar": whoever is written to is somewhere else. */
const THANKED = /\bthank[- ]?you(?:['’]?s| (?:letters?|notes?|cards?))(?!\p{L})(?:(?!(?<!\p{L})(?:with|at|then|came|met|saw|while|before|after)(?!\p{L}))[^.!?\n])*?(?:[:,;&+]|(?<!\p{L})(?:to|for|and|n))\s*(?:my |our )?$/iu;
/** "Drew Omar for Secret Santa", "Leo drew some kid named Marcus": a name out of a hat. */
const DRAWN = { before: /(?<!\p{L})dr[ae]wn? (?:(?:some|a|the) (?:\p{L}+ )?(?:named|called) )?$/iu, game: /\b(?:secret santa|gift (?:exchange|swap)|yankee swap|out of (?:the|a) hat|drew names)\b/i };
/** "$20 - Ruth, by mail" */
const BY_MAIL = /^\s*[,(]?\s*(?:by|in the) (?:mail|post)(?!\p{L})/iu;
/** "The socks from Grandma", and not "a visit from Ben" or "back from Ben's". */
const FROM_THEM = { before: new RegExp(`(?<!\\p{L}|visits? )from (?:my |our )?(?:\\p{L}+ ${AND} )?$`, "iu"), after: /^(?!['’]?s(?!\p{L}))/iu };
/** "She loved it", "gave it to her": whoever got it was there after all. */
const WAS_THERE = /(?<!\p{L})(?:(?:he|she|they)(?:['’](?:d|s|ve))? (?!sent|mailed|shipped|needs?|wants?|asked|said (?:nothing|he|she)|has|have)\p{L}|(?:gave|handed) (?:(?:it|them) to )?(?:him|her|them)(?!\p{L}))/iu;

/**
 * Whether all that a note says of somebody, by any of their `names`, is what
 * they get, or what came from them by mail. "Shopping done: Mom - slippers,
 * Dad - a drill" is no meeting with either of them.
 */
export function onlyGetsSomething(names: readonly string[], text: string): boolean {
  // "Leo's bday at annies": in a note without apostrophes that is her place.
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...names].sort((a, b) => b.length - a.length).map((name) => name.trim().split(/\s+/).map(literally).join("\\s+")).join("|")})(?=s?(?![\\p{L}\\p{N}]))`, "giu");
  const stands = sentencesOf(text).flatMap((sentence) => [...sentence.matchAll(pattern)].map((found) => ({ before: sentence.slice(0, found.index), after: sentence.slice(found.index + found[0].length) })));
  const isBought = ({ before, after }: { before: string; after: string }) => FOR_THEM.test(before) || (TO_THEM.before.test(before) && TO_THEM.after.test(after));
  const isListed = ({ before, after }: { before: string; after: string }) => LISTED.before.test(before) && LISTED.after.test(after) && !MET_THEN.test(after);
  const isDrawn = ({ before, after }: { before: string; after: string }) => DRAWN.before.test(before) && DRAWN.game.test(before + after);
  const isNamed = ({ before, after }: { before: string; after: string }) =>
    isListed({ before, after }) || (IN_BRACKETS.before.test(before) && IN_BRACKETS.after.test(after)) || THEIR_PARCEL.test(after) || SENT_IT.test(after) || BY_MAIL.test(after) || (FROM_THEM.before.test(before) && FROM_THEM.after.test(after)) || THANKED.test(before);
  // On a list of several, "she" is somebody else.
  const isList = [...text.matchAll(LINE)].length > 1;
  return stands.length > 0 && stands.every((one) => isNamed(one) || isBought(one) || isDrawn(one)) && !(stands.some((one) => isBought(one) || isDrawn(one) || (!isList && isListed(one))) && WAS_THERE.test(text));
}
