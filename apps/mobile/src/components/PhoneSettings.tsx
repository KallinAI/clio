import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { space, type Theme, useTheme } from "@/lib/theme";
import { usePhoneSetting } from "@/lib/usePhoneSetting";
import { birthdaySetting, birthdaysAvailable, setBirthdays } from "@/notify/birthdays";
import { EVENING_HOURS, eveningAvailable, eveningSetting, hourLabel, setEvening } from "@/notify/evening";
import { quickAddAvailable, quickAddSetting, setQuickAdd } from "@/notify/quickAdd";
import { Chip, TextLink } from "./ui";

/** What the phone does by itself, each switched on and off here. Nothing in a browser. */
export function PhoneSettings() {
  return (
    <>
      {eveningAvailable ? <Evening /> : null}
      {birthdaysAvailable ? <Birthdays /> : null}
      {quickAddAvailable ? <QuickAdd /> : null}
    </>
  );
}

/** Whether the phone reminds you of birthdays and holidays. The start page offers it too, when there is one coming up. */
export const useBirthdayReminder = () => usePhoneSetting("birthdays", birthdaySetting, setBirthdays);

function Evening() {
  const styles = makeStyles(useTheme());
  const { value, change, busy, problem } = usePhoneSetting("evening", eveningSetting, setEvening);
  return (
    <Setting
      title="Evening reminder"
      what="Remind me in the evening to add to the day, and say when Clio has questions."
      called="the evening reminder"
      on={value?.on ?? false}
      busy={busy}
      problem={problem}
      onToggle={() => value && change({ ...value, on: !value.on })}
    >
      {value?.on ? (
        <View style={styles.hours}>
          {EVENING_HOURS.map((hour) => (
            <Chip
              key={hour}
              label={hourLabel(hour)}
              selected={value.hour === hour}
              onPress={() => {
                if (!busy && value.hour !== hour) change({ on: true, hour });
              }}
              accessibilityLabel={`Remind me at ${hourLabel(hour)}`}
            />
          ))}
        </View>
      ) : null}
    </Setting>
  );
}

function Birthdays() {
  const { value, change, busy, problem } = useBirthdayReminder();
  return (
    <Setting
      title="Birthdays and holidays"
      what="Remind me a week before a birthday and on the day, and a week before a holiday, with what I did on the last one. Clio goes by your log: it knows a birthday once it is on someone's page or in a note."
      called="the reminder of birthdays and holidays"
      on={value ?? false}
      busy={busy}
      problem={problem}
      onToggle={() => change(!value)}
    />
  );
}

function QuickAdd() {
  const { value, change, busy, problem } = usePhoneSetting("quick add", quickAddSetting, setQuickAdd);
  return (
    <Setting
      title="Quick add"
      what="Keep Note, Photo and Voice buttons in your notifications."
      called="the quick-add notification"
      on={value ?? false}
      busy={busy}
      problem={problem}
      onToggle={() => change(!value)}
    />
  );
}

function Setting(props: { title: string; what: string; called: string; on: boolean; busy: boolean; problem: string | null; onToggle: () => void; children?: ReactNode }) {
  const styles = makeStyles(useTheme());
  const turn = props.on ? "Turn off" : "Turn on";
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{props.title}</Text>
      <View style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.what}>{props.what}</Text>
          <TextLink label={turn} onPress={props.onToggle} disabled={props.busy} accessibilityLabel={`${turn} ${props.called}`} />
        </View>
        {props.children}
        {props.problem ? <Text style={styles.problem}>{props.problem}</Text> : null}
      </View>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700", marginTop: space.sm },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.xs },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md },
    what: { flex: 1, color: theme.text, fontSize: 15, lineHeight: 22 },
    hours: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.sm },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
