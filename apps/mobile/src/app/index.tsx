import type { EntryDTO } from "@clio/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useIsFocused } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { queue } from "@/capture/queue";
import { Days } from "@/components/Days";
import { EntryCard } from "@/components/EntryCard";
import { ListRows } from "@/components/ListRows";
import { OldPhotos } from "@/components/OldPhotos";
import { ShareLink } from "@/components/ShareLink";
import { RecentTrip } from "@/components/TripsFound";
import { Chip } from "@/components/ui";
import { Unsent } from "@/components/Unsent";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { CAPTURE_KINDS, captureLabel } from "@/lib/capture";
import { clearDrafts } from "@/lib/drafts";
import { KIND_HEADINGS, KIND_ORDER, plural, today } from "@/lib/format";
import { canPickFile } from "@/lib/pickFile";
import { countQuestions } from "@/lib/questions";
import { lookAgainIn, notesOf, stillToCome, useRefreshWhenRead } from "@/lib/reading";
import { refreshLog } from "@/lib/refresh";
import { SHARES } from "@/lib/shares";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import {
  EVENING_HOURS,
  eveningAvailable,
  eveningSetting,
  hourLabel,
  pauseEvening,
  refreshEvening,
  turnEveningOff,
  turnEveningOn,
} from "@/notify/evening";
import { isQuickAddOn, quickAddAvailable, turnQuickAddOff, turnQuickAddOn } from "@/notify/quickAdd";

/** How many lists to show here before "All your lists". */
const FIRST_LISTS = 5;

const yearsBetween = (earlier: string, date: string) => Number(date.slice(0, 4)) - Number(earlier.slice(0, 4));

export default function HomeScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const { data: session } = authClient.useSession();
  const client = useQueryClient();
  const now = today();
  // All of it goes stale together when an entry changes, so it all sits under "log".
  const filters = useQuery({ queryKey: ["log", "filters"], queryFn: api.logFilters });
  const assistant = filters.data?.asks ?? false;
  // What you just jotted down is filled in while you look.
  const showing = useIsFocused();
  const recent = useQuery({
    queryKey: ["log", "recent"],
    queryFn: api.recent,
    refetchInterval: (query) => showing && lookAgainIn(notesOf(query.state.data), assistant),
  });
  useRefreshWhenRead(stillToCome(notesOf(recent.data), assistant) !== null);
  const lists = useQuery({ queryKey: ["log", "lists"], queryFn: api.lists });
  const shared = useQuery({ queryKey: SHARES, queryFn: api.shares }).data?.shares.length ?? 0;
  const thisDay = useQuery({ queryKey: ["log", "this day", now], queryFn: () => api.onThisDay(now) });

  const loading = recent.isPending;
  const problem = recent.error;
  const refreshing = recent.isRefetching && !loading;

  function refresh() {
    void refreshLog(client);
    void queue.sync();
  }

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, end]}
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

      <Link href={{ pathname: "/log", params: { focus: "1" } }} asChild>
        <Pressable style={styles.search} accessibilityRole="link">
          <Text style={styles.searchText}>{filters.data?.asks ? "Search your log, or ask it something" : "Search your log"}</Text>
        </Pressable>
      </Link>

      <Unsent />

      <Questions theme={theme} />

      <Days />

      <RecentTrip />

      <OldPhotos />

      {lists.data ? (
        <Section title="Lists" theme={theme}>
          {lists.data.length > 0 ? <ListRows lists={lists.data.slice(0, FIRST_LISTS)} /> : null}
          <Link href="/lists" asChild>
            <Pressable style={lists.data.length > 0 ? undefined : styles.card} hitSlop={8} accessibilityRole="link">
              {lists.data.length > 0 ? null : <Text style={styles.body}>Films to see, books to read, places to try, or your favorites in order.</Text>}
              <Text style={styles.link}>{lists.data.length === 0 ? "Start a list ›" : lists.data.length > FIRST_LISTS ? `All ${lists.data.length} lists ›` : "Make another list ›"}</Text>
            </Pressable>
          </Link>
        </Section>
      ) : null}

      {loading ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}

      {problem ? (
        <View style={styles.card}>
          <Text style={styles.problem}>{problem.message}</Text>
          <Pressable onPress={refresh} hitSlop={8} accessibilityRole="button">
            <Text style={styles.link}>Try again</Text>
          </Pressable>
        </View>
      ) : null}

      {thisDay.data && thisDay.data.length > 0 ? (
        <Section title="On this day" theme={theme}>
          {thisDay.data.map((entry) => (
            <Earlier key={entry.id} entry={entry} now={now} theme={theme} />
          ))}
        </Section>
      ) : null}

      {recent.data ? (
        <Section title="Recent" theme={theme}>
          {recent.data.length === 0 ? <Text style={styles.muted}>Nothing logged yet.</Text> : null}
          {recent.data.map((entry) => (
            <EntryCard key={entry.id} entry={entry} />
          ))}
          {recent.data.length > 0 ? (
            <Link href="/log" asChild>
              <Pressable hitSlop={8} accessibilityRole="link">
                <Text style={styles.link}>Your whole log ›</Text>
              </Pressable>
            </Link>
          ) : null}
        </Section>
      ) : null}

      {filters.data && (filters.data.tags.length > 0 || KIND_ORDER.some((kind) => filters.data.kinds[kind] > 0)) ? (
        <Section title="In your log" theme={theme}>
          <View style={styles.card}>
            {KIND_ORDER.filter((kind) => filters.data.kinds[kind] > 0).map((kind, index) => (
              <Link key={kind} href={{ pathname: "/log", params: { kind } }} asChild>
                <Pressable
                  // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
                  style={index > 0 ? styles.kindRowDivided : styles.kindRow}
                  accessibilityRole="link"
                  accessibilityLabel={`${KIND_HEADINGS[kind]}, ${filters.data.kinds[kind]}`}
                >
                  <Text style={styles.kindName}>{KIND_HEADINGS[kind]}</Text>
                  <Text style={styles.muted}>{filters.data.kinds[kind]} ›</Text>
                </Pressable>
              </Link>
            ))}
            <Link href="/tags" asChild>
              <Pressable
                style={KIND_ORDER.some((kind) => filters.data.kinds[kind] > 0) ? styles.kindRowDivided : styles.kindRow}
                accessibilityRole="link"
                accessibilityLabel={`Your tags, ${filters.data.tags.length}`}
              >
                <Text style={styles.kindName}>Tags</Text>
                <Text style={styles.muted}>{filters.data.tags.length} ›</Text>
              </Pressable>
            </Link>
            {shared > 0 ? (
              <Link href="/shared" asChild>
                <Pressable style={styles.kindRowDivided} accessibilityRole="link" accessibilityLabel={`Shared pages, ${shared}`}>
                  <Text style={styles.kindName}>Shared pages</Text>
                  <Text style={styles.muted}>{shared} ›</Text>
                </Pressable>
              </Link>
            ) : null}
          </View>
        </Section>
      ) : null}

      <Connections theme={theme} />
      {canPickFile ? (
        <Section title="Import and export" theme={theme}>
          <Link href="/import" asChild>
            <Pressable style={styles.card} accessibilityRole="link" accessibilityLabel="Open import and export">
              <Text style={styles.body}>Bring in your Goodreads library, old notes or other records, or download everything in your log.</Text>
              <Text style={styles.link}>Import and export ›</Text>
            </Pressable>
          </Link>
        </Section>
      ) : null}
      {eveningAvailable ? <EveningSetting theme={theme} /> : null}
      {quickAddAvailable ? <QuickAddSetting theme={theme} /> : null}
    </ScrollView>
  );
}

/** The way to what Clio wants to know, while there is anything. */
function Questions({ theme }: { theme: Theme }) {
  const styles = makeStyles(theme);
  const queue = useQuery({ queryKey: ["questions"], queryFn: api.questions });
  const count = queue.data && countQuestions(queue.data);
  // The evening reminder says how many there are, so it follows this number.
  useEffect(() => {
    if (count !== undefined) void refreshEvening(count);
  }, [count]);
  if (!count) return null;
  return (
    <Link href="/questions" asChild>
      <Pressable style={styles.questions} accessibilityRole="link">
        <Text style={styles.questionsText}>Clio has {plural(count, "question", "questions")} for you</Text>
        <Text style={styles.link}>Answer ›</Text>
      </Pressable>
    </Link>
  );
}

/** Something that happened on this date in an earlier year. */
function Earlier({ entry, now, theme }: { entry: EntryDTO; now: string; theme: Theme }) {
  const styles = makeStyles(theme);
  return (
    <View style={styles.section}>
      <Text style={styles.ago}>{plural(yearsBetween(entry.date, now), "year", "years")} ago</Text>
      <EntryCard entry={entry} />
      <ShareLink of={{ entries: [entry.id] }} label="Share this" accessibilityLabel={`Make a page to share from ${entry.title ?? "this entry"}`} />
    </View>
  );
}

function connected(photos: boolean, calendar: boolean): string {
  if (photos && calendar) return "Your photos from Immich and your calendar show up next to each day.";
  if (photos) return "Your photos from Immich show up next to each day. Your calendar can too.";
  if (calendar) return "Your calendar shows up next to each day. Your photos from Immich can too.";
  return "See your photos from Immich and your calendar next to each day. Clio takes from them who was there and where.";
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
            Remind me in the evening to add to the day, and say when Clio has questions.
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
    search: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 14,
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
    },
    searchText: { color: theme.muted, fontSize: 16 },
    questions: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: space.md,
      backgroundColor: theme.chip,
      borderRadius: 14,
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
    },
    questionsText: { color: theme.text, fontSize: 15, fontWeight: "600", flexShrink: 1 },
    ago: { color: theme.muted, fontSize: 14, fontWeight: "600" },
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
    kindRow: { flexDirection: "row", justifyContent: "space-between", gap: space.md, paddingVertical: space.sm },
    kindRowDivided: {
      flexDirection: "row",
      justifyContent: "space-between",
      gap: space.md,
      paddingVertical: space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    kindName: { color: theme.text, fontSize: 16, flexShrink: 1 },
  });
}
