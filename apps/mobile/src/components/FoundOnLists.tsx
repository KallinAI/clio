import type { FoundOnList, FromLists } from "@clio/schema";
import { Link } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { dateOf, formatDate } from "@/lib/format";
import { aboutItem } from "@/lib/lists";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Cover } from "./Cover";
import { TextLink } from "./ui";

const FIRST_FOUND = 10;

/** What an answer found on your lists, under the name of each. A name opens its page, and a list's name the list. */
export function FoundOnLists({ from }: { from: FromLists }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [all, setAll] = useState(false);
  const shown = all ? from.found : from.found.slice(0, FIRST_FOUND);
  const covers = from.found.some(({ item }) => item.thing.cover);

  /** When it got there or was ticked off, if that is what the question is about, and otherwise only that it is done. */
  const dated = ({ item }: FoundOnList) =>
    item.done ? `Ticked off ${formatDate(item.done.date)}` : from.after === "when" ? `Put there ${formatDate(dateOf(item.addedAt))}` : null;

  return (
    <View style={styles.all}>
      {from.lists.map((list) => {
        const found = shown.filter(({ listId }) => listId === list.id);
        if (found.length === 0) return null;
        return (
          <View key={list.id} style={styles.list}>
            <Link href={{ pathname: "/list/[id]", params: { id: list.id } }} style={styles.heading} accessibilityLabel={`Open the list ${list.name}`}>
              {list.name} ›
            </Link>
            <View style={styles.card}>
              {found.map((one, index) => {
                const { item, rank } = one;
                const lines = [aboutItem(item), item.suggestedBy ? `Suggested by ${item.suggestedBy.name}` : null, dated(one)].filter(Boolean);
                // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
                const style = index > 0 ? styles.rowDivided : styles.row;
                const shows = (
                  <>
                    {rank === null ? null : <Text style={styles.rank}>{rank}</Text>}
                    {covers && item.line === null && item.thing.kind === "work" ? <Cover cover={item.thing.cover} width={40} /> : null}
                    <View style={styles.words}>
                      <Text style={styles.name}>{item.thing.name}</Text>
                      {lines.length > 0 ? <Text style={styles.muted}>{lines.join(" · ")}</Text> : null}
                      {item.note ? <Text style={styles.note}>{item.note}</Text> : null}
                    </View>
                  </>
                );
                // Plain words have no page to open.
                if (item.line !== null) return <View key={item.id} style={style}>{shows}</View>;
                return (
                  <Link key={item.id} href={{ pathname: "/thing/[id]", params: { id: item.thing.id } }} asChild>
                    <Pressable
                      style={style}
                      accessibilityRole="link"
                      accessibilityLabel={`Open ${item.thing.name}. ${[rank === null ? null : `Number ${rank}`, ...lines].filter(Boolean).join(". ")}`}
                    >
                      {shows}
                    </Pressable>
                  </Link>
                );
              })}
            </View>
          </View>
        );
      })}
      {shown.length < from.found.length ? <TextLink label={`Show all ${from.found.length}`} onPress={() => setAll(true)} /> : null}
      {all && from.total > from.found.length ? <Text style={styles.muted}>And {from.total - from.found.length} more on the lists themselves.</Text> : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  const row = { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md } as const;
  return StyleSheet.create({
    all: { gap: space.lg },
    list: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700", alignSelf: "flex-start" },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: space.lg, paddingVertical: space.xs },
    row,
    rowDivided: { ...row, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    rank: { color: theme.muted, fontSize: 16, fontWeight: "700", minWidth: 22, textAlign: "center", fontVariant: ["tabular-nums"] },
    words: { flex: 1, gap: 2 },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    note: { color: theme.text, fontSize: 15, lineHeight: 21 },
  });
}
