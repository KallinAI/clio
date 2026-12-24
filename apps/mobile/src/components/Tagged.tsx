import { linesOf, type TagDetailDTO, type TaggedDTO, taggedLine, type TagPageDTO } from "@forget-me-not/schema";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { type Facet, groupFacets, hasAll, saysAll, toggled } from "@/lib/facets";
import { formatDate } from "@/lib/format";
import { traitsOf } from "@/lib/tags";
import { space, type Theme, useTheme } from "@/lib/theme";
import { EntryCard } from "./EntryCard";
import { Narrow } from "./Narrow";
import { ThingRows } from "./ThingRow";
import { TextLink } from "./ui";

/** From this many on there is something to narrow down. */
const SEVERAL = 3;
/** How many lines to draw before "Show all". */
const FIRST_LINES = 100;

/**
 * Everything with a tag, for the page of the tag and for a list that fills
 * itself from it. Each entry is one line, with what it says for the details of
 * the tag, and opens in place. One that tells of several presents is a line for
 * each of them.
 */
export function Tagged({ tag }: { tag: TagPageDTO }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<Facet[]>([]);

  const lines = tag.items.flatMap(linesOf).map((item) => ({ item, traits: traitsOf(item), ...taggedLine(item, tag.details) }));
  const several = lines.length >= SEVERAL;
  const fitting = several ? lines.filter(({ item, traits, name, rest }) => hasAll(traits, picked) && saysAll([name, ...rest, item.title, item.body, formatDate(item.date)], typed)) : lines;

  if (lines.length === 0 && tag.things.length === 0) {
    return <Text style={styles.muted}>Nothing has the tag #{tag.name} yet. Whatever gets it is here by itself.</Text>;
  }
  return (
    <>
      {several ? <Narrow typed={typed} onType={setTyped} groups={groupFacets(lines.map(({ traits }) => traits))} picked={picked} onPick={(facet) => setPicked(toggled(picked, facet))} /> : null}
      {fitting.length > 0 ? <TaggedLines items={fitting.map(({ item }) => item)} details={tag.details} /> : lines.length > 0 ? <Text style={styles.muted}>Nothing here fits that.</Text> : null}
      {tag.things.length > 0 && typed.trim() === "" && picked.length === 0 ? <ThingRows things={tag.things} /> : null}
    </>
  );
}

/** Entries with a tag, one line for each thing they tell of. A line opens the whole entry in place. */
export function TaggedLines({ items, details, atFirst = FIRST_LINES }: { items: TaggedDTO[]; details: TagDetailDTO[]; atFirst?: number }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const lines = items.flatMap(linesOf).map((item) => ({ item, key: `${item.id} ${item.values[0]?.set ?? 0}` }));
  const shown = all ? lines : lines.slice(0, atFirst);
  return (
    <>
      <View style={styles.card}>
        {shown.map(({ item, key }, index) => (
          <View key={key} style={index > 0 ? styles.divided : null}>
            <Line item={item} {...taggedLine(item, details)} open={open === key} onPress={() => setOpen(open === key ? null : key)} styles={styles} />
            {open === key ? <Opened id={item.id} theme={theme} /> : null}
          </View>
        ))}
      </View>
      {shown.length < lines.length ? <TextLink label={`Show all ${lines.length}`} onPress={() => setAll(true)} /> : null}
    </>
  );
}

function Line(props: { item: TaggedDTO; name: string; rest: string[]; open: boolean; onPress: () => void; styles: ReturnType<typeof makeStyles> }) {
  const { item, name, rest, open, styles } = props;
  const date = formatDate(item.date);
  return (
    <Pressable
      onPress={props.onPress}
      style={styles.line}
      accessibilityRole="button"
      aria-expanded={open}
      accessibilityLabel={[`${open ? "Close" : "Open"} ${name}`, ...rest, date].join(". ")}
    >
      <View style={styles.words}>
        <Text style={styles.name} numberOfLines={open ? undefined : 2}>
          {name}
        </Text>
        {rest.length > 0 ? <Text style={styles.rest}>{rest.join(" · ")}</Text> : null}
      </View>
      <Text style={styles.date}>{date}</Text>
    </Pressable>
  );
}

/** The whole entry, right under its line. */
function Opened({ id, theme }: { id: string; theme: Theme }) {
  const styles = makeStyles(theme);
  const entry = useQuery({ queryKey: ["log", "entry", id], queryFn: () => api.entry(id) });
  return (
    <View style={styles.opened}>
      {entry.data ? <EntryCard entry={entry.data} /> : entry.error ? <Text style={styles.problem}>{entry.error.message}</Text> : <ActivityIndicator color={theme.muted} />}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: space.lg, paddingVertical: space.xs },
    divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    line: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.md, paddingVertical: space.md },
    words: { flex: 1, gap: 2 },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    rest: { color: theme.text, fontSize: 14, lineHeight: 20 },
    date: { color: theme.muted, fontSize: 13, lineHeight: 20 },
    opened: { paddingBottom: space.md },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
