import { addDays, birthdayInWords, dayIsOver } from "@forget-me-not/schema";
import { and, eq, or, sql } from "drizzle-orm";
import { putBirthday, takeBack } from "../birthdays.ts";
import type { DbOrTx } from "../db/client.ts";
import { asked, type AskedAbout, type AskedBirthday, notes, things } from "../db/schema.ts";
import { dropUnused, entriesOfNote } from "../placing.ts";
import { addThings, SaveProblem } from "../things.ts";
import { birthdayIn, birthdaysSaid, withAge } from "./birthdaysSaid.ts";
import { MOST_QUESTIONS } from "./change.ts";
import { type Doubt, keepDoubts, labelOf, NOBODY } from "./doubts.ts";
import { knownThings } from "./known.ts";
import { freshId, type KnownThing, norm } from "./match.ts";

/**
 * What becomes of the birthdays a note speaks of (birthdaysSaid.ts). One that
 * is said outright goes on the person's page at once. For the rest there is a
 * question: when it is, which is asked once a person and never again, whose it
 * is, or which of two days is right.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

type NoteRow = Pick<typeof notes.$inferSelect, "id" | "ownerId" | "day" | "timezone" | "capturedAt">;
const NO = "no";

/** What to ask, but for the entry it stands with. */
const question = (about: Omit<AskedBirthday, "put">, text: string, choices: Doubt["choices"], more: AskedAbout = {}): Omit<Doubt, "entryId"> => ({ kind: "birthday", text, choices, about: { ...more, birthday: about } });

const askWhen = ({ id, name }: Pick<KnownThing, "id" | "name">, maybe: readonly string[], turning: AskedBirthday["turning"], day: string) =>
  question(
    { ask: "when", personId: id, name, born: null, turning },
    `When is ${name}'s birthday?`,
    maybe.map((one) => ({ value: one, label: `${one.slice(-5) === day.slice(5) ? "That day, " : ""}${birthdayInWords(one)}` })),
  );

const askDiffers = ({ id, name }: Pick<KnownThing, "id" | "name">, has: string, born: string) =>
  question({ ask: "differs", personId: id, name, born, turning: null }, `${name}'s birthday is ${birthdayInWords(has)} in your log. Is it ${birthdayInWords(born)}?`, [
    { value: "yes", label: `Yes, ${birthdayInWords(born)}` },
    { value: NO, label: `No, ${birthdayInWords(has)}` },
  ]);

const askNew = (name: string, born: string) =>
  question({ ask: "new", personId: null, name, born, turning: null }, `${name} is not in your log yet. Add ${name}, with the birthday ${birthdayInWords(born)}?`, [
    { value: "new", label: `Add ${name}` },
    { value: NO, label: "No" },
  ]);

function askWhose(name: string | null, candidates: readonly KnownThing[], nearly: boolean, born: string) {
  const [only] = candidates;
  const isOne = nearly && candidates.length === 1 && only !== undefined;
  const text = isOne ? `${name}'s birthday is ${birthdayInWords(born)}. Is that ${only.name}?` : `${name ? `Which ${name}'s` : "Whose"} birthday is ${birthdayInWords(born)}?`;
  const choices = isOne ? [{ value: only.id, label: `Yes, ${only.name}` }] : candidates.slice(0, 6).map((one) => ({ value: one.id, label: labelOf(one) }));
  return question({ ask: "whose", personId: null, name, born, turning: null }, text, [...choices, name ? { value: "new", label: "Someone new" } : { value: NOBODY.value, label: "Someone else" }], nearly ? { nearly: true } : {});
}

/** Whether a page says just that, or that and the year. */
const says = (has: string | null | undefined, born: string) => has === born || (born.length === 5 && has?.slice(-5) === born);
/** Whether a birthday says nothing new but the year. */
const isMore = (has: string, born: string) => has.length === 5 && born.endsWith(has);

/** Puts down the birthdays a note says outright, and keeps what it leaves to ask. `decided` is whom you meant by a name. */
export async function seeToBirthdays(tx: DbOrTx, note: NoteRow, words: string, decided: Readonly<Record<string, string>>): Promise<void> {
  const { ownerId, id: noteId, day, timezone, capturedAt } = note;
  // Between midnight and four, "today" can be either day.
  const late = !dayIsOver(addDays(day, -1), timezone, capturedAt);
  const said = birthdaysSaid(words, { day, late }, await knownThings(tx, ownerId), decided);
  if (said.length === 0) return;

  const before = await tx
    .select({ noteId: asked.noteId, kind: asked.kind, state: asked.state, text: asked.text, about: asked.about })
    .from(asked)
    .where(and(eq(asked.ownerId, ownerId), or(eq(asked.kind, "birthday"), eq(asked.noteId, noteId))));
  const isOpen = before.filter((row) => row.noteId === noteId && row.state === "open");
  const pages = await tx.select({ id: things.id, has: sql<string | null>`${things.data} ->> 'birthday'` }).from(things).where(and(eq(things.ownerId, ownerId), eq(things.kind, "person")));
  const has = (id: string) => pages.find((page) => page.id === id)?.has ?? null;

  const doubts: Omit<Doubt, "entryId">[] = [];
  for (const { who, born, maybe, turning } of said) {
    if (who.type === "known") {
      const { id, name } = who.thing;
      const its = has(id);
      if (!born) {
        if (!its && !before.some(({ about: { birthday } }) => birthday?.ask === "when" && birthday.personId === id)) doubts.push(askWhen(who.thing, maybe, turning, day));
      } else if (its && !says(its, born) && !isMore(its, born)) doubts.push(askDiffers(who.thing, its, born));
      else if (!says(its, born) && !before.some(({ noteId: from, about: { birthday } }) => from === noteId && birthday?.personId === id && birthday.born === born)) {
        // What you took off again stays off.
        const put = await putBirthday(tx, ownerId, id, born);
        const about: AskedBirthday = { ask: null, personId: id, name, born, turning: null, ...(put ? { put } : {}) };
        await tx.insert(asked).values({ ownerId, noteId, kind: "birthday", text: `${name}'s birthday is ${birthdayInWords(born)}.`, about: { birthday: about }, state: "answered" });
      }
    } else if (born && !isOpen.some(({ kind, about: { link } }) => kind === "which" && norm(link?.name ?? "") === norm(who.name ?? ""))) {
      // Until it is settled which Sam the note means, there is no asking about his birthday.
      if (who.type === "new") doubts.push(askNew(who.name, born));
      else if (!who.candidates.some(({ id }) => says(has(id), born))) {
        // Whoever has another birthday is not meant.
        const could = who.candidates.filter(({ id }) => !has(id));
        // A "her" that is none of them is somebody the note does not name.
        if (could.length > 0 || who.name !== null) doubts.push(askWhose(who.name, could.length > 0 ? could : who.candidates, who.nearly === true, born));
      }
    }
  }
  const fresh = doubts.filter(({ text }) => !before.some((row) => row.text === text)).slice(0, Math.max(0, MOST_QUESTIONS - isOpen.length));
  if (fresh.length === 0) return;
  const [entry] = await entriesOfNote(tx, noteId);
  await keepDoubts(tx, ownerId, noteId, fresh.map((doubt) => ({ ...doubt, entryId: entry?.id ?? null })), isOpen.length);
}

/** What an answer about a birthday comes to. By then the question counts as answered, or it would go with the others about that person. */
export async function answerBirthday(tx: DbOrTx, ownerId: string, row: typeof asked.$inferSelect, answer: string): Promise<{ about?: AskedAbout; more?: Doubt[] }> {
  const { birthday } = row.about;
  if (!birthday || answer === NO || answer === NOBODY.value) return {};
  const { ask, name, turning } = birthday;
  let { personId, born } = birthday;
  if (ask === "when") {
    const [note] = await tx.select({ day: notes.day }).from(notes).where(eq(notes.id, row.noteId));
    const day = note?.day ?? "";
    born = row.choices.some(({ value }) => value === answer) ? answer : birthdayIn(answer, day);
    if (!born) throw new SaveProblem(400, "Write the date like March 14, or March 14, 1990.");
    born = withAge(born, turning, day);
  }
  if (!born) return {};
  if (answer === "new" && name) {
    personId = freshId(row.noteId, `birthday|${norm(name)}`);
    await addThings(tx, ownerId, [{ id: personId, kind: "person", name: name.slice(0, 200), data: {}, allowSameName: true }], "note");
  } else if (ask === "whose") {
    const picked = (await knownThings(tx, ownerId)).find(({ id, kind }) => id === answer && kind === "person");
    if (!picked) throw new SaveProblem(409, "That one is not in your log any more. Pick another.");
    personId = picked.id;
    const [page] = await tx.select({ has: sql<string | null>`${things.data} ->> 'birthday'` }).from(things).where(eq(things.id, personId));
    if (page?.has && !isMore(page.has, born)) return says(page.has, born) ? {} : { more: [{ ...askDiffers(picked, page.has, born), entryId: row.entryId }] };
  }
  const put = personId ? await putBirthday(tx, ownerId, personId, born) : undefined;
  return put ? { about: { ...row.about, birthday: { ...birthday, personId, born, put } } } : {};
}

/** Takes a birthday that a note brought off its page, for good: the same note does not put it there another time. False when there is none. */
export async function takeOffBirthday(tx: DbOrTx, ownerId: string, id: string): Promise<boolean> {
  const [row] = await tx
    .update(asked)
    .set({ state: "skipped" })
    .where(and(eq(asked.id, id), eq(asked.ownerId, ownerId), eq(asked.kind, "birthday"), eq(asked.state, "answered")))
    .returning({ ownerId: asked.ownerId, about: asked.about });
  if (!row) return false;
  await takeBack(tx, [row]);
  const { personId, ask } = row.about.birthday ?? {};
  // Somebody who came in with that birthday alone goes with it.
  if (personId && (ask === "new" || ask === "whose")) await dropUnused(tx, ownerId, [personId]);
  return true;
}
