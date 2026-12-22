import type { AnswerDTO, FromLists } from "@clio/schema";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ReactNode, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { EntryCard } from "@/components/EntryCard";
import { FoundOnLists } from "@/components/FoundOnLists";
import { ThingRows } from "@/components/ThingRow";
import { TextLink } from "@/components/ui";
import { type Headline, headline, headlineFromLists, lookedFor, lookedOnLists } from "@/lib/answerText";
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
  const { fromLists } = answer.data;
  return fromLists ? <ToldFromLists key={question} answer={answer.data} from={fromLists} day={day} /> : <Told key={question} answer={answer.data} day={day} theme={theme} />;
}

/** The answer in a few words, and how the question was understood. */
function InShort({ told, looked, children }: { told: Headline; looked: string | null; children?: ReactNode }) {
  const styles = makeStyles(useTheme());
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      {told.over ? <Text style={styles.over}>{told.over}</Text> : null}
      <Text style={styles.said} accessibilityRole="header">
        {told.answer}
      </Text>
      {told.under ? <Text style={styles.under}>{told.under}</Text> : null}
      {looked ? <Text style={styles.muted}>{looked}</Text> : null}
      {children}
    </View>
  );
}

function ToldFromLists({ answer, from, day }: { answer: AnswerDTO; from: FromLists; day: string }) {
  const styles = makeStyles(useTheme());
  const router = useRouter();
  return (
    <View style={styles.told}>
      <InShort told={headlineFromLists(answer, from, day)} looked={lookedOnLists(answer, from)}>
        {from.lists.length === 0 ? <TextLink label="See your lists" onPress={() => router.push("/lists")} /> : null}
      </InShort>
      <FoundOnLists from={from} />
    </View>
  );
}

function Told({ answer, day, theme }: { answer: AnswerDTO; day: string; theme: Theme }) {
  const styles = makeStyles(theme);
  const [allThings, setAllThings] = useState(false);
  const [allEntries, setAllEntries] = useState(false);
  // The first one is in the headline already, and the ones after it were not asked for.
  const things = answer.asked.want === "first" ? [] : answer.things;
  const shownThings = allThings ? things : things.slice(0, FIRST_THINGS);
  const shownEntries = allEntries ? answer.entries : answer.entries.slice(0, FIRST_ENTRIES);
  const left = answer.total - answer.entries.length;

  return (
    <View style={styles.told}>
      <InShort told={headline(answer, day)} looked={lookedFor(answer.asked)} />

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
