import type { EntryDTO, ThingDTO } from "@clio/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { queue } from "@/capture/queue";
import { Inbox } from "@/components/Inbox";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { CAPTURE_KINDS, captureLabel } from "@/lib/capture";
import { describeLink, formatDate, KIND_HEADINGS } from "@/lib/format";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { isQuickAddOn, quickAddAvailable, turnQuickAddOff, turnQuickAddOn } from "@/notify/quickAdd";

const KIND_ORDER: ThingDTO["kind"][] = ["person", "place", "dish", "work"];

export default function HomeScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const { data: session } = authClient.useSession();
  const client = useQueryClient();
  const entries = useQuery({ queryKey: ["entries"], queryFn: api.entries });
  const things = useQuery({ queryKey: ["things"], queryFn: api.things });

  const loading = entries.isPending || things.isPending;
  const problem = entries.error ?? things.error;
  const refreshing = (entries.isRefetching || things.isRefetching) && !loading;

  function refresh() {
    entries.refetch();
    things.refetch();
    void client.invalidateQueries({ queryKey: ["inbox"] });
    void queue.sync();
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.muted} />}
    >
      <View style={styles.row}>
        <Text style={styles.muted} numberOfLines={1}>
          {session?.user.email}
        </Text>
        <Pressable onPress={() => authClient.signOut()} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>Log out</Text>
        </Pressable>
      </View>

      <View style={styles.captureRow}>
        {CAPTURE_KINDS.map((kind) => (
          <Link key={kind} href={{ pathname: "/capture", params: { kind } }} asChild>
            <Pressable style={styles.captureButton} accessibilityRole="button">
              <Text style={styles.captureLabel}>{captureLabel(kind)}</Text>
            </Pressable>
          </Link>
        ))}
      </View>

      <Inbox />

      {loading ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}

      {problem ? (
        <View style={styles.card}>
          <Text style={styles.problem}>{problem.message}</Text>
          <Pressable onPress={refresh} hitSlop={8} accessibilityRole="button">
            <Text style={styles.link}>Try again</Text>
          </Pressable>
        </View>
      ) : null}

      {entries.data ? (
        <Section title="Recent" theme={theme}>
          {entries.data.length === 0 ? <Text style={styles.muted}>Nothing logged yet.</Text> : null}
          {entries.data.map((entry) => (
            <EntryCard key={entry.id} entry={entry} theme={theme} />
          ))}
        </Section>
      ) : null}

      {things.data
        ? KIND_ORDER.map((kind) => {
            const ofKind = things.data.filter((thing) => thing.kind === kind);
            if (ofKind.length === 0) return null;
            return (
              <Section key={kind} title={KIND_HEADINGS[kind]} theme={theme}>
                <View style={styles.card}>
                  {ofKind.map((thing, index) => (
                    <View key={thing.id} style={[styles.thingRow, index > 0 && styles.thingRowDivider]}>
                      <Text style={styles.thingName}>{thing.name}</Text>
                      {thing.place ? <Text style={styles.muted}>{thing.place.name}</Text> : null}
                    </View>
                  ))}
                </View>
              </Section>
            );
          })
        : null}

      {quickAddAvailable ? <QuickAddSetting theme={theme} /> : null}
    </ScrollView>
  );
}

/** Turns the notification with Note, Photo and Voice buttons on or off. */
function QuickAddSetting({ theme }: { theme: Theme }) {
  const styles = makeStyles(theme);
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void isQuickAddOn().then(setOn);
  }, []);

  async function toggle() {
    setBusy(true);
    setProblem(null);
    try {
      if (on) {
        await turnQuickAddOff();
        setOn(false);
      } else {
        const result = await turnQuickAddOn();
        if (result.ok) setOn(true);
        else setProblem(result.reason);
      }
    } catch {
      setProblem("That did not work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Quick add" theme={theme}>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={[styles.body, styles.grow]}>Keep Note, Photo and Voice buttons in your notifications.</Text>
          <Pressable
            onPress={() => void toggle()}
            disabled={busy || on === null}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={on ? "Turn off the quick-add notification" : "Turn on the quick-add notification"}
          >
            <Text style={styles.link}>{on ? "Turn off" : "Turn on"}</Text>
          </Pressable>
        </View>
        {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      </View>
    </Section>
  );
}

function Section(props: { title: string; theme: Theme; children: React.ReactNode }) {
  const styles = makeStyles(props.theme);
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{props.title}</Text>
      {props.children}
    </View>
  );
}

function EntryCard({ entry, theme }: { entry: EntryDTO; theme: Theme }) {
  const styles = makeStyles(theme);
  return (
    <View style={styles.card}>
      <Text style={styles.date}>{formatDate(entry.date)}</Text>
      {entry.title ? <Text style={styles.title}>{entry.title}</Text> : null}
      {entry.body ? <Text style={styles.body}>{entry.body}</Text> : null}
      {entry.links.length > 0 || entry.tags.length > 0 ? (
        <View style={styles.chips}>
          {entry.links.map((link, index) => (
            <Text key={`${link.role}-${link.thing.id}-${index}`} style={styles.chip}>
              {describeLink(link)}
            </Text>
          ))}
          {entry.tags.map((tag) => (
            <Text key={tag} style={[styles.chip, styles.tag]}>
              #{tag}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md },
    muted: { color: theme.muted, fontSize: 14, flexShrink: 1 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    grow: { flex: 1 },
    captureRow: { flexDirection: "row", gap: space.sm },
    captureButton: {
      flex: 1,
      alignItems: "center",
      paddingVertical: space.md,
      borderRadius: 14,
      backgroundColor: theme.accent,
    },
    captureLabel: { color: theme.onAccent, fontSize: 16, fontWeight: "600" },
    spinner: { marginVertical: space.xl },
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700", marginTop: space.sm },
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: space.lg,
      gap: space.xs,
    },
    date: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    title: { color: theme.text, fontSize: 17, fontWeight: "600" },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.sm },
    chip: {
      backgroundColor: theme.chip,
      color: theme.text,
      fontSize: 13,
      paddingHorizontal: space.md,
      paddingVertical: space.xs,
      borderRadius: 999,
      overflow: "hidden",
    },
    tag: { color: theme.muted },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    thingRow: { flexDirection: "row", justifyContent: "space-between", gap: space.md, paddingVertical: space.sm },
    thingRowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    thingName: { color: theme.text, fontSize: 16, flexShrink: 1 },
  });
}
