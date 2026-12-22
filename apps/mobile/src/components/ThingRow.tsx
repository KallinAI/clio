import type { ThingHit, ThingKind } from "@clio/schema";
import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatDate, plural, REACTION_WORDS } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Cover } from "./Cover";

/** What "the last time" is called for each kind, and what to say when there was none. */
const LAST: Record<ThingKind, { on: (date: string) => string; never: string }> = {
  person: { on: (date) => `Last seen in person ${date}`, never: "Not seen in person yet" },
  place: { on: (date) => `Last there ${date}`, never: "No visits yet" },
  dish: { on: (date) => `Last had ${date}`, never: "Not had yet" },
  work: { on: (date) => `Last time ${date}`, never: "Only mentioned" },
};

function describe(thing: ThingHit): string {
  const words = LAST[thing.kind];
  if (!thing.last) return words.never;
  return [
    words.on(formatDate(thing.last.date)),
    thing.times > 1 ? plural(thing.times, "time", "times") : null,
    thing.reaction ? REACTION_WORDS[thing.reaction] : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Among the entries of an answer, "the last time" can as well be a call, so the line only says when and how often. */
function describeAmong(thing: ThingHit): string {
  const date = thing.last ? formatDate(thing.last.date) : null;
  return [thing.times > 1 ? `${thing.times} times, last ${date}` : date, thing.reaction ? REACTION_WORDS[thing.reaction] : null].filter(Boolean).join(" · ");
}

/**
 * People, places, dishes or works, each with the last time it came up. Every
 * line opens its own page. `among` is for those of an answer, whose times are
 * only the ones that were asked about.
 */
export function ThingRows({ things, showPlace = true, among = false }: { things: ThingHit[]; showPlace?: boolean; among?: boolean }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const line = among ? describeAmong : describe;
  // As soon as one of them has a cover, every book and show gets a place for one.
  const covers = things.some((thing) => thing.cover);
  return (
    <View style={styles.card}>
      {things.map((thing, index) => (
        <Link key={thing.id} href={{ pathname: "/thing/[id]", params: { id: thing.id } }} asChild>
          <Pressable
            // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
            style={index > 0 ? styles.rowDivided : styles.row}
            accessibilityRole="link"
            accessibilityLabel={`Open ${thing.name}. ${line(thing)}`}
          >
            {covers && thing.kind === "work" ? <Cover cover={thing.cover} width={40} /> : null}
            <View style={styles.words}>
              <Text style={styles.name}>
                {thing.name}
                {showPlace && thing.place ? <Text style={styles.muted}> at {thing.place.name}</Text> : null}
              </Text>
              <Text style={styles.muted}>{line(thing)}</Text>
            </View>
          </Pressable>
        </Link>
      ))}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      paddingHorizontal: space.lg,
      paddingVertical: space.xs,
    },
    row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md },
    rowDivided: {
      flexDirection: "row",
      alignItems: "center",
      gap: space.md,
      paddingVertical: space.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    words: { flex: 1, gap: 2 },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14, fontWeight: "400", lineHeight: 20 },
  });
}
