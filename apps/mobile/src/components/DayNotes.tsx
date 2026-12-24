import { type AskedDTO, birthdayInWords, type DayNoteDTO } from "@clio/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { listed, plural } from "@/lib/format";
import { changesBy, type ListChange, namesOf } from "@/lib/lists";
import { refreshLog } from "@/lib/refresh";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Asked } from "./Asked";
import { OnList } from "./OnList";
import { TextLink } from "./ui";

/** What the notes of a day are, apart from entries: something put on a list, a new list, a birthday, or deleted. */

const takeOff = async ({ list, items }: ListChange) => {
  for (const item of items) await api.takeOffList(list.id, item.id);
};

/** What went on your lists because a note asked for it, with the way back, and what is still open about that. */
export function PutOnLists({ notes, asked }: { notes: DayNoteDTO[]; asked: AskedDTO[] }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  // When only some of it worked, what is left is what should be on the page.
  const act = useMutation({ mutationFn: (what: () => Promise<unknown>) => what(), onSettled: () => refreshLog(client) });
  const did = notes.map((note) => ({ note, changes: changesBy(note), alone: note.usedIn.every((use) => use.list) })).filter(({ changes }) => changes.length > 0);
  if (did.length === 0 && asked.length === 0) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.heading}>Put on your lists</Text>
      {/* A note that was only about lists becomes an entry again. One that says more keeps its entry, and a list you do not want is deleted on its own page. */}
      {did.flatMap(({ note, changes, alone }) =>
        alone
          ? [
              <View key={note.id} style={styles.row}>
                <View style={styles.lines}>
                  {changes.map((change) => (
                    <OnList key={change.list.id} change={change} />
                  ))}
                </View>
                <TextLink label="Just my words" onPress={() => act.mutate(() => api.justMyWords(note.id))} disabled={act.isPending} accessibilityLabel={`${undoing(changes)} and keep just my words`} />
              </View>,
            ]
          : changes.map((change) => (
              <View key={`${note.id} ${change.list.id}`} style={styles.row}>
                <OnList change={change} />
                {change.made ? null : <TextLink label={change.items.length > 1 ? "Take them off" : "Take it off"} onPress={() => act.mutate(() => takeOff(change))} disabled={act.isPending} accessibilityLabel={undoing([change])} />}
              </View>
            )),
      )}
      {act.error ? <Text style={styles.problem}>{act.error.message}</Text> : null}
      {asked.map((question) => (
        <Asked key={question.id} questions={[question]} />
      ))}
    </View>
  );
}

const undoing = (changes: ListChange[]): string =>
  `Take ${listed(changes.map(({ list, made, items }) => (made ? `the new list ${list.name} back` : `${namesOf(items)} off ${list.name}`)))}`;

/** Birthdays that went on somebody's page because a note said when they are, with the way back, and what is still open about them. */
export function BirthdaysDown({ notes, asked }: { notes: DayNoteDTO[]; asked: AskedDTO[] }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const takeOff = useMutation({ mutationFn: api.takeOffBirthday, onSettled: () => refreshLog(client) });
  const down = notes.flatMap(({ birthdays }) => birthdays);
  if (down.length === 0 && asked.length === 0) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.heading}>{down.length > 0 ? "Birthdays Clio wrote down" : "Birthdays"}</Text>
      {down.map(({ id, person, birthday }) => (
        <View key={id} style={styles.row}>
          <Text style={styles.text}>
            <Link href={{ pathname: "/thing/[id]", params: { id: person.id } }} style={styles.link}>
              {person.name}
            </Link>
            {`: ${birthdayInWords(birthday)}`}
          </Text>
          <TextLink label="Take it off" onPress={() => takeOff.mutate(id)} disabled={takeOff.isPending} accessibilityLabel={`Take the birthday off ${person.name}'s page`} />
        </View>
      ))}
      {takeOff.error ? <Text style={styles.problem}>{takeOff.error.message}</Text> : null}
      {asked.map((question) => (
        <Asked key={question.id} questions={[question]} />
      ))}
    </View>
  );
}

/** Notes you deleted, to put back. Nothing you jotted down is ever really gone. */
export function DeletedNotes(props: { notes: DayNoteDTO[]; onPutBack: (id: string) => void; busy: boolean; problem: string | null }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [open, setOpen] = useState(false);
  const deleted = props.notes.filter((note) => note.status === "dismissed");
  if (deleted.length === 0) return null;
  const count = plural(deleted.length, "deleted note", "deleted notes");
  return (
    <View style={styles.block}>
      <View style={styles.start}>
        <TextLink label={open ? `Hide ${count}` : `Show ${count}`} onPress={() => setOpen(!open)} />
      </View>
      {open
        ? deleted.map((note) => (
            <View key={note.id} style={styles.row}>
              <Text style={styles.muted} numberOfLines={3}>
                {[note.text, note.transcript].filter(Boolean).join(" ") || "A note with no words"}
              </Text>
              <TextLink label="Put it back" onPress={() => props.onPutBack(note.id)} disabled={props.busy} accessibilityLabel={`Put back: ${note.text ?? note.transcript ?? "a note with no words"}`} />
            </View>
          ))
        : null}
      {props.problem ? <Text style={styles.problem}>{props.problem}</Text> : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    block: { gap: space.sm },
    start: { alignItems: "flex-start" },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
    lines: { flexShrink: 1, gap: space.xs },
    text: { color: theme.text, fontSize: 15, lineHeight: 22, flexShrink: 1 },
    link: { color: theme.accent, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21, flexShrink: 1 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
