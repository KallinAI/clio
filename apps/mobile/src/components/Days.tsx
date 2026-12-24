import { addDays, type DaySummaryDTO } from "@forget-me-not/schema";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api, UNREACHABLE } from "@/lib/api";
import { formatDay, plural, readDay, today } from "@/lib/format";
import { heading, space, type Theme, useTheme } from "@/lib/theme";
import { Field, TextLink } from "./ui";

/** How many past days the start screen lists, and from how far back. Any other is reached by its date, or from the log. */
const SHOWN = 6;
const RECENT_DAYS = 30;

function describe(day: DaySummaryDTO | undefined): string {
  if (day && day.entries > 0) return plural(day.entries, "entry", "entries");
  // "Add Dune to my watch list" is on the list, and no entry.
  return day && day.notes > 0 ? plural(day.notes, "note", "notes") : "Nothing yet";
}

/** Today and the recent days that have something, and a way to any other. */
export function Days() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const days = useQuery({ queryKey: ["days"], queryFn: api.days });
  const now = today();
  // With no connection the start screen already says so once. An empty list of days would only mislead.
  if (days.error && !days.data && days.error.message === UNREACHABLE) return null;
  const listed = days.data ?? [];
  const since = addDays(now, -RECENT_DAYS);
  const week = Array.from({ length: 7 }, (_, day) => addDays(now, day - 6));
  const rows = listed.filter(({ date }) => !week.includes(date) && date >= since).slice(0, SHOWN);

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Days</Text>
      {days.error ? <Text style={styles.muted}>{days.error.message}</Text> : null}
      <View style={styles.card}>
        <View style={styles.week}>
          {week.map(date => {
            const current = date === now;
            const day = listed.find(item => item.date === date);
            return (
              <Link key={date} href={{ pathname: "/day/[date]", params: { date } }} asChild>
                <Pressable style={current ? styles.current : styles.day} accessibilityRole="link"
                  accessibilityLabel={`${current ? "Today" : formatDay(date)}. ${describe(day)}`}>
                  <Text style={[styles.weekday, current && styles.chosen]}>{formatDay(date).slice(0, 1)}</Text>
                  <Text style={[styles.dayNumber, current && styles.chosen]}>{Number(date.slice(-2))}</Text>
                  <View style={[styles.dot, day && { backgroundColor: current ? theme.onAccent : theme.warm }]} />
                </Pressable>
              </Link>
            );
          })}
        </View>
        <Link href={{ pathname: "/day/[date]", params: { date: now } }} asChild>
          <Pressable style={styles.rowDivided} accessibilityRole="link" accessibilityLabel="Read today’s entries">
            <Text style={styles.date}>Today · {formatDay(now, "short")}</Text>
            <Text style={styles.muted}>{describe(listed.find(item => item.date === now))}</Text>
          </Pressable>
        </Link>
        {rows.map(day => {
          const { date } = day;
          const about = describe(day);
          return (
            <Link key={date} href={{ pathname: "/day/[date]", params: { date } }} asChild>
              <Pressable
                // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
                style={styles.rowDivided}
                accessibilityRole="link"
                accessibilityLabel={`${formatDay(date)}. ${about}`}
              >
                <Text style={styles.date}>{formatDay(date, "short")}</Text>
                <Text style={styles.muted}>{about}</Text>
              </Pressable>
            </Link>
          );
        })}
        <AnotherDay styles={styles} />
      </View>
    </View>
  );
}

/** Opens any day by its date, to look at it or to add to it. */
function AnotherDay({ styles }: { styles: ReturnType<typeof makeStyles> }) {
  const router = useRouter();
  const [text, setText] = useState<string | null>(null);
  const [missed, setMissed] = useState(false);
  if (text === null) {
    return (
      <View style={styles.rowDivided}>
        <TextLink label="Another day ›" onPress={() => setText("")} accessibilityLabel="Open another day" />
      </View>
    );
  }
  function open() {
    const date = readDay(text ?? "");
    setMissed(!date);
    if (!date) return;
    setText(null);
    router.push({ pathname: "/day/[date]", params: { date } });
  }
  return (
    <View style={styles.another}>
      <Field
        label="Which day?"
        value={text}
        onChangeText={(words) => {
          setMissed(false);
          setText(words);
        }}
        onSubmitEditing={open}
        placeholder="Dec 12, or 5/14/2019"
        autoFocus
        autoCorrect={false}
        returnKeyType="go"
        maxLength={40}
      />
      {missed ? <Text style={styles.muted}>Write a day up to today, like Dec 12, Dec 12, 2025 or 12/12/2025.</Text> : null}
      <View style={styles.actions}>
        <TextLink label="Open" onPress={open} disabled={text.trim() === ""} accessibilityLabel="Open that day" />
        <TextLink label="Never mind" onPress={() => setText(null)} />
      </View>
    </View>
  );
}

function makeStyles(theme: Theme) {
  const day = { flex: 1, alignItems: "center", justifyContent: "center", gap: 3, paddingTop: 7, paddingBottom: 5, borderRadius: 10 } as const;
  const row = { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.md } as const;
  return StyleSheet.create({
    section: { gap: space.md },
    heading: { ...heading, color: theme.text },
    week: { flexDirection: "row", paddingVertical: space.md },
    day,
    current: { ...day, backgroundColor: theme.accent },
    weekday: { color: theme.muted, fontSize: 11, fontWeight: "600" },
    dayNumber: { fontSize: 16, color: theme.text, fontWeight: "500", fontVariant: ["tabular-nums"] },
    chosen: { color: theme.onAccent },
    dot: { width: 4, height: 4, borderRadius: 2 },
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      paddingHorizontal: space.lg,
      paddingVertical: space.xs,
    },
    rowDivided: { ...row, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    another: { gap: space.sm, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    actions: { flexDirection: "row", gap: space.xl },
    date: { color: theme.text, fontSize: 15, fontWeight: "500", flexShrink: 1 },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
  });
}
