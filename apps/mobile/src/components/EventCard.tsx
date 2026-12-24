import type { EventDTO } from "@forget-me-not/schema";
import { StyleSheet, Text, View } from "react-native";
import { eventTime } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { TextLink } from "./ui";

/**
 * Something that was in your calendar. It says what was planned, not what
 * happened, so it is only a suggestion until you make an entry of it.
 */
export function EventCard(props: {
  event: EventDTO;
  /** The day it is shown on. An event can start the evening before. */
  date: string;
  /** Null when no entry is being written. Otherwise whether this event is part of it. */
  inDraft: boolean | null;
  onMake: () => void;
  onToggle: () => void;
}) {
  const { event, inDraft } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  return (
    <View style={[styles.card, inDraft && styles.cardPicked]}>
      <View style={styles.row}>
        <Text style={styles.small}>{eventTime(event, props.date)}</Text>
        <Text style={[styles.small, styles.shrink]} numberOfLines={1}>
          {event.calendar ?? "Calendar"}
        </Text>
      </View>
      <Text style={styles.title}>{event.title}</Text>
      {event.location ? <Text style={styles.location}>{event.location}</Text> : null}
      {event.usedIn.length > 0 ? (
        <Text style={styles.used}>Used in: {event.usedIn.map((entry) => entry.title ?? "an entry").join(", ")}</Text>
      ) : null}
      <View style={styles.actions}>
        {inDraft === null ? (
          <TextLink
            label={event.usedIn.length > 0 ? "Make another entry" : "Make an entry"}
            onPress={props.onMake}
            accessibilityLabel={`Make an entry from ${event.title}`}
          />
        ) : (
          <TextLink label={inDraft ? "Take out of the entry" : "Add to the entry"} onPress={props.onToggle} />
        )}
      </View>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: space.lg,
      gap: space.xs,
    },
    cardPicked: { borderColor: theme.accent, borderWidth: 1.5 },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md },
    small: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    shrink: { flexShrink: 1 },
    title: { color: theme.text, fontSize: 16, fontWeight: "600", lineHeight: 23 },
    location: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    used: { color: theme.muted, fontSize: 13, lineHeight: 18, marginTop: space.xs },
    actions: { flexDirection: "row", alignItems: "center", gap: space.xl, marginTop: space.sm, flexWrap: "wrap" },
  });
}
