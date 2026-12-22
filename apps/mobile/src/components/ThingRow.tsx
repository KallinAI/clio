import type { ThingHit } from "@clio/schema";
import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatDate, lastTime, listed, plural, REACTION_WORDS } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Cover } from "./Cover";

/** The last time something came up, how often, and how you found it: "Last watched Dec 20, 2026 · 2 times · loved it". */
export function describeHit(thing: ThingHit): string {
  const { label, never } = lastTime(thing);
  if (!thing.last) return never;
  return [
    `${label} ${formatDate(thing.last.date)}`,
    thing.times > 1 ? plural(thing.times, "time", "times") : null,
    thing.reaction ? REACTION_WORDS[thing.reaction] : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The same, with the lists it is on. */
function describe(thing: ThingHit): string {
  const on = thing.lists.map(({ name, done }) => `“${name}”${done ? " (done)" : ""}`);
  return [describeHit(thing), on.length > 0 ? `on ${listed(on)}` : null].filter(Boolean).join(" · ");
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
  const row = { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md } as const;
  return StyleSheet.create({
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      paddingHorizontal: space.lg,
      paddingVertical: space.xs,
    },
    row,
    rowDivided: { ...row, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    words: { flex: 1, gap: 2 },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14, fontWeight: "400", lineHeight: 20 },
  });
}
