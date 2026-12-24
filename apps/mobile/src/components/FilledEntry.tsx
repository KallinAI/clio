import type { AskedDTO, EntryDTO, NoteDTO } from "@forget-me-not/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { formatTime, writtenOn } from "@/lib/format";
import { stillToCome, useHeldUp } from "@/lib/reading";
import { refreshLog } from "@/lib/refresh";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Asked } from "./Asked";
import { EntryCard } from "./EntryCard";
import { TextLink } from "./ui";

/**
 * An entry together with what the assistant does for it: whether it is still
 * being filled in, what was filled in and how to undo that, and what the
 * assistant wants to know.
 */
export function FilledEntry(props: {
  entry: EntryDTO;
  asked: AskedDTO[];
  /** Whether this server has a model to fill entries in. */
  assistant: boolean;
  /** Shown on its own day. */
  onDay?: boolean;
  onEdit?: () => void;
  /** Another entry is being written, and this one can become part of it. */
  onJoin?: () => void;
}) {
  const { entry, asked, assistant, onDay = false, onJoin } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const { notes } = entry.sources;
  const [first] = notes;
  // A note about last Tuesday that was written today has no time on that day.
  const time = first && writtenOn(first) === entry.date ? formatTime(first.capturedAt, first.timezone) : null;

  const act = useMutation({ mutationFn: (what: () => Promise<unknown>) => what(), onSuccess: () => refreshLog(client) });
  const right = () => act.mutate(() => api.entryIsRight(entry.id));
  const myWords = (note: NoteDTO) => act.mutate(() => api.justMyWords(note.id));
  const apart = () => act.mutate(() => api.takeApart(entry.id));
  const tagOff = (tag: string) => act.mutate(() => api.tagOff(entry.id, tag));
  const readAgain = (note: NoteDTO) => act.mutate(() => api.readNoteAgain(note.id));
  const hearAgain = (ids: string[]) => act.mutate(() => Promise.all(ids.map((id) => api.retryTranscript(id))));

  const files = notes.flatMap((note) => note.media);
  const unheard = files.filter((file) => file.transcriptState === "failed").map(({ id }) => id);
  const unread = assistant ? notes.find((note) => note.reading === "failed") : undefined;
  // "Just my words" can be taken back, for as long as it is still nothing but those.
  // An entry about old photos has who and where from those.
  const nothingMore = entry.links.length === 0 || entry.sources.photos.length > 0;
  const plain = assistant && first?.reading === "off" && notes.length === 1 && !entry.filledIn && nothingMore ? first : undefined;
  const coming = stillToCome(notes, assistant);
  const isHeldUp = useHeldUp(coming !== null) !== null;
  const state = files.some((file) => !file.stored)
    ? "Its files are still on their way."
    : files.some((file) => file.transcriptState === "waiting")
      ? "The words of the recording are not ready yet."
      : coming === null
        ? null
        : isHeldUp
          ? "This cannot be filled in just now."
          : coming === "soon"
            ? "Filling this in…"
            : "This is filled in as soon as possible.";
  const named = entry.title ?? "this entry";

  return (
    <EntryCard entry={entry} onDay={onDay} time={time} onEdit={props.onEdit} onTagOff={entry.filledIn && !onJoin && !act.isPending ? tagOff : undefined}>
      {state ? (
        <View style={styles.state} accessibilityLiveRegion="polite">
          {coming === "soon" && !isHeldUp ? <ActivityIndicator size="small" color={theme.muted} /> : null}
          <Text style={styles.small}>{state}</Text>
        </View>
      ) : null}
      {unheard.length > 0 ? (
        <Again label="Could not work out the words of the recording." onPress={() => hearAgain(unheard)} busy={act.isPending} styles={styles} />
      ) : null}
      {unread && !state ? <Again label="This could not be filled in." onPress={() => readAgain(unread)} busy={act.isPending} styles={styles} /> : null}
      {act.error ? <Text style={styles.problem}>{act.error.message}</Text> : null}
      {onJoin ? (
        <View style={styles.actions}>
          <TextLink label="Make it part of the one you are writing" onPress={onJoin} accessibilityLabel={`Make ${named} part of the entry you are writing`} />
        </View>
      ) : entry.filledIn ? (
        <View style={styles.actions}>
          <TextLink label="That's right" onPress={right} disabled={act.isPending} accessibilityLabel={`${named} is right`} />
          {first ? <TextLink label="Just my words" onPress={() => myWords(first)} disabled={act.isPending} accessibilityLabel={`Just my words for ${named}`} /> : null}
          {notes.length > 1 ? <TextLink label="Take apart" onPress={apart} disabled={act.isPending} accessibilityLabel={`Take ${named} apart`} /> : null}
        </View>
      ) : plain && !state ? (
        <View style={styles.actions}>
          <TextLink label="Fill it in for me" onPress={() => readAgain(plain)} disabled={act.isPending} accessibilityLabel={`Fill in ${named} for me`} />
        </View>
      ) : null}
      {onJoin ? null : <Asked questions={asked} />}
    </EntryCard>
  );
}

function Again(props: { label: string; onPress: () => void; busy: boolean; styles: ReturnType<typeof makeStyles> }) {
  return (
    <View style={props.styles.state}>
      <Text style={props.styles.small}>{props.label}</Text>
      <TextLink label="Try again" onPress={props.onPress} disabled={props.busy} accessibilityLabel={`${props.label} Try again`} />
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    state: { flexDirection: "row", alignItems: "center", gap: space.md, marginTop: space.xs },
    small: { color: theme.muted, fontSize: 13, lineHeight: 18, flexShrink: 1 },
    actions: { flexDirection: "row", gap: space.xl, flexWrap: "wrap", marginTop: space.xs },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
