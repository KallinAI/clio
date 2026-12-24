import { and, eq, inArray, sql } from "drizzle-orm";
import { takeBackOfNotes } from "../birthdays.ts";
import type { DbOrTx } from "../db/client.ts";
import { asked, type AskedAbout, listItems, things } from "../db/schema.ts";
import { mergePeople } from "../people.ts";
import { entriesOfNote } from "../placing.ts";
import { sameNameThings, SaveProblem } from "../things.ts";
import { changeEntry, freshThing, type NewThing, put } from "./change.ts";
import { LEFT_OUT } from "./guess.ts";
import { once } from "./join.ts";
import { knownThings } from "./known.ts";
import { type KnownThing, norm, words } from "./match.ts";
import { isNamedIn } from "./mentioned.ts";
import { barely, type SaidWho, whoSaid } from "./relations.ts";

/**
 * What becomes of your answer to whom a name means. The assistant had made a
 * guess (guess.ts), and whoever it took it for is on the entries of the note.
 * Now they stay, somebody else takes their place, or nobody does.
 *
 * Every function here is scoped to one owner. Nothing reads or writes across accounts.
 */

type AskedRow = typeof asked.$inferSelect;
type Made = AskedRow["made"];

/** What you say of them, besides their name. */
type Told = Omit<SaidWho, "name">;
const NOTHING_TOLD: Told = { relationship: null, also: [], more: null };

/** Whom you mean, as you answered. */
type Meant = ({ is: "guess" } & Told) | ({ is: "other"; person: KnownThing } & Told) | ({ is: "new"; name: string } & Told) | { is: "nobody" };

const goesBy = ({ name, aliases }: KnownThing, wanted: readonly string[]) => [name, ...aliases].some((other) => wanted.every((word) => words(other).includes(word)));

/** Reads an answer: one that was picked, or a name, or who somebody is, in your own words. */
function meantBy(answer: string, { about, choices }: AskedRow, said: string, people: readonly KnownThing[]): Meant {
  if (answer === LEFT_OUT) return { is: "nobody" };
  if (answer === "new") return about.fresh ? { is: "guess", ...NOTHING_TOLD } : { is: "new", name: said, ...NOTHING_TOLD };
  const is = (person: KnownThing, told: Told): Meant => (person.id === about.guess ? { is: "guess", ...told } : { is: "other", person, ...told });
  const picked = people.find(({ id }) => id === answer);
  if (picked) return is(picked, NOTHING_TOLD);
  if (choices.some(({ value }) => value === answer)) throw new SaveProblem(409, "That one is not in your log any more. Pick another.");
  const nobody = barely(answer);
  if (nobody === "nobody") return { is: "nobody" };
  if (nobody !== null) throw new SaveProblem(400, `"${answer}" does not say who that is. Write a name or who they are to you, or skip this one.`);
  // "Mom" is whoever goes by that, before it says what somebody is to you.
  const [mine, more] = sameNameThings(people, { kind: "person", name: answer, placeId: null });
  if (mine && !more) return is(mine, NOTHING_TOLD);
  const { name, ...told } = whoSaid(answer);
  if (!name || norm(name) === norm(said)) return { is: "guess", ...told };
  const exact = sameNameThings(people, { kind: "person", name, placeId: null });
  // "Okafor" is enough for the one Okafor there is.
  const those = exact.length > 0 ? exact : people.filter((person) => goesBy(person, words(name)));
  const [one, another] = those;
  if (another) throw new SaveProblem(409, `More than one person in your log goes by "${name}". Write their whole name, or pick one.`);
  return one ? is(one, told) : { is: "new", name, ...told };
}

/** Puts somebody else, or nobody, in the place of the one the assistant had guessed: on the entries of the note, in what their tags say, and on lists. */
async function inPlaceOf(tx: DbOrTx, ownerId: string, question: AskedRow, guess: KnownThing, said: string, to: { id: string; fresh?: NewThing } | null): Promise<void> {
  const { noteId } = question;
  // A birthday it gave them was not theirs either. Whose it is, is looked at anew once this is answered.
  await takeBackOfNotes(tx, [noteId]);
  for (const { id } of await entriesOfNote(tx, noteId)) {
    await changeEntry(tx, ownerId, id, (save, { sources, tagValues }) => {
      const isIn = save.links.some(({ thingId }) => thingId === guess.id);
      if (!isIn && !tagValues.some(({ thing }) => thing?.id === guess.id)) return false;
      // Another note of the same entry says their whole name, so they stay for that one.
      const others = sources.notes.filter((note) => note.id !== noteId).map(({ text, media }) => [text, ...media.map(({ transcript }) => transcript)].filter(Boolean).join("\n"));
      const stays = words(guess.name).length > 1 && others.some((text) => isNamedIn(text, guess.name));
      if (to?.fresh) save.newThings.push(to.fresh);
      save.links = once(save.links.flatMap((link) => (link.thingId !== guess.id ? [link] : [...(stays ? [link] : []), ...(to ? [{ ...link, thingId: to.id }] : [])])));
      save.tagValues = tagValues.map(({ tag, name: detail, thing, words: its, set }) => {
        const values = thing?.id === guess.id && !stays ? (to ? { thingId: to.id } : { words: said }) : thing ? { thingId: thing.id } : { words: its ?? "" };
        return { tag, detail, ...values, set };
      });
      return true;
    });
  }
  await tx
    .update(listItems)
    .set({ suggestedBy: to?.id ?? null, updatedAt: sql`${listItems.updatedAt}` })
    .where(and(eq(listItems.noteId, noteId), eq(listItems.suggestedBy, guess.id)));
  // "How were you with Sam?" is about whoever that is now.
  const open = and(eq(asked.noteId, noteId), eq(asked.state, "open"), inArray(asked.kind, ["medium", "reaction"]), sql`${asked.about} -> 'thingIds' ? ${guess.id}`);
  if (to) await tx.update(asked).set({ about: sql`replace(${asked.about}::text, ${guess.id}, ${to.id})::jsonb` }).where(open);
  else await tx.delete(asked).where(and(open, sql`jsonb_array_length(${asked.about} -> 'thingIds') = 1`));
}

/** Says of somebody what they go by too, and who they are to you. A name that is in theirs already adds nothing, and one of somebody else's is theirs. */
export async function addTo(tx: DbOrTx, person: Pick<KnownThing, "id" | "name" | "aliases">, said: string | null, relationship: string | null, mine: readonly KnownThing[]): Promise<void> {
  const isTold = said === null || goesBy({ ...person } as KnownThing, words(said)) || sameNameThings(mine.filter(({ id }) => id !== person.id), { kind: "person", name: said, placeId: null }).length > 0;
  if (isTold && relationship === null) return;
  await tx
    .update(things)
    .set({
      ...(isTold ? {} : { aliases: sql`array_append(${things.aliases}, ${said})` }),
      ...(relationship === null ? {} : { data: sql`${things.data} || jsonb_build_object('relationship', ${relationship}::text)` }),
    })
    .where(eq(things.id, person.id));
}

/** What else you said of somebody: other names they go by, and whatever goes with the notes on their page. */
async function addMore(tx: DbOrTx, id: string, { also, more }: Told, mine: readonly KnownThing[]): Promise<void> {
  for (const name of also) {
    const [person] = await tx.select({ id: things.id, name: things.name, aliases: things.aliases }).from(things).where(eq(things.id, id));
    if (person) await addTo(tx, person, name, null, mine);
  }
  const notes = sql`coalesce(${things.data} ->> 'notes', '')`;
  if (more) await tx.update(things).set({ data: sql`${things.data} || jsonb_build_object('notes', ltrim(${notes} || E'\n' || ${more}::text, E'\n'))` }).where(and(eq(things.id, id), sql`position(${more}::text in ${notes}) = 0`));
}

/** Acts on what you say about a guess. What only the rest of the day says teaches nothing about anybody. */
export async function verify(tx: DbOrTx, ownerId: string, question: AskedRow, answer: string): Promise<{ made: Made; about?: AskedAbout }> {
  const { link, fresh, nearly, fromDay } = question.about;
  if (!link) return { made: [] };
  const mine = await knownThings(tx, ownerId);
  const people = mine.filter(({ kind }) => kind === "person");
  const guess = people.find(({ id }) => id === question.about.guess);
  const meant = meantBy(answer, question, link.name, people);
  const as = (thingId: string): Made => [{ role: link.role, thingId, detail: link.detail }];

  if (meant.is === "nobody") {
    if (guess) await inPlaceOf(tx, ownerId, question, guess, link.name, null);
    return { made: [] };
  }
  if (meant.is === "guess" && guess) {
    if (!fromDay) await addTo(tx, guess, nearly ? link.name : null, meant.relationship, mine);
    await addMore(tx, guess.id, meant, mine);
    return { made: as(guess.id) };
  }
  const relationship = meant.relationship;
  if (meant.is === "other") {
    const isOne = guess !== undefined && fresh === true && !fromDay;
    if (isOne) await mergePeople(tx, ownerId, guess.id, meant.person.id);
    else if (guess) await inPlaceOf(tx, ownerId, question, guess, link.name, { id: meant.person.id });
    else await changeEntry(tx, ownerId, question.entryId, (save) => put(save, { role: link.role, thingId: meant.person.id, detail: link.detail }));
    const others = isOne ? mine.filter(({ id }) => id !== guess.id) : mine;
    if (!fromDay) await addTo(tx, meant.person, link.name, meant.person.hint ? null : relationship, others);
    await addMore(tx, meant.person.id, meant, others);
    return { made: as(meant.person.id) };
  }
  const name = meant.is === "new" ? meant.name : link.name;
  if (guess && fresh) {
    // They were only a first name until now.
    await tx.update(things).set({ name }).where(eq(things.id, guess.id));
    await addTo(tx, { ...guess, name }, link.name, relationship, mine);
    await addMore(tx, guess.id, meant, mine);
    return { made: as(guess.id) };
  }
  const someone = freshThing(question.noteId, { kind: "person", name, data: { ...link.data, ...(relationship ? { relationship } : {}) }, placeId: null, sameNameOk: true });
  if (guess) await inPlaceOf(tx, ownerId, question, guess, link.name, { id: someone.id, fresh: someone });
  else
    await changeEntry(tx, ownerId, question.entryId, (save) => {
      save.newThings.push(someone);
      put(save, { role: link.role, thingId: someone.id, detail: link.detail });
    });
  await addTo(tx, { id: someone.id, name, aliases: [] }, link.name, null, mine);
  await addMore(tx, someone.id, meant, mine);
  return { made: as(someone.id) };
}

/** You say of two people in the log that they are one. Whatever is about the first is about the second from then on, who goes by both names. */
export async function areSame(tx: DbOrTx, ownerId: string, from: string, to: string): Promise<void> {
  const mine = await knownThings(tx, ownerId);
  const [gone, stays] = [from, to].map((id) => mine.find((thing) => thing.id === id));
  if (!gone || !stays) throw new SaveProblem(404, "Nothing here.");
  if (gone === stays || gone.kind !== "person" || stays.kind !== "person") throw new SaveProblem(400, "Pick somebody else.");
  // Who that is, is answered with this.
  await tx.update(asked).set({ state: "skipped" }).where(and(eq(asked.ownerId, ownerId), eq(asked.state, "open"), eq(asked.kind, "which"), sql`${asked.about} ->> 'guess' = ${from}`));
  await mergePeople(tx, ownerId, from, to);
  let known = stays;
  for (const name of [gone.name, ...gone.aliases]) {
    await addTo(tx, known, name, null, mine.filter(({ id }) => id !== from));
    known = { ...known, aliases: [...known.aliases, name] };
  }
}
