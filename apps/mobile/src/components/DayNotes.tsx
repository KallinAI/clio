import type { AskedDTO, DayNoteDTO } from "@clio/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { plural } from "@/lib/format";
import { refreshLog } from "@/lib/refresh";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Asked } from "./Asked";
import { TextLink } from "./ui";

/** What the notes of a day are, apart from entries: something put on a list, or deleted. */

/** What went on a list because a note asked for it, with the way back, and what is still open about that. */
export function PutOnLists({ notes, asked }: { notes: DayNoteDTO[]; asked: AskedDTO[] }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const act = useMutation({ mutationFn: (what: () => Promise<unknown>) => what(), onSuccess: () => refreshLog(client) });
  const put = notes.flatMap((note) =>
    note.usedIn.flatMap(({ id, title, thing, item }) => (thing && item ? [{ list: { id, name: title ?? "a list" }, thing, item, note, alone: note.usedIn.every((use) => use.list) }] : [])),
  );
  if (put.length === 0 && asked.length === 0) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.heading}>Put on your lists</Text>
      {put.map(({ list, thing, item, note, alone }) => (
        <View key={item} style={styles.row}>
          <Text style={styles.text}>
            “{thing.name}” is on{" "}
            <Link href={{ pathname: "/list/[id]", params: { id: list.id } }} style={styles.link}>
              {list.name}
            </Link>
            .
          </Text>
          {/* A note that was only about the list becomes an entry again. One that says more keeps its entry. */}
          <TextLink
            label={alone ? "Just my words" : "Take it off"}
            onPress={() => act.mutate(() => (alone ? api.justMyWords(note.id) : api.takeOffList(list.id, item)))}
            disabled={act.isPending}
            accessibilityLabel={alone ? `Take “${thing.name}” off ${list.name} and keep just my words` : `Take “${thing.name}” off ${list.name}`}
          />
        </View>
      ))}
      {act.error ? <Text style={styles.problem}>{act.error.message}</Text> : null}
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
    text: { color: theme.text, fontSize: 15, lineHeight: 22, flexShrink: 1 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21, flexShrink: 1 },
    link: { color: theme.accent, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
