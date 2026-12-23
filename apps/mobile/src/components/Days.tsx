import { addDays, type DaySummaryDTO } from "@clio/schema";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api, UNREACHABLE } from "@/lib/api";
import { formatDay, plural, readDay, today } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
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
  const rows = [now, ...listed.map(({ date }) => date).filter((date) => date !== now && date >= since).slice(0, SHOWN)];

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Days</Text>
      {days.error ? <Text style={styles.muted}>{days.error.message}</Text> : null}
      <View style={styles.card}>
        {rows.map((date, index) => {
          const about = describe(listed.find((day) => day.date === date));
          return (
            <Link key={date} href={{ pathname: "/day/[date]", params: { date } }} asChild>
              <Pressable
                // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
                style={index > 0 ? styles.rowDivided : styles.row}
                accessibilityRole="link"
                accessibilityLabel={`${date === now ? "Today" : formatDay(date)}. ${about}`}
              >
                <Text style={styles.date}>{date === now ? `Today · ${formatDay(date, "short")}` : formatDay(date, "short")}</Text>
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
  const row = { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.md } as const;
  return StyleSheet.create({
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700", marginTop: space.sm },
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
    another: { gap: space.sm, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    actions: { flexDirection: "row", gap: space.xl },
    date: { color: theme.text, fontSize: 16, fontWeight: "600", flexShrink: 1 },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
  });
}
