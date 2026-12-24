import { addDays, type EventDTO, isDay, type StopDTO } from "@forget-me-not/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { AddToDay } from "@/components/AddToDay";
import { FilledEntry } from "@/components/FilledEntry";
import { BirthdaysDown, DeletedNotes, PutOnLists } from "@/components/DayNotes";
import { type Draft, draftOf, draftOfEvent, draftOfStop, EntryEditor, joinInto, newDraft, refOf } from "@/components/EntryEditor";
import { EventCard } from "@/components/EventCard";
import { HeldUp } from "@/components/HeldUp";
import { RankOffers } from "@/components/RankOffers";
import { ShareLink } from "@/components/ShareLink";
import { StopCard } from "@/components/StopCard";
import { TickOffers } from "@/components/TickOffers";
import { TextLink } from "@/components/ui";
import { Unsent } from "@/components/Unsent";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { draftFor, keepDraft } from "@/lib/drafts";
import { eitherOf, formatDay, today } from "@/lib/format";
import { lookAgainIn, stillToCome, useRefreshWhenRead } from "@/lib/reading";
import { refreshLog } from "@/lib/refresh";
import { heading, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useBringUp, WIDE_FROM } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";

/** Something may arrive from the phone while the page is open on the computer. */
const LOOK_AGAIN_MS = 30_000;

export default function DayScreen() {
  const params = useLocalSearchParams<{ date?: string }>();
  const date = typeof params.date === "string" && isDay(params.date) ? params.date : null;
  const userId = authClient.useSession().data?.user.id;
  const theme = useTheme();
  const styles = makeStyles(theme);

  if (!date) {
    return (
      <View style={[styles.screen, styles.center]}>
        <Stack.Screen options={{ title: "Day" }} />
        <Text style={styles.muted}>That is not a date.</Text>
        <Link href="/" style={styles.link}>
          Back to the start
        </Link>
      </View>
    );
  }
  // Only reachable while logged in. Without the account there is nothing to show yet.
  if (!userId) return <View style={styles.screen} />;
  // A fresh screen per date, so a half-written entry never follows you to another day.
  return <Day key={`${userId} ${date}`} date={date} userId={userId} />;
}

/**
 * One day: a box to add to it, what happened, and what your photos and your
 * calendar have about it. Any day can be added to, however long ago it was.
 */
function Day({ date, userId }: { date: string; userId: string }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const client = useQueryClient();
  // The photos and the calendar go beside the entries where there is room for both.
  const wide = useWindowDimensions().width >= WIDE_FROM;
  const headerHeight = useHeaderHeight();
  const showing = useIsFocused();
  // Picked up again if you left this day with an entry half written.
  const [draft, setDraftHere] = useState<Draft | null>(() => draftFor(userId, date));
  function setDraft(next: Draft | null) {
    keepDraft(userId, date, next);
    setDraftHere(next);
  }
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const bringUp = useBringUp(scroller);
  // A new card can open far from what was pressed for it, so bring it into view once it is there.
  const editorPlace = useRef<ComponentRef<typeof View>>(null);
  const isNew = useRef(false);
  function startDraft(next: Draft) {
    isNew.current = true;
    setDraft(next);
  }

  const day = useQuery({
    queryKey: ["day", date],
    queryFn: () => api.day(date),
    // What the assistant fills in shows up by itself, and so do notes sent from the phone. Only while this day is the one on screen.
    refetchInterval: (query) => {
      if (!showing) return false;
      const { data } = query.state;
      return (data && lookAgainIn(data.notes, data.assistant)) || LOOK_AGAIN_MS;
    },
  });
  const data = day.data;
  useRefreshWhenRead(data ? stillToCome(data.notes, data.assistant) !== null : false);
  // Read from Immich each time the day is opened, so what was still on its way there earlier shows up too.
  const photos = useQuery({ queryKey: ["photos", date], queryFn: () => api.dayPhotos(date) });
  const events = useQuery({ queryKey: ["events", date], queryFn: () => api.dayEvents(date) });
  const things = useQuery({ queryKey: ["things"], queryFn: api.things });

  const putBack = useMutation({
    mutationFn: (id: string) => api.changeNote(id, { status: "inbox" }),
    onSuccess: () => refreshLog(client),
  });

  function go(to: string) {
    router.replace({ pathname: "/day/[date]", params: { date: to } });
  }

  const allIn = (stop: StopDTO) => draft !== null && stop.photos.every((photo) => draft.photos.some((other) => other.id === photo.id));

  function toggleStop(stop: StopDTO) {
    if (!draft) return;
    const others = draft.photos.filter((photo) => !stop.photos.some((other) => other.id === photo.id));
    setDraft({ ...draft, photos: allIn(stop) ? others : [...others, ...stop.photos] });
  }

  const hasEvent = (event: EventDTO) => draft?.events.some((other) => other.id === event.id) ?? false;

  function toggleEvent(event: EventDTO) {
    if (!draft) return;
    setDraft({
      ...draft,
      events: hasEvent(event) ? draft.events.filter((other) => other.id !== event.id) : [...draft.events, refOf(event)],
    });
  }

  const isToday = date === today();
  const entries = data?.entries ?? [];
  // Normally the entry being edited is in the list and the card opens in its place. A new one, or one
  // that has since been deleted somewhere else, has no place there, so its card goes at the end.
  const draftInList = draft !== null && entries.some((entry) => entry.id === draft.id);

  const editor = draft ? (
    <View
      // The card being written keeps one key wherever it sits, so it stays the same card (with its open
      // question or half-typed name) when the list around it changes.
      key="card"
      ref={editorPlace}
      onLayout={() => {
        if (!isNew.current || !editorPlace.current) return;
        isNew.current = false;
        bringUp(editorPlace.current, true);
      }}
    >
      {things.data ? (
        <EntryEditor
          draft={draft}
          onChange={setDraft}
          things={things.data}
          onSaved={() => setDraft(null)}
          onCancel={() => setDraft(null)}
          onDeleted={() => setDraft(null)}
          onGrow={bringUp}
        />
      ) : (
        <ActivityIndicator color={theme.muted} />
      )}
    </View>
  ) : null;

  const cards = entries.map((entry) => {
    if (draft?.id === entry.id) return editor;
    if (draft?.joined.includes(entry.id)) {
      return (
        <Text key={entry.id} style={styles.muted}>
          {entry.title ? `“${entry.title}”` : "One more"} becomes part of the entry you are writing.
        </Text>
      );
    }
    return (
      <FilledEntry
        key={entry.id}
        entry={entry}
        asked={(data?.asked ?? []).filter(({ entryId }) => entryId === entry.id)}
        assistant={data?.assistant ?? false}
        onDay
        onEdit={draft ? undefined : () => setDraft(draftOf(entry))}
        onJoin={draft ? () => setDraft(joinInto(draft, entry)) : undefined}
      />
    );
  });
  if (draft && !draftInList) cards.push(editor);

  const hint = !data
    ? day.error && Platform.OS !== "web"
      ? "You can write anyway. It waits on this phone until there is a connection."
      : null
    : entries.length > 0
      ? null
      : data.assistant
        ? "It is in your log right away. Who, where and what are filled in for you."
        : "It is in your log right away, in your own words. Who, where and what can be filled in for you once a model is set up on the server.";
  // About no entry on this page: what a note asked for on a list, and a birthday.
  const loose = (data?.asked ?? []).filter(({ entryId }) => !entries.some(({ id }) => id === entryId));
  const told = data ? (
    <View style={styles.column}>
      {entries.length > 0 || draft ? <Text style={styles.heading}>What happened</Text> : null}
      {cards}
      {!draft ? (
        <View style={styles.byHand}>
          <TextLink label="Write an entry by hand" onPress={() => startDraft(newDraft(date))} />
          {entries.length > 0 ? <ShareLink of={{ from: date, to: date }} label="Share this day" accessibilityLabel="Make a page to share from this day" /> : null}
        </View>
      ) : null}
      {data.journal ? (
        <View style={styles.card}>
          <Text style={styles.small}>What you told about this day</Text>
          <Text style={styles.text}>{data.journal}</Text>
        </View>
      ) : null}
      {!draft ? (
        <>
          <PutOnLists notes={data.notes} asked={loose.filter(({ kind }) => kind !== "birthday")} />
          <BirthdaysDown notes={data.notes} asked={loose.filter(({ kind }) => kind === "birthday")} />
          <TickOffers date={date} offers={data.ticks} />
          <RankOffers key={date} offers={data.ranks} />
          <DeletedNotes notes={data.notes} onPutBack={(id) => putBack.mutate(id)} busy={putBack.isPending} problem={putBack.error?.message ?? null} />
        </>
      ) : null}
    </View>
  ) : null;

  const stops = photos.data?.stops ?? [];
  const planned = events.data?.events ?? [];
  // What your photos and your calendar have, in the order it was.
  const timeline = [
    ...planned.map((event) => ({
      // Something that lasts all day has no time of its own, so it goes on top.
      at: event.from ? Date.parse(event.startsAt ?? event.from) : Number.NEGATIVE_INFINITY,
      card: (
        <EventCard
          key={event.id}
          event={event}
          date={date}
          inDraft={draft ? hasEvent(event) : null}
          onMake={() => startDraft(draftOfEvent(date, event))}
          onToggle={() => toggleEvent(event)}
        />
      ),
    })),
    ...stops.map((stop) => ({
      at: Date.parse(stop.photos[0]?.takenAt ?? ""),
      card: (
        <StopCard
          key={stop.id}
          stop={stop}
          inDraft={draft ? allIn(stop) : null}
          onMake={(answers) => startDraft(draftOfStop(date, stop, answers))}
          onToggle={() => toggleStop(stop)}
        />
      ),
    })),
  ].sort((a, b) => (a.at === b.at ? 0 : a.at - b.at));
  const troubles = [
    { source: photos, problem: photos.data?.problem ?? null, label: "Look for photos again" },
    { source: events, problem: events.data?.problem ?? null, label: "Look in your calendar again" },
  ].filter(({ problem }) => problem);
  // What was looked for and is not there. A service that could not be read says so itself.
  const nothingOf = [...(photos.data?.state === "ready" ? ["photos"] : []), ...(events.data?.state === "ready" ? ["calendar events"] : [])];
  const isConnected = [photos.data, events.data].some((source) => source !== undefined && source.state !== "off");
  const signals = isConnected ? (
    <View style={styles.column}>
      <Text style={styles.heading}>From your {eitherOf([...(photos.data?.state !== "off" ? ["photos"] : []), ...(events.data?.state !== "off" ? ["calendar"] : [])]).replace(" or ", " and ")}</Text>
      {timeline.length === 0 && nothingOf.length > 0 && !photos.isPending && !events.isPending ? <Text style={styles.muted}>No {eitherOf(nothingOf)} from this day.</Text> : null}
      {timeline.map((item) => item.card)}
      {troubles.map(({ source, problem, label }) => (
        <View key={label} style={styles.row}>
          <Text style={styles.small}>{problem}</Text>
          <TextLink label="Try again" onPress={() => void source.refetch()} disabled={source.isFetching} accessibilityLabel={label} />
        </View>
      ))}
    </View>
  ) : null;
  const beside = wide && signals !== null;

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scroller}
        style={styles.screen}
        contentContainerStyle={[styles.content, end, beside && styles.contentWide]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={day.isRefetching && !day.isPending}
            onRefresh={() => {
              void day.refetch();
              void photos.refetch();
              void events.refetch();
            }}
            tintColor={theme.muted}
          />
        }
      >
        <Stack.Screen options={{ title: isToday ? "Today" : formatDay(date, "short") }} />

        <View style={styles.top}>
          <Text style={styles.dayTitle}>{formatDay(date)}</Text>
          <View style={styles.nav}>
            {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} disabled={draft !== null} />}
            <TextLink label={`‹ ${formatDay(addDays(date, -1), "no-year")}`} onPress={() => go(addDays(date, -1))} disabled={draft !== null} />
            <TextLink label={`${formatDay(addDays(date, 1), "no-year")} ›`} onPress={() => go(addDays(date, 1))} disabled={draft !== null} />
            {isToday ? null : <TextLink label="Today" onPress={() => go(today())} disabled={draft !== null} />}
          </View>
        </View>

        {/* One layout however much is there yet, so that the box stays the same one while you type and the rest comes in. */}
        <View style={beside ? styles.columns : styles.stacked}>
          <View style={beside ? styles.mainSide : styles.stacked}>
            {draft && data ? null : <AddToDay date={date} userId={userId} hint={hint} />}
            <Unsent day={date} />
            {day.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
            {day.error ? (
              <View style={styles.banner}>
                <Text style={styles.problem}>{day.error.message}</Text>
                <TextLink label="Try again" onPress={() => void day.refetch()} />
              </View>
            ) : null}
            {data && stillToCome(data.notes, data.assistant) !== null ? <HeldUp /> : null}
            {told}
          </View>
          {signals ? <View style={beside ? styles.signalSide : null}>{signals}</View> : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    center: { alignItems: "center", justifyContent: "center", gap: space.md, padding: space.xl },
    content: { width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg },
    contentWide: { maxWidth: 1180 },
    top: { gap: space.sm },
    dayTitle: { ...heading, color: theme.text, fontSize: 31, lineHeight: 38 },
    nav: { flexDirection: "row", gap: space.xl, flexWrap: "wrap" },
    spinner: { marginVertical: space.xl },
    stacked: { gap: space.lg },
    columns: { flexDirection: "row", alignItems: "flex-start", gap: space.xl },
    mainSide: { flex: 3, gap: space.lg },
    signalSide: { flex: 2 },
    column: { gap: space.sm },
    byHand: { flexDirection: "row", flexWrap: "wrap", columnGap: space.xl, rowGap: space.sm, paddingVertical: space.xs },
    heading: { ...heading, color: theme.text },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21, flexShrink: 1 },
    small: { color: theme.muted, fontSize: 13, lineHeight: 18, flexShrink: 1 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.xs },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md },
    banner: { backgroundColor: theme.chip, borderRadius: 14, padding: space.md, gap: space.sm },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
