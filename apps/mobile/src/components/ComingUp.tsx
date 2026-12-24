import { comingBirthdays } from "@clio/schema";
import { useQuery } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { formatDay, inDays, today } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { birthdaysAvailable, refreshBirthdays } from "@/notify/birthdays";
import { useBirthdayReminder } from "./PhoneSettings";
import { TextLink } from "./ui";

/** From so many days ahead a birthday is shown. */
const DAYS_AHEAD = 14;

/** Birthdays in the next two weeks, each the way to the page of whose it is. Nothing when there are none. */
export function ComingUp() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const people = useQuery({ queryKey: ["log", "birthdays"], queryFn: api.birthdays }).data;
  const reminder = useBirthdayReminder();
  // The phone's own reminders follow what is known here.
  useEffect(() => {
    if (people) void refreshBirthdays(people);
  }, [people]);

  const coming = comingBirthdays(people ?? [], today(), DAYS_AHEAD);
  if (coming.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Coming up</Text>
      <View style={styles.card}>
        {coming.map(({ id, name, date, away, turns }, index) => {
          const about = [turns === null ? null : `Turns ${turns}`, formatDay(date, "no-year")].filter(Boolean).join(" · ");
          return (
            <Link key={id} href={{ pathname: "/thing/[id]", params: { id } }} asChild>
              <Pressable
                // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
                style={index > 0 ? styles.rowDivided : styles.row}
                accessibilityRole="link"
                accessibilityLabel={`${name}'s birthday ${inDays(away)}. ${about}`}
              >
                <View style={styles.words}>
                  <Text style={styles.name}>{name}'s birthday</Text>
                  <Text style={styles.muted}>{about}</Text>
                </View>
                <Text style={away === 0 ? styles.now : styles.muted}>{inDays(away)}</Text>
              </Pressable>
            </Link>
          );
        })}
        {birthdaysAvailable && reminder.value === false ? (
          <View style={styles.rowDivided}>
            <TextLink label="Remind me a week before a birthday" onPress={() => reminder.change(true)} disabled={reminder.busy} />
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
    now: { color: theme.accent, fontSize: 14, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
