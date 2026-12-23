import { type EntryDTO, type LogAllDTO, MOST_PICKED } from "@clio/schema";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatMonth } from "@/lib/format";
import { byMonth, lineOf, wholeMonths } from "@/lib/picking";
import { space, type Theme, useTheme } from "@/lib/theme";
import { TextLink } from "./ui";

type OnPick = (ids: readonly string[], on: boolean) => void;

/** What the log shows as lines to tick, under the month they are from. A whole month is one tap, and so is all that fits, also what is not on the page yet. */
export function PickEntries({ entries, all, picks, onPick }: { entries: EntryDTO[]; all: LogAllDTO | undefined; picks: ReadonlySet<string>; onPick: OnPick }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const whole = all && wholeMonths(all);
  if (entries.length === 0) return null;
  return (
    <>
      {all?.more ? (
        <Text style={styles.muted}>More than {MOST_PICKED.toLocaleString("en-US")} fit. Narrow them down to pick all of them at once.</Text>
      ) : all && whole && whole.size > 1 ? (
        <AllOf ids={all.entries.map(({ id }) => id)} label={`Pick all ${all.entries.length.toLocaleString("en-US")}`} none="Pick none of these" picks={picks} onPick={onPick} />
      ) : null}
      {byMonth(entries).map(({ month, entries: its }) => (
        <View key={month} style={styles.section}>
          <View style={styles.top}>
            <Text style={styles.heading}>{formatMonth(month)}</Text>
            <AllOf ids={whole?.get(month) ?? []} label="All" none="None" of={formatMonth(month)} picks={picks} onPick={onPick} />
          </View>
          <View style={styles.card}>
            {its.map((entry, index) => (
              <PickLine key={entry.id} {...lineOf(entry)} isIn={picks.has(entry.id)} divided={index > 0} onPress={() => onPick([entry.id], !picks.has(entry.id))} />
            ))}
          </View>
        </View>
      ))}
    </>
  );
}

/** Picks all of some entries, or none of them once all are. */
function AllOf({ ids, label, none, of, picks, onPick }: { ids: readonly string[]; label: string; none: string; of?: string; picks: ReadonlySet<string>; onPick: OnPick }) {
  if (ids.length < 2) return null;
  const areIn = ids.every((id) => picks.has(id));
  return <TextLink label={areIn ? none : label} onPress={() => onPick(ids, !areIn)} accessibilityLabel={of && `Pick ${areIn ? "none" : `all ${ids.length}`} of ${of}`} />;
}

/** An entry to tick, by how it starts and what else tells it from the others. `lines` is how much of its beginning there is room for. */
export function PickLine({ name, rest, isIn, divided, onPress, lines = 2 }: { name: string; rest: string[]; isIn: boolean; divided: boolean; onPress: () => void; lines?: number }) {
  const styles = makeStyles(useTheme());
  return (
    <Pressable onPress={onPress} style={divided ? styles.lineDivided : styles.line} accessibilityRole="checkbox" aria-checked={isIn} accessibilityLabel={[name.slice(0, 120), ...rest].join(". ")}>
      <View style={isIn ? styles.ticked : styles.tick}>{isIn ? <Text style={styles.check}>✓</Text> : null}</View>
      <View style={styles.words}>
        <Text style={styles.name} numberOfLines={lines}>
          {name}
        </Text>
        <Text style={styles.rest} numberOfLines={2}>
          {rest.join(" · ")}
        </Text>
      </View>
    </Pressable>
  );
}

function makeStyles(theme: Theme) {
  const tick = { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: theme.muted, alignItems: "center", justifyContent: "center" } as const;
  const line = { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md } as const;
  return StyleSheet.create({
    section: { gap: space.sm },
    top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: space.lg, paddingVertical: space.xs },
    line,
    lineDivided: { ...line, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    tick,
    ticked: { ...tick, borderColor: theme.accent, backgroundColor: theme.accent },
    check: { color: theme.onAccent, fontSize: 14, fontWeight: "700", lineHeight: 18 },
    words: { flex: 1, gap: 2 },
    name: { color: theme.text, fontSize: 16, lineHeight: 22 },
    rest: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
  });
}
