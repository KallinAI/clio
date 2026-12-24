import type { TripAnswer, TripDTO } from "@forget-me-not/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { AnsweredTripCard, TripCard } from "@/components/TripCard";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { plural, today } from "@/lib/format";
import { refreshLog } from "@/lib/refresh";
import { typedTags } from "@/lib/tags";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { type AnsweredTrip, belongingTo, isSameTrip, takenBack, type TripChoice, TRIPS } from "@/lib/trips";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useButtonInSight } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";

/** How many to look at in one go. */
const AT_ONCE = 10;

interface Saying {
  trip: TripDTO;
  answer: TripAnswer;
}

/** The trips that were found in your log, the last one first: each to put a tag on, or to say that it was none. */
export default function TripsScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const headerHeight = useHeaderHeight();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const sight = useButtonInSight(scroller);
  const client = useQueryClient();
  const found = useQuery({ queryKey: TRIPS, queryFn: () => api.trips({ today: today() }) });

  /** What you changed about some of them, by their first day. */
  const [choices, setChoices] = useState<Record<string, TripChoice>>({});
  /** What you said on this page. It stays in its place, to take it back. */
  const [answered, setAnswered] = useState<AnsweredTrip[]>([]);
  const [most, setMost] = useState(AT_ONCE);
  /** The one that is given another name, by its first day. */
  const [naming, setNaming] = useState<string | null>(null);

  const say = useMutation({
    mutationFn: (all: Saying[]) => api.answerTrips({ answers: all.map(({ answer }) => answer) }),
    onSuccess: ({ answers }, all) => {
      const its = all.flatMap(({ trip, answer }, at): AnsweredTrip[] => {
        const kept = answers[at];
        return kept ? [{ trip, tag: kept.tag, count: answer.entries?.length ?? 0, changed: kept.changed }] : [];
      });
      setAnswered((before) => [...before, ...its]);
      // Or the keyboard would come up again with the one you take back.
      setNaming(null);
      void refreshLog(client);
    },
  });
  const undo = useMutation({
    mutationFn: (one: AnsweredTrip) => api.answerTrips({ answers: [takenBack(one)] }),
    onSuccess: async (_, one) => {
      // Offered again before what stands in its place goes.
      await client.invalidateQueries({ queryKey: TRIPS });
      setAnswered((before) => before.filter((other) => other !== one));
      void refreshLog(client);
    },
  });

  const open = (found.data ?? []).filter((trip) => !answered.some((one) => isSameTrip(one.trip, trip)));
  const now = open.slice(0, most);
  const rows = [...now.map((trip) => ({ trip, said: undefined })), ...answered.map((said) => ({ trip: said.trip, said }))].sort((one, other) => (one.trip.from < other.trip.from ? 1 : -1));

  const choiceFor = (trip: TripDTO): TripChoice => choices[trip.from] ?? { name: trip.name, without: [] };
  const putting = (trip: TripDTO, tag: string): Saying => ({ trip, answer: { from: trip.from, to: trip.to, tag, entries: belongingTo(trip, choiceFor(trip)), on: true } });
  /** All on the page that have a name and something to put it on. */
  const ready = now.flatMap((trip) => {
    const [tag, another] = typedTags(choiceFor(trip).name);
    return tag && !another && belongingTo(trip, choiceFor(trip)).length > 0 ? [putting(trip, tag)] : [];
  });
  const isSaying = (trip: TripDTO) => say.variables?.some((one) => isSameTrip(one.trip, trip)) ?? false;
  const manyFailed = say.isError && (say.variables?.length ?? 0) > 1;

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scroller}
        {...sight.page}
        style={styles.screen}
        contentContainerStyle={[styles.content, end]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={found.isRefetching && !found.isPending && !say.isPending} onRefresh={() => void found.refetch()} tintColor={theme.muted} />}
      >
        {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
        {rows.length > 0 ? <Text style={styles.body}>Days away from home, going by what is in your log. A tag keeps all of a trip together, to look at later or to share.</Text> : null}
        {found.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
        {found.error ? (
          <View style={styles.section}>
            <Text style={styles.problem}>{found.error.message}</Text>
            <TextLink label="Try again" onPress={() => void found.refetch()} />
          </View>
        ) : null}
        {rows.map(({ trip, said }) =>
          said ? (
            <AnsweredTripCard key={trip.from} answered={said} busy={undo.isPending} problem={undo.variables === said ? (undo.error?.message ?? null) : null} onUndo={() => undo.mutate(said)} />
          ) : (
            <TripCard
              key={trip.from}
              trip={trip}
              choice={choiceFor(trip)}
              busy={say.isPending && isSaying(trip)}
              problem={say.isError && !manyFailed && isSaying(trip) ? say.error.message : null}
              naming={naming === trip.from ? sight : null}
              onName={() => setNaming(trip.from)}
              onChange={(choice) => setChoices({ ...choices, [trip.from]: choice })}
              onPut={(tag) => say.mutate([putting(trip, tag)])}
              onNone={() => say.mutate([{ trip, answer: { from: trip.from, to: trip.to, on: true } }])}
            />
          ),
        )}
        {found.data && open.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.body}>{answered.length > 0 ? "That was all of them." : "No trips to put together right now. They are found by the towns in your log: from what you write, from your photos, or from Google Timeline."}</Text>
            <Link href="/log" style={styles.link}>
              Pick entries for a trip yourself ›
            </Link>
          </View>
        ) : null}
        {ready.length > 1 ? (
          <View style={styles.section}>
            <BigButton label={`Put their tags on all ${ready.length}`} onPress={() => say.mutate(ready)} busy={say.isPending && (say.variables?.length ?? 0) > 1} disabled={say.isPending} quiet />
            {manyFailed ? <Text style={styles.problem}>{say.error?.message}</Text> : null}
          </View>
        ) : null}
        {open.length > now.length ? (
          <View style={styles.section}>
            <Text style={styles.muted}>{plural(open.length - now.length, "earlier one", "earlier ones")} after these.</Text>
            <TextLink label="Show more" onPress={() => setMost(most + AT_ONCE)} accessibilityLabel="Show earlier trips" />
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    spinner: { marginVertical: space.xl },
    section: { gap: space.sm },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
