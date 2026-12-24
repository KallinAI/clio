import type { EntryDTO } from "@forget-me-not/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Link, useIsFocused } from "expo-router";
import { type ComponentRef, useEffect, useRef } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Brand, library, LightSwitch } from "@/components/Brand";
import { Icon } from "@/components/Icon";
import { SmallIndex, useDesktop } from "@/components/Navigation";
import { Writer } from "@/components/Writer";
import { queue } from "@/capture/queue";
import { ComingUp } from "@/components/ComingUp";
import { Days } from "@/components/Days";
import { EntryCard } from "@/components/EntryCard";
import { HeldUp } from "@/components/HeldUp";
import { ListRows } from "@/components/ListRows";
import { OldPhotos } from "@/components/OldPhotos";
import { PhoneSettings } from "@/components/PhoneSettings";
import { ShareLink } from "@/components/ShareLink";
import { RecentTrip } from "@/components/TripsFound";
import { Unclaimed, Unsent } from "@/components/Unsent";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { formatDay, plural, today } from "@/lib/format";
import { countQuestions } from "@/lib/questions";
import { lookAgainIn, notesOf, stillToCome, useRefreshWhenRead } from "@/lib/reading";
import { refreshLog } from "@/lib/refresh";
import { caption, display, heading, MAX_WIDTH, space, type Theme, useTheme, walnut } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useButtonInSight } from "@/lib/useBringUp";
import { refreshEvening } from "@/notify/evening";

/** How many lists to show here before "All your lists". */
const FIRST_LISTS = 5;

const yearsBetween = (earlier: string, date: string) => Number(date.slice(0, 4)) - Number(earlier.slice(0, 4));

export default function HomeScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage(space.xxl);
  const desktop = useDesktop();
  const inset = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const small = width < 600;
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const writing = useButtonInSight(scroller);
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
  const thisDay = useQuery({ queryKey: ["log", "this day", now], queryFn: () => api.onThisDay(now) });

  const loading = recent.isPending;
  const problem = recent.error;
  const refreshing = recent.isRefetching && !loading;

  function refresh() {
    void refreshLog(client);
    void queue.sync();
  }

  const [weekday, date, year] = formatDay(now).split(", ");
  const listSection = lists.data ? (
    <View style={styles.section}>
      <View style={styles.sectionTop}>
        <Text style={styles.heading}>Lists</Text>
        <Link href="/lists" style={styles.link}>{lists.data.length > FIRST_LISTS ? `All ${lists.data.length} lists ›` : lists.data.length ? "Manage ›" : "Start a list ›"}</Link>
      </View>
      {lists.data.length ? <ListRows lists={lists.data.slice(0, FIRST_LISTS)} /> : (
        <Link href="/lists" asChild>
          <Pressable style={styles.empty} accessibilityRole="link">
            <Icon name="list" color={theme.warm} />
            <Text style={styles.muted}>Films to see, books to read, places to try, or your favorites in order.</Text>
          </Pressable>
        </Link>
      )}
    </View>
  ) : null;
  const sidebar = (
    <>
      {listSection}
      <Days />
      <ComingUp />
      <RecentTrip />
      <OldPhotos />
      <PhoneSettings />
    </>
  );

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      {!desktop ? (
        <View style={[styles.bar, { paddingTop: inset.top + 5 }]}>
          <Brand size={24} />
          <LightSwitch />
        </View>
      ) : null}
      <ScrollView
        ref={scroller}
        {...writing.page}
        // Android can move focus from the sign-in form to a reminder switch as the journal loads.
        scrollsChildToFocus={!loading}
        style={styles.screen}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={[styles.content, desktop && styles.large, end]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.muted} />}
      >
        <View style={[styles.cover, small && styles.coverSmall]}>
          <Image source={library} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition="center" />
          <Link href={{ pathname: "/day/[date]", params: { date: now } }} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel="Open today's journal" style={styles.dateLink}>
              <Text style={[styles.weekday, small && styles.smallWeekday]}>{weekday}  ·  {year}</Text>
              <Text style={[styles.title, small && { fontSize: Math.min(32, width * 0.071), letterSpacing: -0.8 }]}>{date}</Text>
            </Pressable>
          </Link>
          <Link href={{ pathname: "/log", params: { focus: "1" } }} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={assistant ? "Ask a question or search entries" : "Find an entry"} style={small ? styles.findSmall : styles.find}>
              <Icon name="search" size={small ? 16 : 19} color={walnut.brass} />
              <Text style={small ? styles.smallFindText : styles.findText}>{assistant ? "Search or ask" : "Search your log"}</Text>
            </Pressable>
          </Link>
        </View>

        <View style={desktop ? styles.columns : styles.stacked}>
          <View style={desktop ? styles.main : styles.stacked}>
            {session ? (
              <View {...writing.part}>
                <Writer key={session.user.id} userId={session.user.id} box={writing.box} />
              </View>
            ) : null}
            <Unclaimed />
            <Unsent />
            <HeldUp />
            <Questions theme={theme} />
            {loading ? <ActivityIndicator color={theme.muted} /> : null}
            {problem ? (
              <View style={styles.section}>
                <Text style={styles.problem}>{problem.message}</Text>
                <Pressable onPress={refresh} hitSlop={8} accessibilityRole="button">
                  <Text style={styles.link}>Try again</Text>
                </Pressable>
              </View>
            ) : null}

            {recent.data ? (
              <View style={styles.section}>
                <View style={styles.sectionTop}>
                  <Text style={styles.heading}>Recent</Text>
                  {recent.data.length ? <Link href="/log" style={styles.link}>Your whole log ›</Link> : null}
                </View>
                {!recent.data.length ? <Text style={styles.muted}>Nothing logged yet.</Text> : null}
                {recent.data.map(entry => <EntryCard key={entry.id} entry={entry} />)}
              </View>
            ) : null}

            {thisDay.data?.length ? (
              <View style={styles.section}>
                <Text style={styles.heading}>On this day</Text>
                {thisDay.data.map(entry => <Earlier key={entry.id} entry={entry} now={now} theme={theme} />)}
              </View>
            ) : null}
          </View>
          <View style={desktop ? styles.side : styles.stacked}>
            {sidebar}
            {!desktop ? <SmallIndex /> : null}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** The way to what the assistant wants to know, while there is anything. */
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
        <Icon name="question" color={theme.warm} />
        <Text style={styles.questionsText}>{plural(count, "question", "questions")} for you</Text>
        <Text style={styles.answer}>Answer ›</Text>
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

function makeStyles(theme: Theme) {
  const find = { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "rgba(49,32,23,0.72)", borderColor: "#AB8963", borderWidth: 1, borderRadius: 10, paddingHorizontal: space.lg, minHeight: 43 } as const;
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    bar: { flexDirection: "row", backgroundColor: walnut.base, alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg, paddingBottom: space.sm },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    large: { maxWidth: 1290, paddingHorizontal: 32, paddingTop: 28, gap: space.xl },
    cover: { backgroundColor: walnut.base, borderRadius: 16, overflow: "hidden", gap: space.lg, justifyContent: "center", alignItems: "flex-start", paddingHorizontal: "4%", paddingVertical: 22, minHeight: 210, aspectRatio: 4.05 },
    coverSmall: { minHeight: 133, aspectRatio: 2.6, paddingVertical: 13, gap: 9, paddingHorizontal: space.lg, borderRadius: 13 },
    dateLink: { gap: 3 },
    weekday: { ...caption, color: walnut.brass, fontSize: 13, letterSpacing: 2.2, lineHeight: 20 },
    smallWeekday: { fontSize: 10, letterSpacing: 1.4, lineHeight: 16 },
    title: { color: walnut.ink, fontFamily: display, fontSize: 48, letterSpacing: -1.9 },
    find,
    findSmall: { ...find, gap: 6, minHeight: 36, paddingHorizontal: 10 },
    findText: { color: walnut.ink, fontSize: 16 },
    smallFindText: { color: walnut.ink, fontSize: 13 },
    columns: { flexDirection: "row", alignItems: "flex-start", gap: 26 },
    stacked: { gap: space.xl },
    main: { flexGrow: 1, flexBasis: 0, minWidth: 0, gap: space.xl },
    side: { width: "32%", minWidth: 272, maxWidth: 360, gap: space.xl },
    heading: { ...heading, color: theme.text },
    section: { gap: space.md },
    sectionTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
    empty: { flexDirection: "row", gap: space.md, alignItems: "center", padding: space.lg, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.surface, borderRadius: 14 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 22, flexShrink: 1 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    questions: { flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: theme.warmTint, borderRadius: 12, paddingHorizontal: space.lg, paddingVertical: 14 },
    questionsText: { color: theme.text, fontSize: 15, fontWeight: "500", flex: 1 },
    answer: { color: theme.warm, fontSize: 15, fontWeight: "600" },
    ago: { color: theme.warm, fontSize: 14, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
