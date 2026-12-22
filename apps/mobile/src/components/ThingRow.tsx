import type { ThingHit, ThingKind } from "@clio/schema";
import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatDate, plural, REACTION_WORDS } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";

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

/** People, places, dishes or works, each with the last time it came up. Every line opens its own page. */
export function ThingRows({ things, showPlace = true }: { things: ThingHit[]; showPlace?: boolean }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  return (
    <View style={styles.card}>
      {things.map((thing, index) => (
        <Link key={thing.id} href={{ pathname: "/thing/[id]", params: { id: thing.id } }} asChild>
          <Pressable
            // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
            style={index > 0 ? styles.rowDivided : styles.row}
            accessibilityRole="link"
            accessibilityLabel={`Open ${thing.name}. ${describe(thing)}`}
          >
            <Text style={styles.name}>
              {thing.name}
              {showPlace && thing.place ? <Text style={styles.muted}> at {thing.place.name}</Text> : null}
            </Text>
            <Text style={styles.muted}>{describe(thing)}</Text>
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
    row: { gap: 2, paddingVertical: space.md },
    rowDivided: { gap: 2, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14, fontWeight: "400", lineHeight: 20 },
  });
}
