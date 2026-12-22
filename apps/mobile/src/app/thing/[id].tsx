import type { PersonData, PlaceData, ThingDTO, ThingKind, ThingPageDTO, WorkData } from "@clio/schema";
import { useQuery } from "@tanstack/react-query";
import { Link, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { EntryCard } from "@/components/EntryCard";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { formatBirthday, formatDate, plural, WORK_MEDIUM_WORDS } from "@/lib/format";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useHasBack } from "@/lib/useHasBack";

const KIND_LABELS: Record<ThingKind, string> = { person: "Person", place: "Place", dish: "Dish", work: "Book, film or show" };

/** What "the last time" means for each kind, and what to say when there is none. */
const LAST: Record<ThingKind, { label: string; never: string; times: (count: number) => string }> = {
  person: {
    label: "Last seen in person",
    never: "Not seen in person yet, as far as your log knows.",
    times: (count) => `Seen in person ${plural(count, "time", "times")}`,
  },
  place: {
    label: "Last time here",
    never: "No visits in your log yet.",
    times: (count) => plural(count, "visit", "visits"),
  },
  dish: {
    label: "Last had",
    never: "Not had yet, as far as your log knows.",
    times: (count) => `Had ${plural(count, "time", "times")}`,
  },
  work: {
    label: "Last time",
    never: "Nothing in your log yet.",
    times: (count) => plural(count, "time", "times"),
  },
};

/** The few facts kept about a thing, as short lines. */
function facts(thing: ThingDTO): string[] {
  const lines: (string | null | undefined)[] = [];
  if (thing.aliases.length > 0) lines.push(`Also called ${thing.aliases.join(", ")}`);
  if (thing.kind === "person") {
    const data = thing.data as PersonData;
    lines.push(data.relationship, data.birthday ? `Birthday ${formatBirthday(data.birthday)}` : null, data.notes);
  } else if (thing.kind === "place") {
    const data = thing.data as PlaceData;
    lines.push(data.category, [data.city, data.region, data.country].filter(Boolean).join(", "), data.address);
  } else if (thing.kind === "work") {
    const data = thing.data as WorkData;
    lines.push([WORK_MEDIUM_WORDS[data.medium], data.year].filter(Boolean).join(", "), data.creators?.join(", "));
  } else {
    lines.push((thing.data as { cuisine?: string }).cuisine);
  }
  return lines.filter((line): line is string => Boolean(line));
}

/** A person, place, dish or work: when it last came up, and everything logged about it. */
export default function ThingScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const theme = useTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const hasBack = useHasBack();
  const page = useQuery({ queryKey: ["thing", id], queryFn: () => api.thing(id), enabled: id !== "" });

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={page.isRefetching && !page.isPending} onRefresh={() => void page.refetch()} tintColor={theme.muted} />
      }
    >
      <Stack.Screen options={{ title: page.data?.thing.name ?? "" }} />
      {/* Opened straight from its address there is no back arrow, so offer a way to the start. */}
      {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
      {page.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
      {page.error ? (
        <View style={styles.card}>
          <Text style={styles.problem}>{page.error.message}</Text>
          <TextLink label="Try again" onPress={() => void page.refetch()} />
        </View>
      ) : null}
      {page.data ? <Thing page={page.data} theme={theme} /> : null}
    </ScrollView>
  );
}

function Thing({ page, theme }: { page: ThingPageDTO; theme: Theme }) {
  const styles = makeStyles(theme);
  const { thing, last } = page;
  const words = LAST[thing.kind];

  return (
    <>
      <View style={styles.top}>
        <Text style={styles.kind}>{KIND_LABELS[thing.kind]}</Text>
        <Text style={styles.name}>{thing.name}</Text>
        {thing.place ? (
          <Link href={{ pathname: "/thing/[id]", params: { id: thing.place.id } }} asChild>
            <Pressable accessibilityRole="link">
              <Text style={styles.link}>at {thing.place.name}</Text>
            </Pressable>
          </Link>
        ) : null}
        {facts(thing).map((line) => (
          <Text key={line} style={styles.muted}>
            {line}
          </Text>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>{words.label}</Text>
        {last ? (
          <>
            <Text style={styles.lastDate}>{formatDate(last.date)}</Text>
            {last.title ? <Text style={styles.body}>{last.title}</Text> : null}
            <Text style={styles.muted}>{words.times(page.times)}</Text>
          </>
        ) : (
          <Text style={styles.body}>{words.never}</Text>
        )}
      </View>

      {page.dishes.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.heading}>Dishes here</Text>
          <View style={styles.chips}>
            {page.dishes.map((dish) => (
              <Link key={dish.id} href={{ pathname: "/thing/[id]", params: { id: dish.id } }} asChild>
                <Pressable accessibilityRole="link">
                  <Text style={styles.chip}>{dish.name}</Text>
                </Pressable>
              </Link>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={styles.heading}>In your log</Text>
        {page.entries.length === 0 ? <Text style={styles.muted}>Nothing yet.</Text> : null}
        {page.entries.map((entry) => (
          <EntryCard key={entry.id} entry={entry} />
        ))}
      </View>
    </>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    spinner: { marginVertical: space.xl },
    top: { gap: space.xs },
    kind: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    name: { color: theme.text, fontSize: 28, fontWeight: "700" },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: space.lg,
      gap: space.xs,
    },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    lastDate: { color: theme.text, fontSize: 22, fontWeight: "700" },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    chip: {
      backgroundColor: theme.chip,
      color: theme.text,
      fontSize: 14,
      paddingHorizontal: space.md,
      paddingVertical: space.sm,
      borderRadius: 999,
      overflow: "hidden",
    },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
