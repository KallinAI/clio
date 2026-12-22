import { addDays, type DayDTO, type DayNoteDTO, type EventDTO, isDay, type ProposalDTO, type StopDTO } from "@clio/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Stack, useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { BigButton } from "@/capture/ui";
import { Narration, ProposalCard, Questions } from "@/components/Assisted";
import { EntryCard } from "@/components/EntryCard";
import {
  type Draft,
  draftOf,
  draftOfEvent,
  draftOfProposal,
  draftOfStop,
  EntryEditor,
  newDraft,
  refOf,
  toSave,
  whatIsMissing,
} from "@/components/EntryEditor";
import { EventCard } from "@/components/EventCard";
import { NoteFiles } from "@/components/NoteFiles";
import { RankOffers } from "@/components/RankOffers";
import { StopCard } from "@/components/StopCard";
import { TickOffers } from "@/components/TickOffers";
import { TextLink } from "@/components/ui";
import { Wishes } from "@/components/Wishes";
import { ApiError, api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { draftFor, keepDraft } from "@/lib/drafts";
import { eitherOf, formatDay, formatTime, plural, today } from "@/lib/format";
import { serverFiles } from "@/lib/noteFiles";
import { space, type Theme, useTheme } from "@/lib/theme";
import { useBringUp, WIDE_FROM } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";
import { useSessionHeaders } from "@/lib/useSessionHeaders";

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

/** True while something recent is still on its way, so the page is worth checking again soon. */
function stillArriving(day: DayDTO | undefined): boolean {
  const recent = Date.now() - 30 * 60_000;
  return (day?.notes ?? []).some(
    (note) =>
      note.status !== "dismissed" &&
      new Date(note.capturedAt).getTime() > recent &&
      note.media.some((file) => !file.stored || file.transcriptState === "waiting"),
  );
}

/**
 * One day to review: what you jotted down, and the entries made from it.
 * Nothing becomes part of the log until an entry is saved.
 */
function Day({ date, userId }: { date: string; userId: string }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const hasBack = useHasBack();
  const client = useQueryClient();
  const headers = useSessionHeaders();
  // The notes go beside the entries where there is room for both.
  const wide = useWindowDimensions().width >= WIDE_FROM;
  const headerHeight = useHeaderHeight();
  const showing = useIsFocused();
  // Picked up again if you left this day with an entry half written.
  const [draft, setDraftHere] = useState<Draft | null>(() => draftFor(userId, date));
  function setDraft(next: Draft | null) {
    keepDraft(userId, date, next);
    setDraftHere(next);
  }
  // On a phone a new card opens below everything else, so bring it into view once it is there.
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const showTheEnd = useRef(false);
  function startDraft(next: Draft) {
    showTheEnd.current = !wide;
    setDraft(next);
  }
  const bringUp = useBringUp(scroller);

  const day = useQuery({
    queryKey: ["day", date],
    queryFn: () => api.day(date),
    // Notes sent from the phone show up here without reloading the page, and so do the assistant's
    // suggestions once it has read the day. Only while this day is the one on screen.
    refetchInterval: (query) =>
      !showing ? false : query.state.data?.session?.status === "running" ? 2000 : stillArriving(query.state.data) ? 6000 : 30_000,
  });
  // Read from Immich each time the day is opened, so what was still on its way there earlier shows up too.
  const photos = useQuery({ queryKey: ["photos", date], queryFn: () => api.dayPhotos(date) });
  const events = useQuery({ queryKey: ["events", date], queryFn: () => api.dayEvents(date) });
  const things = useQuery({ queryKey: ["things"], queryFn: api.things });
  // The days still waiting, to offer the next one once this one is done.
  const waitingDays = useQuery({ queryKey: ["days", "open", today()], queryFn: () => api.openDays(today()) });

  function refreshLists() {
    for (const key of ["day", "days", "inbox"]) void client.invalidateQueries({ queryKey: [key] });
  }

  /** The suggestion whose Accept could not be saved, and why. */
  const [notAccepted, setNotAccepted] = useState<{ id: string; message: string } | null>(null);
  const acceptProposal = useMutation({
    // Accepting is saving the suggestion as an entry under the suggestion's own id, so it can be pressed again safely.
    mutationFn: (item: Draft) => api.saveEntry(item.id, toSave(item)),
    onMutate: () => setNotAccepted(null),
    onSuccess: () => {
      for (const key of ["day", "days", "inbox", "log", "things", "thing", "photos", "events"]) void client.invalidateQueries({ queryKey: [key] });
    },
    onError: (error, item) => {
      if (error instanceof ApiError && (error.status === 400 || error.status === 409)) {
        // Something about it needs deciding, like a name that is already in the log. The card to write on asks.
        startDraft(item);
        return;
      }
      setNotAccepted({ id: item.id, message: error.message });
    },
  });
  const changeProposal = useMutation({
    mutationFn: (change: { id: string; status: "open" | "rejected" }) => api.setProposal(change.id, change.status),
    onSuccess: (data) => client.setQueryData(["day", date], data),
  });

  function accept(proposal: ProposalDTO) {
    const item = draftOfProposal(date, proposal, day.data?.notes ?? []);
    // Not complete as suggested (say, how you were with someone was never answered): finish it on the card.
    if (whatIsMissing(item)) startDraft(item);
    else acceptProposal.mutate(item);
  }

  const setStatus = useMutation({
    // The review covers what was on this page. Anything that reached the server since then comes back as new.
    mutationFn: (status: "open" | "reviewed" | "skipped") =>
      api.setDay(date, status, status === "open" ? undefined : day.data?.asOf),
    onSuccess: (data) => {
      client.setQueryData(["day", date], data);
      void client.invalidateQueries({ queryKey: ["days"] });
    },
  });
  const changeNote = useMutation({
    mutationFn: (change: { id: string; status: "inbox" | "dismissed" }) => api.changeNote(change.id, { status: change.status }),
    onSettled: refreshLists,
  });
  const retryWords = useMutation({
    mutationFn: (mediaIds: string[]) => Promise.all(mediaIds.map((id) => api.retryTranscript(id))),
    onSettled: refreshLists,
  });

  function go(to: string) {
    router.replace({ pathname: "/day/[date]", params: { date: to } });
  }

  // Catching up: one tap marks a day with nothing to it and moves on to the next open one.
  const skipOn = useMutation({
    mutationFn: (_to: string) => api.setDay(date, "skipped", day.data?.asOf),
    onSuccess: (data, to) => {
      client.setQueryData(["day", date], data);
      void client.invalidateQueries({ queryKey: ["days"] });
      // Something arrived for this day in the meantime: stay and look at it.
      if (data.status === "skipped") go(to);
    },
  });

  function toggleNote(note: DayNoteDTO) {
    if (!draft) return;
    const inside = draft.notes.some((other) => other.id === note.id);
    setDraft({ ...draft, notes: inside ? draft.notes.filter((other) => other.id !== note.id) : [...draft.notes, note] });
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

  const data = day.data;
  // Normally the entry being edited is in the list and the card opens in its place. A new one, or one
  // that has since been deleted somewhere else, has no place there, so its card goes at the end.
  const draftInList = draft !== null && (data?.entries.some((entry) => entry.id === draft.id) ?? false);
  const waiting = data?.notes.filter((note) => note.status === "inbox").length ?? 0;
  const finished = data?.status === "reviewed" || data?.status === "skipped";
  const now = today();
  const isToday = date === now;
  // Today and yesterday get the full session. Anything older is a catch-up: fewer questions, and on to the next.
  const catchingUp = date < addDays(now, -1);
  const session = data?.session ?? null;
  // A suggestion being changed is on the card you write on, so it is not also shown as a suggestion.
  const suggested = (session?.proposals ?? []).filter((proposal) => proposal.status === "open" && proposal.id !== draft?.id);
  const turnedDown = (session?.proposals ?? []).filter((proposal) => proposal.status === "rejected");
  const wishes = session?.wishes ?? [];
  const undecided = suggested.length + wishes.filter((wish) => wish.status === "open").length;
  // Counted the way the start page counts them: the days before today.
  const earlierOpen = (waitingDays.data?.days ?? []).filter((other) => other < now).length;
  const nextOpen = (waitingDays.data?.days ?? []).filter((other) => other !== date);
  // The newest open day before this one, so a catch-up walks back in time; failing that, any other.
  const next = nextOpen.find((other) => other < date) ?? nextOpen[0] ?? null;

  const connected = [photos.data, events.data].some((source) => source !== undefined && source.state !== "off");
  const stops = photos.data?.stops ?? [];
  const planned = events.data?.events ?? [];
  // The day in the order it went: what you jotted down, between the photos you took and what was in your calendar.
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
    ...(data?.notes ?? []).map((note) => ({
      at: Date.parse(note.capturedAt),
      card: (
        <NoteCard
          key={note.id}
          note={note}
          headers={headers}
          inDraft={draft ? draft.notes.some((other) => other.id === note.id) : null}
          busy={changeNote.isPending || retryWords.isPending}
          onMake={() => startDraft(newDraft(date, note))}
          onToggle={() => toggleNote(note)}
          onStatus={(status) => changeNote.mutate({ id: note.id, status })}
          onRetry={(mediaIds) => retryWords.mutate(mediaIds)}
          theme={theme}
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
  ];
  // What was looked for and is not there. A service that could not be read says so itself.
  const nothingOf = [
    "quick notes",
    ...(photos.data?.state === "ready" ? ["photos"] : []),
    ...(events.data?.state === "ready" ? ["calendar events"] : []),
  ];

  const notes = (
    <View style={styles.column}>
      <Text style={styles.heading}>{connected ? "From this day" : "Notes from this day"}</Text>
      {data && timeline.length === 0 && !photos.isPending && !events.isPending ? (
        <Text style={styles.muted}>No {eitherOf(nothingOf)} from this day.</Text>
      ) : null}
      {timeline.map((item) => item.card)}
      {troubles.map(({ source, problem, label }) =>
        problem ? (
          <View key={label} style={styles.finishedRow}>
            <Text style={styles.smallMuted}>{problem}</Text>
            <TextLink label="Try again" onPress={() => void source.refetch()} disabled={source.isFetching} accessibilityLabel={label} />
          </View>
        ) : null,
      )}
    </View>
  );

  const editor =
    draft && things.data ? (
      <EntryEditor
        draft={draft}
        onChange={setDraft}
        things={things.data}
        onSaved={() => setDraft(null)}
        onCancel={() => setDraft(null)}
        onDeleted={() => setDraft(null)}
        onGrow={bringUp}
      />
    ) : draft ? (
      <ActivityIndicator color={theme.muted} />
    ) : null;

  const finish = data ? (
    <View style={styles.finish}>
      {setStatus.error ? <Text style={styles.problem}>{setStatus.error.message}</Text> : null}
      {finished ? (
        <>
          <View style={styles.finishedRow}>
            <Text style={styles.muted}>
              {data.status === "reviewed" ? "You reviewed this day." : "Marked as a day with nothing notable."}
            </Text>
            <TextLink label="Open it again" onPress={() => setStatus.mutate("open")} disabled={setStatus.isPending} />
          </View>
          {next ? (
            <BigButton label={`Next open day: ${formatDay(next, "short")}`} onPress={() => go(next)} quiet />
          ) : waitingDays.data && waitingDays.data.since ? (
            <Text style={styles.muted}>You are all caught up.</Text>
          ) : null}
        </>
      ) : (
        <>
          {waiting > 0 ? (
            <Text style={styles.muted}>
              {plural(waiting, "note is", "notes are")} not used yet. You can still finish: {waiting === 1 ? "it stays" : "they stay"} in
              your inbox.
            </Text>
          ) : null}
          {undecided > 0 ? (
            <Text style={styles.muted}>
              {plural(undecided, "suggestion is", "suggestions are")} not accepted. Finishing leaves {undecided === 1 ? "it" : "them"} out of your log.
            </Text>
          ) : null}
          <BigButton label="Done with this day" onPress={() => setStatus.mutate("reviewed")} busy={setStatus.isPending} />
          {data.entries.length === 0 ? (
            <BigButton label="Nothing notable happened" onPress={() => setStatus.mutate("skipped")} disabled={setStatus.isPending} quiet />
          ) : null}
        </>
      )}
    </View>
  ) : null;

  // The card being written keeps one key wherever it sits, so it stays the same card (with its open
  // question or half-typed name) when the list under it changes.
  const cards = (data?.entries ?? []).map((entry) =>
    draft?.id === entry.id ? (
      <View key="card">{editor}</View>
    ) : (
      <EntryCard key={entry.id} entry={entry} onDay onEdit={draft ? undefined : () => setDraft(draftOf(entry))} />
    ),
  );
  if (draft && !draftInList) cards.push(<View key="card">{editor}</View>);

  const assisted = data ? (
    <>
      <Narration
        date={date}
        userId={userId}
        day={data}
        compact={catchingUp}
        busy={draft !== null || acceptProposal.isPending}
        // A recording belongs to the day it is made on, so talking is offered for today, on the phone.
        onTalk={Platform.OS !== "web" && isToday ? () => router.push({ pathname: "/capture", params: { kind: "voice" } }) : undefined}
      />
      {session?.status === "done" ? <Questions date={date} session={session} /> : null}
      {suggested.length > 0 || turnedDown.length > 0 ? (
        <View style={styles.column}>
          <Text style={styles.heading}>Suggestions</Text>
          {changeProposal.error ? <Text style={styles.problem}>{changeProposal.error.message}</Text> : null}
          {suggested.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              proposal={proposal}
              problem={notAccepted?.id === proposal.id ? notAccepted.message : null}
              busy={(acceptProposal.isPending && acceptProposal.variables?.id === proposal.id) || changeProposal.isPending}
              canAccept={draft === null && !acceptProposal.isPending}
              onAccept={() => accept(proposal)}
              onEdit={() => startDraft(draftOfProposal(date, proposal, data.notes))}
              onReject={() => changeProposal.mutate({ id: proposal.id, status: "rejected" })}
            />
          ))}
          {turnedDown.map((proposal) => (
            <View key={proposal.id} style={styles.finishedRow}>
              <Text style={styles.smallMuted}>Turned down: {proposal.title ?? "a suggestion"}</Text>
              <TextLink
                label="Put back"
                onPress={() => changeProposal.mutate({ id: proposal.id, status: "open" })}
                disabled={changeProposal.isPending}
                accessibilityLabel={`Put back the suggestion ${proposal.title ?? ""}`}
              />
            </View>
          ))}
        </View>
      ) : null}
      <Wishes date={date} wishes={wishes} />
    </>
  ) : null;

  const entries = (
    <View style={styles.column}>
      <Text style={styles.heading}>What happened</Text>
      {data && data.entries.length === 0 && !draft ? <Text style={styles.muted}>Nothing logged for this day yet.</Text> : null}
      {cards}
      {!draft ? <BigButton label="New entry" onPress={() => startDraft(newDraft(date))} quiet /> : null}
      {data && !draft ? <TickOffers date={date} offers={data.ticks} /> : null}
      {data && !draft ? <RankOffers key={date} offers={data.ranks} /> : null}
      {/* Finishing the day waits until the entry being written is saved or cancelled. */}
      {!draft ? finish : null}
    </View>
  );

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scroller}
        style={styles.screen}
        contentContainerStyle={[styles.content, wide && styles.contentWide]}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          if (!showTheEnd.current) return;
          showTheEnd.current = false;
          scroller.current?.scrollToEnd({ animated: true });
        }}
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
            <TextLink label={`‹ ${formatDay(addDays(date, -1), "short")}`} onPress={() => go(addDays(date, -1))} disabled={draft !== null} />
            {isToday ? null : <TextLink label="Today" onPress={() => go(today())} disabled={draft !== null} />}
            <TextLink label={`${formatDay(addDays(date, 1), "short")} ›`} onPress={() => go(addDays(date, 1))} disabled={draft !== null} />
          </View>
        </View>

        {day.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
        {day.error ? (
          <View style={styles.banner}>
            <Text style={styles.problem}>{day.error.message}</Text>
            <TextLink label="Try again" onPress={() => void day.refetch()} />
          </View>
        ) : null}

        {data?.status === "reopened" ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>
              Something new arrived after you reviewed this day. It is marked New below. Your entries are as you left them.
            </Text>
          </View>
        ) : null}

        {data && catchingUp && next && !finished && !draft && data.entries.length === 0 ? (
          <View style={styles.banner}>
            <Text style={styles.bannerText}>
              {earlierOpen > 0 ? `Catching up: ${plural(earlierOpen, "earlier day is", "earlier days are")} open. ` : "This day has passed. "}
              Tell {earlierOpen > 0 ? "this one" : "it"} briefly below, or move on.
            </Text>
            {skipOn.error ? <Text style={styles.problem}>{skipOn.error.message}</Text> : null}
            <TextLink
              label="Nothing notable, next day ›"
              onPress={() => skipOn.mutate(next)}
              disabled={skipOn.isPending || setStatus.isPending}
              accessibilityLabel={`Nothing notable happened on this day. Go to ${formatDay(next)}`}
            />
          </View>
        ) : null}

        {data ? (
          wide ? (
            <View style={styles.columns}>
              <View style={styles.notesSide}>{notes}</View>
              <View style={styles.entriesSide}>
                {assisted}
                {entries}
              </View>
            </View>
          ) : (
            <>
              {notes}
              {assisted}
              {entries}
            </>
          )
        ) : null}

      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** One quick note on the day, with what can be done with it. */
function NoteCard(props: {
  note: DayNoteDTO;
  headers: Record<string, string> | null;
  /** Null when no entry is being written. Otherwise whether this note is part of it. */
  inDraft: boolean | null;
  busy: boolean;
  onMake: () => void;
  onToggle: () => void;
  onStatus: (status: "inbox" | "dismissed") => void;
  onRetry: (mediaIds: string[]) => void;
  theme: Theme;
}) {
  const { note, inDraft } = props;
  const styles = makeStyles(props.theme);
  const dismissed = note.status === "dismissed";
  const failed = note.media.filter((file) => file.transcriptState === "failed").map((file) => file.id);
  const arriving = note.media.some((file) => !file.stored)
    ? "Files still arriving"
    : note.media.some((file) => file.transcriptState === "waiting")
      ? "Words not ready yet"
      : null;

  return (
    <View style={[styles.card, dismissed && styles.dim, inDraft && styles.cardPicked]}>
      <View style={styles.row}>
        <Text style={styles.time}>{formatTime(note.capturedAt, note.timezone)}</Text>
        {note.late ? <Text style={styles.badge}>New</Text> : null}
      </View>
      {note.text ? <Text style={styles.text}>{note.text}</Text> : null}
      {note.transcript ? <Text style={styles.transcript}>{note.transcript}</Text> : null}
      <NoteFiles files={serverFiles(note.media, props.headers)} />
      {arriving ? <Text style={styles.smallMuted}>{arriving}</Text> : null}
      {failed.length > 0 ? (
        <View style={styles.row}>
          <Text style={styles.smallMuted}>Could not work out the words.</Text>
          <TextLink label="Try again" onPress={() => props.onRetry(failed)} disabled={props.busy} />
        </View>
      ) : null}
      {note.usedIn.length > 0 ? (
        <Text style={styles.smallMuted}>Used in: {note.usedIn.map((entry) => entry.title ?? "an entry").join(", ")}</Text>
      ) : null}

      <View style={styles.actions}>
        {dismissed ? (
          <>
            <Text style={styles.smallMuted}>Dismissed</Text>
            <TextLink label="Put it back" onPress={() => props.onStatus("inbox")} disabled={props.busy} />
          </>
        ) : inDraft !== null ? (
          <TextLink label={inDraft ? "Take out of the entry" : "Add to the entry"} onPress={props.onToggle} />
        ) : (
          <>
            <TextLink label={note.usedIn.length > 0 ? "Make another entry" : "Make an entry"} onPress={props.onMake} />
            {note.status === "inbox" ? <TextLink label="Dismiss" onPress={() => props.onStatus("dismissed")} disabled={props.busy} /> : null}
          </>
        )}
      </View>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    center: { alignItems: "center", justifyContent: "center", gap: space.md, padding: space.xl },
    content: { width: "100%", maxWidth: 720, alignSelf: "center", padding: space.lg, gap: space.lg },
    contentWide: { maxWidth: 1180 },
    top: { gap: space.sm },
    dayTitle: { color: theme.text, fontSize: 24, fontWeight: "700" },
    nav: { flexDirection: "row", gap: space.xl, flexWrap: "wrap" },
    spinner: { marginVertical: space.xl },
    columns: { flexDirection: "row", alignItems: "flex-start", gap: space.xl },
    notesSide: { flex: 2 },
    entriesSide: { flex: 3, gap: space.lg },
    column: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21, flexShrink: 1 },
    smallMuted: { color: theme.muted, fontSize: 13, lineHeight: 18, flexShrink: 1 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: space.lg,
      gap: space.xs,
    },
    cardPicked: { borderColor: theme.accent, borderWidth: 1.5 },
    dim: { opacity: 0.6 },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md },
    actions: { flexDirection: "row", alignItems: "center", gap: space.xl, marginTop: space.sm, flexWrap: "wrap" },
    time: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    badge: {
      backgroundColor: theme.accent,
      color: theme.onAccent,
      fontSize: 12,
      fontWeight: "700",
      paddingHorizontal: space.sm,
      paddingVertical: 2,
      borderRadius: 999,
      overflow: "hidden",
    },
    text: { color: theme.text, fontSize: 16, lineHeight: 23 },
    transcript: { color: theme.muted, fontSize: 15, lineHeight: 22, fontStyle: "italic" },
    banner: { backgroundColor: theme.chip, borderRadius: 14, padding: space.md, gap: space.sm },
    bannerText: { color: theme.text, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    finish: { gap: space.sm, marginTop: space.lg },
    finishedRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  });
}
