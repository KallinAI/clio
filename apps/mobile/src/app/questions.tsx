import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Asked } from "@/components/Asked";
import { FilledEntry } from "@/components/FilledEntry";
import { OlderEntries } from "@/components/OlderEntries";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useBoxInSight } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";

/**
 * Everything the assistant was not sure about, from all days: each entry with
 * its questions, one after the other. They are the same ones its own day asks.
 * After those come the tags that may fit entries from before they were there.
 */
export default function QuestionsScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const headerHeight = useHeaderHeight();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const typing = useBoxInSight(scroller);
  // Another device may have answered some since.
  const queue = useQuery({ queryKey: ["questions"], queryFn: api.questions, refetchOnMount: "always" });
  const { questions = [], entries = [], older = [] } = queue.data ?? {};
  // Tags that may fit older entries. One that was answered stays until the page is left, so that it can be taken back.
  const [tags, setTags] = useState<readonly string[]>([]);
  const fresh = older.map(({ tag }) => tag).filter((tag) => !tags.includes(tag));
  if (fresh.length > 0) setTags([...tags, ...fresh]);
  // Several about one entry are on one card, in the order they came. One that is only about a list has a card of its own.
  const cards = [...new Set(questions.map(({ id, entryId }) => entryId ?? id))].map((about) => questions.filter(({ id, entryId }) => (entryId ?? id) === about));

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scroller}
        {...typing}
        style={styles.screen}
        contentContainerStyle={[styles.content, end]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={queue.isRefetching && !queue.isPending} onRefresh={() => void queue.refetch()} tintColor={theme.muted} />}
      >
        {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
        {queue.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
        {queue.error && !queue.data ? (
          <View style={styles.card}>
            <Text style={styles.problem}>{queue.error.message}</Text>
            <TextLink label="Try again" onPress={() => void queue.refetch()} />
          </View>
        ) : null}
        {queue.data ? (
          <Text style={styles.muted}>
            {questions.length === 0 && tags.length === 0
              ? "No questions. When something in your notes is not clear, you are asked here."
              : "Everything here is in your log already. An answer makes it more exact, and you can skip any of them."}
          </Text>
        ) : null}
        {cards.map((asked) => {
          const [first] = asked;
          if (!first) return null;
          const entry = entries.find(({ id }) => id === first.entryId);
          if (entry) return <FilledEntry key={entry.id} entry={entry} asked={asked} assistant />;
          return (
            <View key={first.id} style={styles.card}>
              <TextLink label={formatDay(first.date, "short")} onPress={() => router.push({ pathname: "/day/[date]", params: { date: first.date } })} accessibilityLabel={`Open ${formatDay(first.date)}`} />
              <Text style={styles.words}>{first.words}</Text>
              <Asked questions={asked} />
            </View>
          );
        })}
        {tags.map((tag) => (
          <OlderEntries key={tag} tag={tag} asked />
        ))}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    spinner: { marginVertical: space.xl },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.sm },
    words: { color: theme.text, fontSize: 16, lineHeight: 23 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
