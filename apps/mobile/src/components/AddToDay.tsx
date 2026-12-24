import { useMutation } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import { queue } from "@/capture/queue";
import { BigButton, SeveralNotes } from "@/capture/ui";
import type { CaptureKind } from "@/lib/capture";
import { today } from "@/lib/format";
import { keepWords, keptWords } from "@/lib/keep";
import { prose, space, type Theme, useTheme } from "@/lib/theme";
import { Field, TextLink } from "./ui";

/**
 * Where you add to a day, today or any other: a few words, or all of it in one
 * go. It is a note like one from the phone, and in the log as soon as it is sent.
 */
export function AddToDay({ date, userId, hint }: { date: string; userId: string; hint: string | null }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const place = `${userId} ${date}`;
  const [text, setText] = useState(() => keptWords(place));
  // The same one until it is known to be sent, so pressing Add again after a lost answer adds nothing twice.
  const [id, setId] = useState(() => Crypto.randomUUID());
  const isToday = date === today();
  const about = isToday ? {} : { day: date };

  function change(words: string) {
    setText(words);
    keepWords(place, words);
  }
  const add = useMutation({
    mutationFn: (words: string) => queue.save({ id, text: words, ...about, mayBecomeSeveral: true }),
    onSuccess: () => {
      change("");
      setId(Crypto.randomUUID());
    },
  });
  const capture = (kind: CaptureKind) => router.push({ pathname: "/capture", params: { kind, ...about } });

  return (
    <View style={styles.block}>
      <Field
        label={isToday ? "What happened?" : "What happened that day?"}
        grow
        minHeight={132}
        style={styles.writing}
        value={text}
        onChangeText={(words) => {
          if (add.isError) add.reset();
          change(words);
        }}
        editable={!add.isPending}
        placeholder="Lunch with Sam at the noodle place"
      />
      <SeveralNotes text={text} />
      {add.error ? <Text style={styles.problem}>{add.error.message}</Text> : null}
      <View style={styles.row}>
        <BigButton label="Add" onPress={() => add.mutate(text)} disabled={text.trim() === ""} busy={add.isPending} accessibilityLabel="Add to this day" />
        {/* A browser has no way to record or take a photo here yet. */}
        {Platform.OS !== "web" ? (
          <>
            <TextLink label="Voice note" onPress={() => capture("voice")} accessibilityLabel="Record a voice note for this day" />
            <TextLink label="Photo" onPress={() => capture("photo")} accessibilityLabel="Add a photo to this day" />
          </>
        ) : null}
      </View>
      {hint ? <Text style={styles.small}>{hint}</Text> : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    block: { gap: space.sm },
    writing: { fontFamily: prose, fontSize: 18, lineHeight: 28, padding: space.lg },
    row: { flexDirection: "row", alignItems: "center", gap: space.xl, flexWrap: "wrap" },
    small: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
