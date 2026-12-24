import type { EntryDTO, ThingDTO } from "@forget-me-not/schema";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, Text, View } from "react-native";
import { type Draft, draftOf, EntryEditor } from "@/components/EntryEditor";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { draftFor, entryPage, keepDraft } from "@/lib/drafts";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { type MakeRoom, useBringUp } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";

/** One entry by itself, to change it from wherever you came across it. The only way to one that is on no day. */
export default function EntryScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const headerHeight = useHeaderHeight();
  const userId = authClient.useSession().data?.user.id;
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const bringUp = useBringUp(scroller);
  // Read again every time the page opens, so that nobody starts from an entry that has changed since.
  const entry = useQuery({ queryKey: ["entry", id], queryFn: () => api.entry(id), enabled: id !== "", refetchOnMount: "always" });
  const things = useQuery({ queryKey: ["things"], queryFn: api.things });
  const problem = entry.error ?? things.error;

  // Only reachable while logged in. Without the account there is nothing to show yet.
  if (!userId) return <View style={styles.screen} />;
  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView ref={scroller} style={styles.screen} contentContainerStyle={[styles.content, end]} keyboardShouldPersistTaps="handled">
        {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
        {problem ? (
          <View style={styles.card}>
            <Text style={styles.problem}>{problem.message}</Text>
            <TextLink
              label="Try again"
              onPress={() => {
                void entry.refetch();
                void things.refetch();
              }}
            />
          </View>
        ) : entry.data && entry.isFetchedAfterMount && things.data ? (
          <Edit key={id} entry={entry.data} things={things.data} userId={userId} onGrow={bringUp} onDone={() => (hasBack ? router.back() : router.replace("/log"))} />
        ) : (
          <ActivityIndicator color={theme.muted} style={styles.spinner} />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** What is typed here is kept until it is saved or given up on, so leaving the page by accident loses nothing. */
function Edit({ entry, things, userId, onGrow, onDone }: { entry: EntryDTO; things: ThingDTO[]; userId: string; onGrow: MakeRoom; onDone: () => void }) {
  const page = entryPage(entry.id);
  const [draft, setDraft] = useState<Draft>(() => draftFor(userId, page) ?? draftOf(entry));
  function change(next: Draft) {
    keepDraft(userId, page, next);
    setDraft(next);
  }
  function finish() {
    keepDraft(userId, page, null);
    onDone();
  }
  return <EntryEditor draft={draft} onChange={change} things={things} onSaved={finish} onCancel={finish} onDeleted={finish} onGrow={onGrow} />;
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    spinner: { marginVertical: space.xl },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.sm },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
