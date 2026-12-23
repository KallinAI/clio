import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useLocalNotes } from "@/capture/hooks";
import { queue } from "@/capture/queue";
import type { LocalNote } from "@/capture/types";
import { UNREACHABLE } from "@/lib/api";
import { formatDay, formatTime, plural, today, writtenOn } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { type NoteFile, NoteFiles } from "./NoteFiles";
import { TextLink } from "./ui";

/**
 * Notes that are safe on this phone and still have to reach the server, of all
 * days or of one. Always empty in a browser, which keeps nothing of its own.
 */
export function Unsent({ day }: { day?: string }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [sending, setSending] = useState(false);
  const [stopped, setStopped] = useState<string | null>(null);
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
        <View key={note.clientId} style={styles.card}>
          <Text style={styles.time}>{when(note)}</Text>
          {note.text ? <Text style={styles.text}>{note.text}</Text> : null}
          {note.photos ? <Text style={styles.time}>About photos in Immich</Text> : null}
          <NoteFiles files={filesOf(note)} />
          {/* Being offline is said once, above, not on every note. */}
          {note.problem && note.problem !== UNREACHABLE ? <Text style={styles.time}>{note.problem}</Text> : null}
        </View>
      ))}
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
    time: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    text: { color: theme.text, fontSize: 16, lineHeight: 23 },
  });
}
