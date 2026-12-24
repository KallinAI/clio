import type { AskedDTO, AskedKind } from "@forget-me-not/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { api } from "@/lib/api";
import { plural } from "@/lib/format";
import { refreshLog } from "@/lib/refresh";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Photos } from "./Photos";
import { Chip, TextLink } from "./ui";

const EXAMPLES: Partial<Record<AskedKind, string>> = {
  who: "Names, like Dana and Sam",
  which: "Their whole name, or who they are",
  where: "The name of the place",
  birthday: "Like March 14, or March 14, 1990",
};

/**
 * What the assistant wants to know about an entry, one question after the
 * other. The entry is in the log already, so all of them can wait, or be
 * skipped for good.
 */
export function Asked({ questions }: { questions: AskedDTO[] }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [question, ...after] = questions;
  if (!question) return null;
  return (
    <View style={styles.block}>
      <Question key={question.id} question={question} theme={theme} />
      {after.length > 0 ? <Text style={styles.small}>{plural(after.length, "more question", "more questions")} after this one.</Text> : null}
    </View>
  );
}

function Question({ question, theme }: { question: AskedDTO; theme: Theme }) {
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const reply = useMutation({
    mutationFn: (answer: string | null) => api.answerQuestion(question.id, answer === null ? { skip: true } : { answer }),
    // Not done before the page has what became of it, so an answered question does not stand there for a moment.
    onSuccess: () => refreshLog(client),
    onError: () => setPicked(null),
  });
  const busy = reply.isPending;

  function answer(value: string) {
    if (busy) return;
    setPicked(value);
    reply.mutate(value);
  }

  return (
    <>
      <Text style={styles.question}>{question.text}</Text>
      {question.photos ? <Photos photos={question.photos} atFirst={4} /> : null}
      {question.choices.length > 0 ? (
        <View style={styles.chips}>
          {question.choices.map(({ value, label }) => (
            <Chip key={value} label={label} selected={picked === value} onPress={() => answer(value)} accessibilityLabel={`${question.text} ${label}`} />
          ))}
        </View>
      ) : null}
      {question.typed ? (
        <TextInput
          style={styles.input}
          value={typed}
          onChangeText={setTyped}
          onSubmitEditing={() => (typed.trim() ? answer(typed.trim()) : undefined)}
          returnKeyType="done"
          editable={!busy}
          maxLength={500}
          placeholder={EXAMPLES[question.kind] ?? "Your answer"}
          placeholderTextColor={theme.muted}
          accessibilityLabel={question.text}
        />
      ) : null}
      {reply.error ? <Text style={styles.problem}>{reply.error.message}</Text> : null}
      <View style={styles.actions}>
        {question.typed ? <TextLink label="Answer" onPress={() => answer(typed.trim())} disabled={busy || typed.trim() === ""} accessibilityLabel={`Answer: ${question.text}`} /> : null}
        <TextLink label="Skip" onPress={() => reply.mutate(null)} disabled={busy} accessibilityLabel={`Skip: ${question.text}`} />
      </View>
    </>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    block: { backgroundColor: theme.background, borderRadius: 12, padding: space.md, gap: space.sm, marginTop: space.sm },
    question: { color: theme.text, fontSize: 16, fontWeight: "600", lineHeight: 22 },
    small: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      color: theme.text,
      borderRadius: 12,
      paddingHorizontal: space.md,
      paddingVertical: space.sm + 2,
      fontSize: 16,
    },
    actions: { flexDirection: "row", gap: space.xl },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
