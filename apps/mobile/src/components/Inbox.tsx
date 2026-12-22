import type { NoteDTO } from "@clio/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalNotes } from "@/capture/hooks";
import { queue } from "@/capture/queue";
import type { LocalNote } from "@/capture/types";
import { api, UNREACHABLE } from "@/lib/api";
import { serverFiles } from "@/lib/noteFiles";
import { space, type Theme, useTheme } from "@/lib/theme";
import { useSessionHeaders } from "@/lib/useSessionHeaders";
import { type NoteFile, NoteFiles } from "./NoteFiles";

/** One row in the inbox, whether it is still on the phone or already on the server. */
interface InboxItem {
  key: string;
  serverId: string | null;
  /** The day it belongs to, once the server has it. */
  day: string | null;
  capturedAt: string;
  text: string | null;
  transcript: string | null;
  files: NoteFile[];
  /** Plain words about where it stands when it is not on the server yet. */
  waiting: string | null;
  /** Recordings the server could not turn into words. */
  failedTranscripts: string[];
}

function fromServer(note: NoteDTO, headers: Record<string, string> | null): InboxItem {
  const wordsPending = note.media.some((file) => file.stored && file.transcriptState === "waiting");
  return {
    key: note.clientId,
    serverId: note.id,
    day: note.day,
    capturedAt: note.capturedAt,
    text: note.text,
    transcript: note.transcript,
    files: serverFiles(note.media, headers),
    waiting: note.media.some((file) => !file.stored)
      ? "Files still arriving"
      : wordsPending
        ? "Words not ready yet"
        : null,
    failedTranscripts: note.media.filter((file) => file.transcriptState === "failed").map((file) => file.id),
  };
}

function fromPhone(note: LocalNote): InboxItem {
  return {
    key: note.clientId,
    serverId: null,
    day: null,
    capturedAt: note.capturedAt,
    text: note.text,
    transcript: null,
    files: note.attachments
      .filter((file) => file.state !== "lost")
      .map((file) => ({
        key: file.clientId,
        kind: file.kind,
        durationMs: file.durationMs,
        source: file.uri ? { uri: file.uri } : null,
      })),
    // Being offline is said once, above the list, not on every note.
    waiting: note.problem && note.problem !== UNREACHABLE ? note.problem : "Waiting to send",
    failedTranscripts: [],
  };
}

/** True while a recent recording is still being turned into words, so the list is worth checking again soon. */
function wordsOnTheWay(notes: NoteDTO[] | undefined): boolean {
  const recent = Date.now() - 30 * 60_000;
  return (notes ?? []).some(
    (note) =>
      new Date(note.capturedAt).getTime() > recent &&
      note.media.some((file) => !file.stored || file.transcriptState === "waiting"),
  );
}

function when(iso: string): string {
  const date = new Date(iso);
  const today = new Date();
  const time = date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (date.toDateString() === today.toDateString()) return time;
  return `${date.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

/** Quick notes that have not been turned into entries yet. */
export function Inbox() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const local = useLocalNotes();
  const server = useQuery({
    queryKey: ["inbox"],
    queryFn: api.inbox,
    refetchInterval: (query) => (wordsOnTheWay(query.state.data) ? 6000 : false),
  });
  const [sending, setSending] = useState(false);
  const [stopped, setStopped] = useState<string | null>(null);
  const headers = useSessionHeaders();

  // When the phone finishes sending something, the server's list has changed.
  useEffect(() => queue.subscribe(() => void client.invalidateQueries({ queryKey: ["inbox"] })), [client]);

  const dismiss = useMutation({
    mutationFn: (id: string) => api.changeNote(id, { status: "dismissed" }),
    onSettled: () => client.invalidateQueries({ queryKey: ["inbox"] }),
  });

  const retryWords = useMutation({
    mutationFn: (mediaIds: string[]) => Promise.all(mediaIds.map((id) => api.retryTranscript(id))),
    onSettled: () => client.invalidateQueries({ queryKey: ["inbox"] }),
  });

  const onServer = new Set((server.data ?? []).map((note) => note.clientId));
  const unsent = local.filter((note) => !note.synced && !onServer.has(note.clientId));
  const items = [...unsent.map(fromPhone), ...(server.data ?? []).map((note) => fromServer(note, headers))].sort((a, b) =>
    b.capturedAt.localeCompare(a.capturedAt),
  );

  async function sendNow() {
    setSending(true);
    const outcome = await queue.sync().catch(() => null);
    setStopped(outcome?.stoppedBecause ?? null);
    setSending(false);
  }

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Inbox</Text>

      {unsent.length > 0 ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>
            {unsent.length === 1 ? "1 note is" : `${unsent.length} notes are`} saved on this phone and waiting to send.
            {stopped ? ` ${stopped}` : ""}
          </Text>
          <Pressable onPress={sendNow} disabled={sending} hitSlop={8} accessibilityRole="button">
            <Text style={[styles.link, sending && styles.dim]}>{sending ? "Sending" : "Send now"}</Text>
          </Pressable>
        </View>
      ) : null}

      {server.error && unsent.length === 0 ? <Text style={styles.muted}>{server.error.message}</Text> : null}
      {items.length === 0 && !server.isPending && !server.error ? (
        <Text style={styles.muted}>Nothing waiting. Notes you jot down land here.</Text>
      ) : null}

      {items.map((item) => (
        <View key={item.key} style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.time}>{when(item.capturedAt)}</Text>
            {item.serverId ? (
              <View style={styles.actions}>
                {item.day ? (
                  <Link href={{ pathname: "/day/[date]", params: { date: item.day } }} asChild>
                    <Pressable hitSlop={8} accessibilityRole="link" accessibilityLabel="Review the day this note is from">
                      <Text style={styles.link}>Review</Text>
                    </Pressable>
                  </Link>
                ) : null}
                <Pressable
                  onPress={() => item.serverId && dismiss.mutate(item.serverId)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss note"
                >
                  <Text style={styles.link}>Dismiss</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
          {item.text ? <Text style={styles.text}>{item.text}</Text> : null}
          {item.transcript ? <Text style={styles.transcript}>{item.transcript}</Text> : null}
          <NoteFiles files={item.files} />
          {item.waiting ? (
            <View style={styles.chips}>
              <Text style={[styles.chip, styles.waiting]}>{item.waiting}</Text>
            </View>
          ) : null}
          {item.failedTranscripts.length > 0 ? (
            <View style={styles.row}>
              <Text style={styles.muted}>Could not work out the words.</Text>
              <Pressable
                onPress={() => retryWords.mutate(item.failedTranscripts)}
                disabled={retryWords.isPending}
                hitSlop={8}
                accessibilityRole="button"
              >
                <Text style={[styles.link, retryWords.isPending && styles.dim]}>Try again</Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700", marginTop: space.sm },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    banner: {
      flexDirection: "row",
      alignItems: "center",
      gap: space.md,
      backgroundColor: theme.chip,
      borderRadius: 14,
      padding: space.md,
    },
    bannerText: { flex: 1, color: theme.text, fontSize: 14, lineHeight: 20 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    dim: { opacity: 0.5 },
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: space.lg,
      gap: space.xs,
    },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    actions: { flexDirection: "row", alignItems: "center", gap: space.xl },
    time: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    text: { color: theme.text, fontSize: 16, lineHeight: 23 },
    transcript: { color: theme.muted, fontSize: 15, lineHeight: 22, fontStyle: "italic" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.xs },
    chip: {
      backgroundColor: theme.chip,
      color: theme.text,
      fontSize: 13,
      paddingHorizontal: space.md,
      paddingVertical: space.xs,
      borderRadius: 999,
      overflow: "hidden",
    },
    waiting: { color: theme.muted },
  });
}
