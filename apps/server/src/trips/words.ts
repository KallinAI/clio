import { literally } from "../assist/match.ts";

/** What the words of an entry say about being on the way, for the places that are nowhere on the map. No database. */

/** "in Duluth", "drove up to Duluth", but not "at Kasama": that is a restaurant, and a town as well. */
export const isSpokenOfAsTown = (words: string, name: string) =>
  new RegExp(
    `(?<!\\p{L})(?:(?:in|near|around|outside|outside of|through|across|visit(?:ed|ing)?|explor(?:ed|ing))|(?:drove|drive|driving|flew|fly|flying|flight|train|bus|ferry|trip|travel(?:l?ed|l?ing)?)(?!\\p{L})[^.!?\\n]{0,40}?(?<!\\p{L})(?:to|into))\\s+(?:the\\s+|downtown\\s+|old\\s+)?${literally(name)}(?!\\p{L})`,
    "iu",
  ).test(words);

/** Who came home: "Dana flew home" is somebody else, and so is "Dana's flight home". */
const YOU = "(?:^|[.!?,;:–—\\n(]\\s*|\\b(?:i|we)(?:['’](?:re|m)| are| am| were| was)?\\s+|\\b(?:then|and|finally|just|the|our|my|a|long|early|late|to|on|got|took|caught)\\s+)";
/** Nobody flies home from work. */
const FLEW_HOME = new RegExp(`${YOU}(?:flew|flying|flight|plane|red[- ]?eye|ferry)(?:\\s+(?:back|straight|all the way))?\\s+home\\b`, "i");
const CAME_HOME = new RegExp(`${YOU}(?:drove|drive|driving|train|bus|ride|road|way|trip|got|made it|arrived|came|back|landed)(?:\\s+(?:back|straight|all the way|safely))?\\s+home\\b|(?:^|[.!?\\n]\\s*)home (?:again|at last|sweet home)\\b`, "i");
const TO_COME = /\b(?:tomorrow|next week|soon|will|book(?:ed|ing)?|tickets?|going to)\b/i;

/** Whether you came home from a trip that day. Most ways to say that are said of every evening too: those are a "maybe", unless it was travel. */
export function saysHome(words: string, tags: readonly string[]): boolean | "maybe" {
  const said = words.split(/(?<=[.!?\n])\s+/).filter((sentence) => !TO_COME.test(sentence));
  if (said.some((sentence) => FLEW_HOME.test(sentence))) return true;
  return said.some((sentence) => CAME_HOME.test(sentence)) && (tags.some((tag) => tag.toLowerCase() === "travel") || "maybe");
}

const WAYS: Record<string, RegExp> = { car: /\b(?:drove|drive|driving|road trip)\b/i, train: /\btrain\b/i, bus: /\bbus\b/i };
/** How you got around: whoever drove there is on the way back with "the drive home". */
export const waysIn = (words: string) => Object.keys(WAYS).filter((way) => WAYS[way]?.test(words));

/** Whether a town is where you set out from ("Chicago to Madison") or came back to ("train back to Chicago"). Most often that is home. */
export const baseIn = (words: string, name: string) =>
  new RegExp(`(?<!\\p{L})back (?:to|in|at) (?:the )?${literally(name)}(?!\\p{L})`, "iu").test(words) ||
  // By its capital, or "dinner in Chicago to celebrate" would lead to a town called Celebrate.
  new RegExp(`(?<!\\p{L})(?<!(?:[Hh]ome|[Bb]ack) from )${literally(name)}(?: up| down| over| out)? to (?:the )?\\p{Lu}`, "u").test(words);
