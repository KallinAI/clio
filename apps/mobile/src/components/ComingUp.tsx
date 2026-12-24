import { comingBirthdays, daysBetween, lastTimeInWords } from "@clio/schema";
import { useQuery } from "@tanstack/react-query";
import { type Href, Link } from "expo-router";
import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { formatDay, inDays, today } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { birthdaysAvailable, refreshBirthdays } from "@/notify/birthdays";
import { useBirthdayReminder } from "./PhoneSettings";
import { TextLink } from "./ui";

/** From so many days ahead something is shown. */
const DAYS_AHEAD = 14;

interface Coming {
  key: string;
  called: string;
  about: string;
  /** What you did on the last one. */
  last: string | null;
  away: number;
  to: Href;
}

/**
 * The birthdays of the next two weeks, each the way to the page of whose it is,
 * and the holidays that your log has something of, each the way to the last one.
 * Nothing when there are none.
 */
export function ComingUp() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const now = today();
  const people = useQuery({ queryKey: ["log", "birthdays"], queryFn: api.birthdays }).data;
  const holidays = useQuery({ queryKey: ["log", "holidays", now], queryFn: () => api.holidays(now) }).data;
  const reminder = useBirthdayReminder();
  // The phone's own reminders follow what is known here.
  useEffect(() => {
    if (people && holidays) void refreshBirthdays(people, holidays);
  }, [people, holidays]);

  const coming: Coming[] = [
    ...comingBirthdays(people ?? [], now, DAYS_AHEAD).map(({ id, name, date, away, turns }) => ({
      key: id,
      called: `${name}'s birthday`,
      about: [turns === null ? null : `Turns ${turns}`, formatDay(date, "no-year")].filter(Boolean).join(" · "),
      last: null,
      away,
      to: { pathname: "/thing/[id]", params: { id } } as const,
    })),
    ...(holidays ?? [])
      .map((holiday) => ({
        key: holiday.name,
        called: holiday.name,
        about: formatDay(holiday.date, "no-year"),
        last: lastTimeInWords(holiday),
        away: daysBetween(now, holiday.date),
        to: { pathname: "/day/[date]", params: { date: holiday.last.date } } as const,
      }))
      .filter(({ away }) => away >= 0 && away <= DAYS_AHEAD),
  ].sort((a, b) => a.away - b.away);
  if (coming.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Coming up</Text>
      <View style={styles.card}>
        {coming.map(({ key, called, about, last, away, to }, index) => (
          <Link key={key} href={to} asChild>
            <Pressable
              // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
              style={index > 0 ? styles.rowDivided : styles.row}
              accessibilityRole="link"
              accessibilityLabel={[`${called} ${inDays(away)}`, about, last].filter(Boolean).join(". ")}
            >
              <View style={styles.words}>
                <Text style={styles.name}>{called}</Text>
                <Text style={styles.muted}>{about}</Text>
                {last === null ? null : <Text style={styles.last}>{last}</Text>}
              </View>
              <Text style={away === 0 ? styles.now : styles.muted}>{inDays(away)}</Text>
            </Pressable>
          </Link>
        ))}
        {birthdaysAvailable && reminder.value === false ? (
          <View style={styles.rowDivided}>
            <TextLink label="Remind me a week ahead" onPress={() => reminder.change(true)} disabled={reminder.busy} />
          </View>
        ) : null}
      </View>
      {reminder.problem ? <Text style={styles.problem}>{reminder.problem}</Text> : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  const row = { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.md } as const;
  return StyleSheet.create({
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700", marginTop: space.sm },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: space.lg, paddingVertical: space.xs },
    row,
    rowDivided: { ...row, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    words: { flex: 1, gap: 2 },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    last: { color: theme.text, fontSize: 14, lineHeight: 20 },
    now: { color: theme.accent, fontSize: 14, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
