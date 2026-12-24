import { isIn, ME, WE } from "./held.ts";
import { literally, SMALL, words } from "./match.ts";

/**
 * What is given in a note, by rules alone: what is handed over all day long and
 * is no present, and the presents that a model reads past next to others.
 */

/** "Gave me a ride", "sent us the link", "got a table". */
export const NO_PRESENT =
  "(?:ride|lift|hug|kiss|call|texts?|messages?|voicemails?|e?-?mails?|letters?|notes?|numbers?|hand|look|tour|heads|break|chance|keys?|hard time|high five|beers?|drinks?|coffee(?! (?:table|maker|machine|grinder|mug|beans|press))|cup|glass(?! \\p{L})|glass of|room|table(?! (?:lamp|saw|runner))|seats?|cold|flu|headache|fever|creeps|bath(?! \\p{L})|walk|quote|bill|bit|lot|few|pictures?|photos?(?! (?:album|book|frame|calendar))|pics?|selfies?|videos?(?! games?)|links?|songs?|memes?|screenshots?|update|warning|invit(?:e|ation))\\b";

const SUM = "([$£€]\\d(?:[\\d.,]*\\d)?)";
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
  new RegExp(`\\b(?:(?:chipped|pitched) in|clubbed together|went (?:in together|halves))(?: together)? (?:for|on) (?:an?|two|three) ${WHAT}`, "gu"),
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
    .filter(({ said }, index) => !isFound(said) && all.findIndex((other) => other.at === all[index]?.at) === index)
    .sort((a, b) => a.at - b.at);
}
