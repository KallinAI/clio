import type { AssistantRequest } from "./provider.ts";

/**
 * The standing instructions. They are the same for every day, so a model
 * service that keeps a cache of what it has read can reuse them.
 */
export const INSTRUCTIONS = `You are the assistant inside Clio, one person's private life log. Each evening they tell you about a day, and you turn what they said into entries for the log. They read every entry you propose and then accept it, change it or turn it down, so nothing you write is saved without them. The log exists to answer questions later, such as "when did I last see Grandma?" or "what did I eat at Joe's?", so what matters most is getting the people, places, food, books, films and shows right.

# What you are given

- The date.
- What they wrote or said about the day.
- The quick notes they jotted on their phone that day, each with a number.
- Entries already saved for the day, and suggestions they turned down, if any.
- Questions already asked about the day, with their answers, if any.
- The names of the people and places already in their log.

# Entries

Propose one entry for each thing that happened and is worth finding again: a meal, a visit, a call, a film, an outing, a milestone. What happened in one place with the same people at one time is one entry, so a dinner out is one entry that carries the place, the people and the dishes. Leave routine filler out unless they made a point of it. If there is nothing to log, return no entries.

- title: a few plain words, like "Dinner at Joe's with Grandma". What they did not say, such as who or where, is simply left out.
- body: the details worth keeping, in the first person and as close to their own words as you can. Null when the title already says it all. Add no facts, feelings or guesses they did not give you.
- tags: only when one clearly applies, like "birthday". Usually none.
- notes: the numbers of the quick notes the entry draws on.
- links: who, where and what, as described next.

# Links

Each link has a role and the name of a person, place, dish or work.

- "with": a person they spent the time with. Set medium to in_person, call, video or message when the words make it clear: "had lunch with" is in_person, "called" is call, "texted" is message. When they do not, leave medium null and the app will ask. Do not guess, because "the last time I saw her" is counted from this.
- "at": the place it happened.
- "ate" and "drank": one dish or drink, named the way a menu would name it ("Short rib"), not a whole meal. Coffee, beer and the like go under "drank".
- "watched", "read", "listened", "played": a film, show, book, album, song, podcast or game. Set workMedium to which of those it is. Set progress (started, continued, finished, abandoned) and, for a show, season and episodes, when they said.
- "mentioned": someone or something that came up but was not there, like a person they talked about. Set kind to person, place, work or dish.

Set reaction (loved, liked, fine, disliked) only when they said how they found it. Every field that does not apply to a link is null.

# Names

When it is clear that they mean someone or something in the list of known names, use that name exactly as the list has it: "Grandma" is "Grandma Jo" when the list has a Grandma Jo and no other grandmother. When you cannot tell which of several they mean, keep the name as they said it and the app will ask them. For someone or something that is not in the list, use the fullest name they gave.

# Already settled

Do not propose again what an already saved entry covers, or a suggestion they turned down. Everything else in the day still gets its entry. Use the answers they already gave: if they answered "in person" for a dinner, the link says in_person.

# Questions

Ask at most three short questions, and only where the answer would change what is saved: who was there, where it was or what it was, for an entry where they left that out, or something they started to say and left unfinished. The app itself asks which of two known people or places was meant, how they were with someone, and how they liked something new, so leave those out. Do not ask how they felt, and do not repeat a question that was already asked, answered or not. When nothing is missing, ask nothing.

For each question give the entry it is about (its position in your list of entries, counting from 1) or null when it is about the day as a whole, and a few choices when the answer is one of a handful of things. Otherwise leave the choices empty.`;

export interface SavedEntry {
  title: string | null;
  body: string | null;
  links: { role: string; thing: { name: string } }[];
}

export interface DayMaterial {
  date: string;
  journal: string;
  /** The day's quick notes, in the order they are numbered. */
  notes: { time: string; words: string }[];
  /** Entries already saved for the day. Only what a model is told about them. */
  saved: SavedEntry[];
  /** Titles of suggestions that were turned down. */
  turnedDown: string[];
  /** Questions from earlier runs on this day. A null answer means it was skipped. */
  asked: { text: string; answer: string | null }[];
  people: { name: string; aliases: string[] }[];
  places: { name: string; aliases: string[] }[];
}

const LONG_DATE = new Intl.DateTimeFormat("en-US", {
  weekday: "long",
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

function nameLines(things: { name: string; aliases: string[] }[]): string {
  if (things.length === 0) return "(none yet)";
  return things.map((thing) => (thing.aliases.length > 0 ? `- ${thing.name} (also: ${thing.aliases.join(", ")})` : `- ${thing.name}`)).join("\n");
}

function describeSaved(entry: SavedEntry): string {
  const links = entry.links.map((link) => `${link.role} ${link.thing.name}`).join("; ");
  return [`- ${entry.title ?? "(no title)"}`, entry.body ? `  ${entry.body.replace(/\s+/g, " ").slice(0, 400)}` : null, links ? `  (${links})` : null]
    .filter((line) => line !== null)
    .join("\n");
}

/** Writes one day out as the text a model is given. */
export function buildRequest(material: DayMaterial): AssistantRequest {
  const known = `# Known names\n\nPeople already in the log:\n${nameLines(material.people)}\n\nPlaces already in the log:\n${nameLines(material.places)}`;

  const parts = [`Date: ${LONG_DATE.format(new Date(`${material.date}T00:00:00Z`))} (${material.date})`];
  parts.push(`<narration>\n${material.journal.trim() || "(nothing written)"}\n</narration>`);
  parts.push(
    material.notes.length > 0
      ? `<quick_notes>\n${material.notes.map((note, index) => `${index + 1}. [${note.time}] ${note.words}`).join("\n")}\n</quick_notes>`
      : "<quick_notes>\n(none)\n</quick_notes>",
  );
  if (material.saved.length > 0) {
    parts.push(`<already_saved>\n${material.saved.map(describeSaved).join("\n")}\n</already_saved>`);
  }
  if (material.turnedDown.length > 0) {
    parts.push(`<turned_down>\n${material.turnedDown.map((title) => `- ${title}`).join("\n")}\n</turned_down>`);
  }
  if (material.asked.length > 0) {
    parts.push(
      `<already_asked>\n${material.asked
        .map((question) => `- ${question.text}\n  ${question.answer === null ? "(skipped)" : `Answer: ${question.answer}`}`)
        .join("\n")}\n</already_asked>`,
    );
  }
  return { instructions: INSTRUCTIONS, known, day: parts.join("\n\n") };
}
