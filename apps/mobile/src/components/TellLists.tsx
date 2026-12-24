import type { DayDTO, DayNoteDTO } from "@clio/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Link, useIsFocused } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useLocalNotes } from "@/capture/hooks";
import { queue } from "@/capture/queue";
import type { LocalNote } from "@/capture/types";
import { BigButton } from "@/capture/ui";
import { api } from "@/lib/api";
import { keepWords, keptWords } from "@/lib/keep";
import { changesBy, taggedBy } from "@/lib/lists";
import { stillToCome, useHeldUp, useRefreshWhenRead } from "@/lib/reading";
import { refreshLog } from "@/lib/refresh";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Asked } from "./Asked";
import { OnList } from "./OnList";
import { Field, TextLink } from "./ui";

/** Clio reads what you say about a list in a second or two, and you are waiting for it. */
const LOOK_AGAIN_MS = 1500;

/**
 * Where you tell Clio what goes on a list, or to start a new one. It is a note
 * of today like any other, so the same can be said anywhere. Here you see what
 * came of it.
 */
export function TellLists({ userId }: { userId: string }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const place = `${userId} lists`;
  const [text, setText] = useState(() => keptWords(place));
  // The same one until it is known to be sent, so pressing the button again after a lost answer says nothing twice.
  const [id, setId] = useState(() => Crypto.randomUUID());
  const [said, setSaid] = useState<LocalNote | null>(null);

  function change(words: string) {
    setText(words);
    keepWords(place, words);
  }
  const tell = useMutation({
    mutationFn: (words: string) => queue.save({ id, text: words }),
    onSuccess: (note) => {
      setSaid(note);
      change("");
      setId(Crypto.randomUUID());
    },
  });

  return (
    <View style={styles.block}>
      <Field
        label="Put something on a list, or start a new one"
        grow
        minHeight={48}
        value={text}
        onChangeText={(words) => {
          if (tell.isError) tell.reset();
          change(words);
        }}
        editable={!tell.isPending}
        placeholder="Start a list of ramen places to try"
        maxLength={20_000}
      />
      {tell.error ? <Text style={styles.problem}>{tell.error.message}</Text> : null}
      <View style={styles.row}>
        <BigButton label="Tell Clio" onPress={() => tell.mutate(text)} disabled={text.trim() === ""} busy={tell.isPending} />
      </View>
      {said ? (
        <WhatCame
          key={said.clientId}
          said={said}
          onUndone={() => {
            // To say it another way. What is being written by now stays.
            if (text.trim() === "") change(said.text ?? "");
            setSaid(null);
          }}
        />
      ) : (
        <Text style={styles.small}>Like “add Dune to my watch list”, “start a packing list for Austin: passport, charger” or “make a list of all my gifts”. You can say it in any note, too.</Text>
      )}
    </View>
  );
}

/** What Clio made of it: what is on which list now, what it wants to know, or that it was about something else. */
function WhatCame({ said, onUndone }: { said: LocalNote; onUndone: () => void }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const showing = useIsFocused();
  const isUnsent = useLocalNotes().some((note) => note.clientId === said.clientId && !note.synced);
  const noteIn = (day: DayDTO | undefined) => day?.notes.find((note) => note.clientId === said.clientId);
  const day = useQuery({
    queryKey: ["day", said.day],
    queryFn: () => api.day(said.day),
    refetchInterval: (query) => {
      const its = noteIn(query.state.data);
      return showing && (!its || its.reading === "waiting") && LOOK_AGAIN_MS;
    },
  });
  const note = noteIn(day.data);
  const isWaiting = !note || note.reading === "waiting";
  useRefreshWhenRead(isWaiting);
  const held = useHeldUp(note !== undefined && isWaiting);
  const lists = useQuery({ queryKey: ["log", "lists"], queryFn: api.lists });

  const again = useMutation({ mutationFn: (its: DayNoteDTO) => api.readNoteAgain(its.id), onSuccess: () => refreshLog(client) });
  const undo = useMutation({
    mutationFn: async (its: DayNoteDTO) => {
      await api.justMyWords(its.id);
      await api.changeNote(its.id, { status: "dismissed" });
    },
    onSuccess: onUndone,
    onSettled: () => refreshLog(client),
  });
  const busy = again.isPending || undo.isPending;

  if (isWaiting) {
    const isHeldUp = held !== null || (note !== undefined && stillToCome([note], true) === "later");
    return (
      <View style={styles.state} accessibilityLiveRegion="polite">
        {isUnsent || isHeldUp || day.error ? null : <ActivityIndicator size="small" color={theme.muted} />}
        <Text style={styles.small}>
          {isUnsent
            ? "Saved on this phone. Clio reads it as soon as it is sent."
            : isHeldUp
              ? `${held ? `Clio cannot read it just now. ${held.problem}` : "Clio reads it as soon as it can."} Until then it is in your log for today.`
              : (day.error?.message ?? "Clio is reading it…")}
        </Text>
      </View>
    );
  }

  const changes = changesBy(note);
  // "Add a blanket for Mom to my gifts list" is a gift of today, and on that list because of its tag.
  const tagged = taggedBy(note, day.data?.entries ?? [], lists.data ?? []);
  const asked = (day.data?.asked ?? []).filter(({ noteId }) => noteId === note.id);
  // Which list it goes on is still open, so there is nothing to say about that yet.
  const isOpen = asked.some(({ kind }) => kind === "list");
  const isEntry = note.usedIn.some((use) => !use.list);
  const inLog = (
    <Link href={{ pathname: "/day/[date]", params: { date: said.day } }} style={styles.link}>
      in your log for today
    </Link>
  );
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      {[...changes, ...tagged].map((change) => (
        <OnList key={`${change.list.id} ${change.made}`} change={change} />
      ))}
      {isOpen ? null : tagged.length > 0 ? (
        <Text style={styles.body}>What you wrote is {inLog}, too.</Text>
      ) : changes.length === 0 ? (
        <Text style={styles.body}>
          {note.reading === "failed" ? "Clio could not read this. It is" : "Nothing new went on a list. What you wrote is"} {inLog}.
        </Text>
      ) : isEntry ? (
        <Text style={styles.body}>What else you wrote is {inLog}.</Text>
      ) : null}
      {asked.length > 0 ? <Asked questions={asked} /> : null}
      {(again.error ?? undo.error) ? <Text style={styles.problem}>{(again.error ?? undo.error)?.message}</Text> : null}
      <View style={styles.row}>
        {note.reading === "failed" ? <TextLink label="Try again" onPress={() => again.mutate(note)} disabled={busy} /> : null}
        <TextLink label="Undo" onPress={() => undo.mutate(note)} disabled={busy} accessibilityLabel="Undo what Clio made of this, and change what I said" />
      </View>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    block: { padding: space.lg, gap: space.md, borderRadius: 14, borderColor: theme.border, borderWidth: 1, backgroundColor: theme.surface },
    row: { flexDirection: "row", alignItems: "center", gap: space.xl, flexWrap: "wrap" },
    state: { flexDirection: "row", alignItems: "center", gap: space.md },
    small: { color: theme.muted, fontSize: 13, lineHeight: 18, flexShrink: 1 },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.sm },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    link: { color: theme.accent, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
