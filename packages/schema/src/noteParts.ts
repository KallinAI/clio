import { MAX_NOTE_CHARS, MAX_NOTE_FILES } from "./notes.ts";

/**
 * What is too much for one note becomes several, one after the other. Nobody
 * should have to cut a long letter into pieces, and none of it may be lost.
 */

/** Where words may be parted, the best first: at an empty line, the end of a line, of a sentence, of a word. */
const BREAKS = [/\n[^\S\n]*\n\s*/g, /\n\s*/g, /[.!?\u2026]["\u201d\u2019)\]]*\s+/g, /\s+/g];

const isHalf = (code: number) => code >= 0xd800 && code <= 0xdbff;

/** How far the first part goes. At least half of what fits, or a text with one empty line near its beginning would become many short notes. */
function endOfPart(text: string): number {
  const room = text.slice(0, MAX_NOTE_CHARS);
  for (const between of BREAKS) {
    const ends = [...room.matchAll(between)].map((found) => found.index + found[0].length).filter((end) => end >= MAX_NOTE_CHARS / 2);
    const last = ends.at(-1);
    if (last !== undefined) return last;
  }
  // One word without an end. An emoji is two characters, and half of one is nothing.
  return isHalf(room.charCodeAt(room.length - 1)) ? MAX_NOTE_CHARS - 1 : MAX_NOTE_CHARS;
}

/** The words of each note it takes to hold all of these. Only the blank space where they are parted goes. */
export function textInParts(text: string): string[] {
  if (text.length <= MAX_NOTE_CHARS) return [text];
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > MAX_NOTE_CHARS) {
    const end = endOfPart(rest);
    parts.push(rest.slice(0, end).trimEnd());
    rest = rest.slice(end).trimStart();
  }
  return rest === "" ? parts : [...parts, rest];
}

/** How many notes it takes to hold some words and files. */
export const notesNeeded = (text: string, files = 0): number => Math.max(textInParts(text).length, Math.ceil(files / MAX_NOTE_FILES), 1);

/** The id of a further part, always the same for the same note, so that all of them can be sent again after a lost answer. The first keeps the id of the whole. */
export function partId(id: string, part: number): string {
  const last = (Number.parseInt(id.slice(-12), 16) + part) % 2 ** 48;
  return id.slice(0, -12) + last.toString(16).padStart(12, "0");
}
