import { addDays, daysInWords } from "@clio/schema";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { today } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { TRIPS } from "@/lib/trips";
import { useSessionHeaders } from "@/lib/useSessionHeaders";
import { photoSource } from "./Photos";

/** How long after a trip the start page asks about it. */
const RECENT_DAYS = 14;

/** The way to a trip you came back from not long ago. Nothing when there is none. */
export function RecentTrip() {
  const styles = makeStyles(useTheme());
  const headers = useSessionHeaders();
  const now = today();
  const trip = useQuery({ queryKey: [...TRIPS, now], queryFn: () => api.trips({ today: now, since: addDays(now, -RECENT_DAYS) }) }).data?.[0];
  if (!trip) return null;
  const [photo] = trip.photos;
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Back from a trip?</Text>
      <Link href="/trips" asChild>
        <Pressable style={styles.card} accessibilityRole="link" accessibilityLabel={`Keep your trip together: ${trip.name}, ${daysInWords(trip)}`}>
          {photo && headers ? <Image source={photoSource(photo.id, "small", headers)} style={styles.photo} contentFit="cover" cachePolicy="disk" recyclingKey={photo.id} /> : null}
          <View style={styles.words}>
            <Text style={styles.name}>{trip.name}</Text>
            <Text style={styles.muted}>{daysInWords(trip)}</Text>
            <Text style={styles.link}>Keep it together ›</Text>
          </View>
        </Pressable>
      </Link>
    </View>
  );
}

/** The way to all the trips Clio found, where tags are and after something came in. Nothing when there are none. */
export function TripsFound() {
  const styles = makeStyles(useTheme());
  const count = useQuery({ queryKey: TRIPS, queryFn: () => api.trips({ today: today() }) }).data?.length ?? 0;
  if (count === 0) return null;
  return (
    <Link href="/trips" asChild>
      <Pressable style={styles.found} accessibilityRole="link">
        <Text style={styles.text}>{count === 1 ? "Clio found a trip in your log." : `Clio found ${count} trips in your log.`}</Text>
        <Text style={styles.link}>{count === 1 ? "Put a tag on it ›" : "Put a tag on each ›"}</Text>
      </Pressable>
    </Link>
  );
}

function makeStyles(theme: Theme) {
  const card = { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg } as const;
  return StyleSheet.create({
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700", marginTop: space.sm },
    card: { ...card, flexDirection: "row", alignItems: "center", gap: space.lg },
    found: { ...card, gap: space.xs },
    photo: { width: 84, height: 84, borderRadius: 12, backgroundColor: theme.chip },
    words: { flex: 1, gap: space.xs },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 14 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
  });
}
