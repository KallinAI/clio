import type { AnswerDTO } from "@clio/schema";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { EntryCard } from "@/components/EntryCard";
import { ThingRows } from "@/components/ThingRow";
import { TextLink } from "@/components/ui";
import { headline, lookedFor } from "@/lib/answerText";
import { api } from "@/lib/api";
import { today } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";

const FIRST_THINGS = 8;
const FIRST_ENTRIES = 5;
/** An answer stays good until the log changes, and that asks again by itself. */
const KEEP_MS = 5 * 60_000;

/** What the log says to a question: the answer in a few words, how the question was understood, and what the answer rests on. */
export function Answer({ question }: { question: string }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const day = today();
  const answer = useQuery({
    queryKey: ["log", "ask", question, day],
    queryFn: () => api.ask({ question, today: day }),
    staleTime: KEEP_MS,
    retry: false,
  });

  if (answer.isPending) {
    return (
      <View style={styles.waiting}>
        <ActivityIndicator color={theme.muted} />
        <Text style={styles.muted}>Looking through your log…</Text>
      </View>
    );
  }
  if (answer.error) {
    return (
      <View style={styles.card}>
        <Text style={styles.problem}>{answer.error.message}</Text>
        <TextLink label="Try again" onPress={() => void answer.refetch()} />
      </View>
    );
  }
  return <Told key={question} answer={answer.data} day={day} theme={theme} />;
}

function Told({ answer, day, theme }: { answer: AnswerDTO; day: string; theme: Theme }) {
  const styles = makeStyles(theme);
  const [allThings, setAllThings] = useState(false);
  const [allEntries, setAllEntries] = useState(false);
  const { over, answer: said, under } = headline(answer, day);
  // The first one is in the headline already, and the ones after it were not asked for.
  const things = answer.asked.want === "first" ? [] : answer.things;
  const shownThings = allThings ? things : things.slice(0, FIRST_THINGS);
  const shownEntries = allEntries ? answer.entries : answer.entries.slice(0, FIRST_ENTRIES);
  const left = answer.total - answer.entries.length;

  return (
    <View style={styles.told}>
      <View style={styles.card} accessibilityLiveRegion="polite">
        {over && <Text style={styles.over}>{over}</Text>}
        <Text style={styles.said} accessibilityRole="header">
          {said}
        </Text>
        {under && <Text style={styles.under}>{under}</Text>}
        <Text style={styles.muted}>{lookedFor(answer.asked)}</Text>
      </View>

      {things.length > 0 ? (
        <View style={styles.section}>
          <ThingRows things={shownThings} among />
          {shownThings.length < things.length ? <TextLink label={`Show all ${things.length}`} onPress={() => setAllThings(true)} /> : null}
          {allThings && answer.thingTotal > things.length ? <Text style={styles.muted}>And {answer.thingTotal - things.length} more.</Text> : null}
        </View>
      ) : null}

      {shownEntries.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.heading}>{answer.total === 1 ? "The entry" : "The entries"}</Text>
          {shownEntries.map((entry) => (
            <EntryCard key={entry.id} entry={entry} />
          ))}
          {shownEntries.length < answer.entries.length ? (
            <TextLink label={left > 0 ? `Show ${answer.entries.length} of ${answer.total}` : `Show all ${answer.total}`} onPress={() => setAllEntries(true)} />
          ) : null}
          {allEntries && left > 0 ? <Text style={styles.muted}>And {left} more. Ask about a shorter time to see them.</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    waiting: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.lg },
    told: { gap: space.lg },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.xs },
    over: { color: theme.accent, fontSize: 13, fontWeight: "600" },
    said: { color: theme.text, fontSize: 24, fontWeight: "700", lineHeight: 31 },
    under: { color: theme.text, fontSize: 16, lineHeight: 23 },
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20, marginTop: space.xs },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
