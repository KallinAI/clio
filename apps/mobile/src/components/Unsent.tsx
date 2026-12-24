import { type ReactNode, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalNotes, useUnclaimedNotes } from "@/capture/hooks";
import { queue } from "@/capture/queue";
import type { LocalNote } from "@/capture/types";
import { errorMessage } from "@/capture/ui";
import { UNREACHABLE } from "@/lib/api";
import { formatDay, formatTime, plural, today, writtenOn } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { type NoteFile, NoteFiles } from "./NoteFiles";
import { TextLink } from "./ui";

/**
 * Your notes that are safe on this phone and still have to reach the server, of
 * all days or of one. Always empty in a browser, which keeps nothing of its own.
 */
export function Unsent({ day }: { day?: string }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [sending, setSending] = useState(false);
  const [stopped, setStopped] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const notes = useLocalNotes().filter((note) => !note.synced && (day === undefined || note.day === day));
  if (notes.length === 0) return null;

  async function sendNow() {
    setSending(true);
    const outcome = await queue.sync().catch(() => null);
    setStopped(outcome?.stoppedBecause ?? null);
    setSending(false);
  }

  return (
    <View style={styles.block}>
      <View style={styles.banner}>
        <Text style={styles.bannerText}>
          {plural(notes.length, "note is", "notes are")} saved on this phone and waiting to send.
          {stopped ? ` ${stopped}` : ""}
        </Text>
        <TextLink label={sending ? "Sending" : "Send now"} onPress={() => void sendNow()} disabled={sending} />
      </View>
      {notes.map((note) => (
        <OnPhone key={note.clientId} note={note}>
          {/* Being offline is said once, above, not on every note. */}
          {note.problem && note.problem !== UNREACHABLE ? <Text style={styles.time}>{note.problem}</Text> : null}
          {removing === note.clientId ? (
            <>
              <Text style={styles.text}>Delete it from this phone? What is not sent yet is gone then.</Text>
              <View style={styles.row}>
                <TextLink label="Delete" danger onPress={() => void queue.remove(note.clientId)} accessibilityLabel="Yes, delete this note" />
                <TextLink label="Keep it" onPress={() => setRemoving(null)} />
              </View>
            </>
          ) : (
            <View style={styles.row}>
              <TextLink label="Delete" onPress={() => setRemoving(note.clientId)} disabled={sending} accessibilityLabel="Delete this note" />
            </View>
          )}
        </OnPhone>
      ))}
    </View>
  );
}

/**
 * Notes on this phone that nobody can say the owner of. They were saved while
 * nobody was logged in, or by an app from before that was kept. To put them in
 * the log of whoever comes along would be wrong, so the app asks.
 */
export function Unclaimed() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const notes = useUnclaimedNotes();
  if (notes.length === 0) return null;
  const isOne = notes.length === 1;

  async function say(which: readonly LocalNote[], isMine: boolean) {
    setBusy(true);
    setProblem(null);
    await queue.claim(which.map(({ clientId }) => clientId), isMine).catch((error: unknown) => setProblem(errorMessage(error)));
    setBusy(false);
  }

  return (
    <View style={styles.block}>
      <View style={styles.banner}>
        <Text style={styles.bannerText}>
          {isOne ? "Is this note yours? It was" : `Are these ${notes.length} notes yours? They were`} saved on this phone while nobody was logged in, or before the app kept whose a note is.
        </Text>
        {isOne ? null : <TextLink label="All are mine" onPress={() => void say(notes, true)} disabled={busy} />}
      </View>
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      {notes.map((note) => (
        <OnPhone key={note.clientId} note={note}>
          <View style={styles.row}>
            <TextLink label="Add to my log" onPress={() => void say([note], true)} disabled={busy} />
            <TextLink label="Not mine" onPress={() => void say([note], false)} disabled={busy} />
          </View>
        </OnPhone>
      ))}
    </View>
  );
}

/** One note as the phone has it, with what can be done about it. */
function OnPhone({ note, children }: { note: LocalNote; children: ReactNode }) {
  const styles = makeStyles(useTheme());
  return (
    <View style={styles.card}>
      <Text style={styles.time}>{when(note)}</Text>
      {note.text ? <Text style={styles.text}>{note.text}</Text> : null}
      {note.photos ? <Text style={styles.time}>About photos in Immich</Text> : null}
      <NoteFiles files={filesOf(note)} />
      {children}
    </View>
  );
}

function when(note: LocalNote): string {
  const time = formatTime(note.capturedAt);
  if (note.day !== writtenOn(note)) return `For ${formatDay(note.day, "short")}`;
  return note.day === today() ? time : `${formatDay(note.day, "short")}, ${time}`;
}

const filesOf = (note: LocalNote): NoteFile[] =>
  note.attachments
    .filter((file) => file.state !== "lost")
    .map((file) => ({ key: file.clientId, kind: file.kind, durationMs: file.durationMs, source: file.uri ? { uri: file.uri } : null }));

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    block: { gap: space.sm },
    banner: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: theme.chip, borderRadius: 14, padding: space.md },
    bannerText: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 20 },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.xs },
    row: { flexDirection: "row", flexWrap: "wrap", gap: space.xl, paddingTop: space.xs },
    time: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    text: { color: theme.text, fontSize: 16, lineHeight: 23 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
