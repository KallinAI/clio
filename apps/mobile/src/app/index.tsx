import type { ThingDTO } from "@clio/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { queue } from "@/capture/queue";
import { Days } from "@/components/Days";
import { EntryCard } from "@/components/EntryCard";
import { Inbox } from "@/components/Inbox";
import { Chip } from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { CAPTURE_KINDS, captureLabel } from "@/lib/capture";
import { clearDrafts } from "@/lib/drafts";
import { KIND_HEADINGS } from "@/lib/format";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import {
  EVENING_HOURS,
  eveningAvailable,
  eveningSetting,
  hourLabel,
  pauseEvening,
  turnEveningOff,
  turnEveningOn,
} from "@/notify/evening";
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
    void client.invalidateQueries({ queryKey: ["days"] });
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
        <Pressable
          onPress={() => {
            clearDrafts();
            void pauseEvening();
            void authClient.signOut();
          }}
          hitSlop={8}
          accessibilityRole="button"
        >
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

      <Days />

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
            <EntryCard key={entry.id} entry={entry} />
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
                    <Link key={thing.id} href={{ pathname: "/thing/[id]", params: { id: thing.id } }} asChild>
                      <Pressable
                        // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
                        style={index > 0 ? styles.thingRowDivided : styles.thingRow}
                        accessibilityRole="link"
                        accessibilityLabel={`Open ${thing.name}`}
                      >
                        <Text style={styles.thingName}>{thing.name}</Text>
                        {thing.place ? <Text style={styles.muted}>{thing.place.name}</Text> : null}
                      </Pressable>
                    </Link>
                  ))}
                </View>
              </Section>
            );
          })
        : null}

      <Connections theme={theme} />
      {eveningAvailable ? <EveningSetting theme={theme} /> : null}
      {quickAddAvailable ? <QuickAddSetting theme={theme} /> : null}
    </ScrollView>
  );
}

function connected(photos: boolean, calendar: boolean): string {
  if (photos && calendar) return "Your photos from Immich and your calendar show up next to each day.";
  if (photos) return "Your photos from Immich show up next to each day. Your calendar can too.";
  if (calendar) return "Your calendar shows up next to each day. Your photos from Immich can too.";
  return "See your photos from Immich and your calendar next to each day.";
}

/** The way to the page where outside services are connected, saying what is connected already. */
function Connections({ theme }: { theme: Theme }) {
  const styles = makeStyles(theme);
  const connections = useQuery({ queryKey: ["connections"], queryFn: api.connections });
  const photos = connections.data?.immich.connected ?? false;
  const calendar = (connections.data?.calendars.length ?? 0) > 0;
  return (
    <Section title="Connections" theme={theme}>
      <Link href="/connections" asChild>
        <Pressable style={styles.card} accessibilityRole="link" accessibilityLabel="Open connections">
          <Text style={styles.body}>{connected(photos, calendar)}</Text>
          <Text style={styles.link}>{photos || calendar ? "Change ›" : "Set up ›"}</Text>
        </Pressable>
      </Link>
    </Section>
  );
}

/** Turns the evening reminder on or off, and picks its hour. */
function EveningSetting({ theme }: { theme: Theme }) {
  const styles = makeStyles(theme);
  const [setting, setSetting] = useState<{ on: boolean; hour: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    void eveningSetting().then(setSetting);
  }, []);

  async function change(on: boolean, hour: number) {
    setBusy(true);
    setProblem(null);
    try {
      if (on) {
        const result = await turnEveningOn(hour);
        if (result.ok) setSetting({ on: true, hour });
        else setProblem(result.reason);
      } else {
        await turnEveningOff();
        setSetting({ on: false, hour });
      }
    } catch {
      setProblem("That did not work. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title="Evening reminder" theme={theme}>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={[styles.body, styles.grow]}>
            Remind me in the evening to look back on the day, and say how many earlier days are still open.
          </Text>
          <Pressable
            onPress={() => setting && void change(!setting.on, setting.hour)}
            disabled={busy || setting === null}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={setting?.on ? "Turn off the evening reminder" : "Turn on the evening reminder"}
          >
            <Text style={styles.link}>{setting?.on ? "Turn off" : "Turn on"}</Text>
          </Pressable>
        </View>
        {setting?.on ? (
          <View style={styles.hours}>
            {EVENING_HOURS.map((hour) => (
              <Chip
                key={hour}
                label={hourLabel(hour)}
                selected={setting.hour === hour}
                onPress={() => {
                  if (!busy && setting.hour !== hour) void change(true, hour);
                }}
                accessibilityLabel={`Remind me at ${hourLabel(hour)}`}
              />
            ))}
          </View>
        ) : null}
        {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      </View>
    </Section>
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
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    hours: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.sm },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    thingRow: { flexDirection: "row", justifyContent: "space-between", gap: space.md, paddingVertical: space.sm },
    thingRowDivided: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: space.md,
      paddingVertical: space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    thingName: { color: theme.text, fontSize: 16, flexShrink: 1 },
  });
}
