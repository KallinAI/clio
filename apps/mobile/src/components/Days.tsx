import { addDays, type DaySummaryDTO } from "@clio/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { queue } from "@/capture/queue";
import { api, UNREACHABLE } from "@/lib/api";
import { formatDay, plural, today } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { refreshEvening } from "@/notify/evening";

/** How many past days the start screen lists, and from how far back. Older ones are found in the log. */
const SHOWN = 6;
const RECENT_DAYS = 30;

const STATUS_WORDS: Record<DaySummaryDTO["status"], string | null> = {
  open: null,
  reviewed: "Reviewed",
  skipped: "Nothing notable",
  reopened: "Something new",
};

function describe(day: DaySummaryDTO): string {
  const parts = [
    day.waiting > 0 ? `${plural(day.waiting, "note", "notes")} waiting` : null,
    day.entries > 0 ? plural(day.entries, "entry", "entries") : null,
  ].filter(Boolean);
  if (parts.length > 0) return parts.join(" · ");
  return day.told ? "Written about, no entries yet" : "Nothing yet";
}

/** Today and the recent days that have something, each opening its day to review. */
export function Days() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const days = useQuery({ queryKey: ["days"], queryFn: api.days });

  // When the phone finishes sending something, a day has more in it, and may have been reopened.
  useEffect(
    () =>
      queue.subscribe(() => {
        void client.invalidateQueries({ queryKey: ["days"] });
        void client.invalidateQueries({ queryKey: ["day"] });
      }),
    [client],
  );
  const now = today();
  // The days that still need looking at, counted from the first day the log was used.
  const open = useQuery({ queryKey: ["days", "open", now], queryFn: () => api.openDays(now) });
  const openDays = open.data?.days;
  // The evening reminder says how many days are open, so it follows this list.
  useEffect(() => {
    if (openDays) void refreshEvening(openDays);
  }, [openDays]);
  const earlier = (openDays ?? []).filter((day) => day < now);
  // Catching up starts with the most recent missed day and walks back from there.
  const catchUpFrom = earlier[0];
  // With no connection the start screen already says so once. An empty list of days would only mislead.
  if (days.error && !days.data && days.error.message === UNREACHABLE) return null;
  const listed = days.data ?? [];
  const todays: DaySummaryDTO = listed.find((day) => day.date === now) ?? { date: now, status: "open", notes: 0, waiting: 0, entries: 0, told: false };
  const since = addDays(now, -RECENT_DAYS);
  // An older day is listed only while a note of it still waits.
  const rows = [todays, ...listed.filter((day) => day.date !== now && (day.date >= since || day.waiting > 0)).slice(0, SHOWN)];

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Days</Text>
      {days.error ? <Text style={styles.muted}>{days.error.message}</Text> : null}
      {catchUpFrom ? (
        <Link href={{ pathname: "/day/[date]", params: { date: catchUpFrom } }} asChild>
          <Pressable
            style={styles.openRow}
            accessibilityRole="link"
            accessibilityLabel={`${plural(earlier.length, "earlier day is", "earlier days are")} open. Catch up, starting with ${formatDay(catchUpFrom)}`}
          >
            <Text style={styles.openText}>{plural(earlier.length, "earlier day is", "earlier days are")} open</Text>
            <Text style={styles.openLink}>Catch up ›</Text>
          </Pressable>
        </Link>
      ) : null}
      <View style={styles.card}>
        {rows.map((day, index) => {
          const status = STATUS_WORDS[day.status];
          return (
            <Link key={day.date} href={{ pathname: "/day/[date]", params: { date: day.date } }} asChild>
              <Pressable
                // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
                style={index > 0 ? styles.rowDivided : styles.row}
                accessibilityRole="link"
                accessibilityLabel={`${day.date === now ? "Today" : formatDay(day.date)}. ${describe(day)}${status ? `. ${status}` : ""}`}
              >
                <View style={styles.grow}>
                  <Text style={styles.date}>{day.date === now ? `Today · ${formatDay(day.date, "short")}` : formatDay(day.date, "short")}</Text>
                  <Text style={styles.muted}>{describe(day)}</Text>
                </View>
                {status ? <Text style={[styles.status, day.status === "reopened" && styles.statusNew]}>{status}</Text> : null}
              </Pressable>
            </Link>
          );
        })}
      </View>
    </View>
  );
}

function makeStyles(theme: Theme) {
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
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.md },
    rowDivided: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: space.md,
      paddingVertical: space.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: theme.border,
    },
    grow: { flex: 1, gap: 2 },
    date: { color: theme.text, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    status: {
      backgroundColor: theme.chip,
      color: theme.muted,
      fontSize: 13,
      paddingHorizontal: space.md,
      paddingVertical: space.xs,
      borderRadius: 999,
      overflow: "hidden",
    },
    statusNew: { backgroundColor: theme.accent, color: theme.onAccent, fontWeight: "600" },
    openRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: space.md,
      backgroundColor: theme.chip,
      borderRadius: 14,
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
    },
    openText: { color: theme.text, fontSize: 15, fontWeight: "600", flexShrink: 1 },
    openLink: { color: theme.accent, fontSize: 15, fontWeight: "600" },
  });
}
