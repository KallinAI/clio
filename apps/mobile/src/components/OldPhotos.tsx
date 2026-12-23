import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { formatDay } from "@/lib/format";
import { PHOTO_GROUPS, placedIn, useWrittenHere } from "@/lib/photoGroups";
import { space, type Theme, useTheme } from "@/lib/theme";
import { useSessionHeaders } from "@/lib/useSessionHeaders";
import { photoSource } from "./Photos";

/** The way to your old photos from the start page: the next one to write about. Nothing when there is none, or Immich is not connected. */
export function OldPhotos() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const headers = useSessionHeaders();
  const written = useWrittenHere();
  const queue = useQuery({ queryKey: PHOTO_GROUPS, queryFn: api.photoGroups });
  const next = queue.data?.groups.find(({ id, later }) => !later && !written.includes(id));
  const notYet = queue.data?.state === "idle";
  if (!next && !notYet) return null;

  const where = next ? placedIn(next) : null;
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Old photos</Text>
      <Link href="/photos" asChild>
        <Pressable style={styles.card} accessibilityRole="link" accessibilityLabel={next ? `Write about your photos of ${formatDay(next.date)}` : "Look through your old photos"}>
          {next && headers ? <Image source={photoSource(next.lead, "small", headers)} style={styles.photo} contentFit="cover" cachePolicy="disk" recyclingKey={next.lead} /> : null}
          <View style={styles.words}>
            <Text style={styles.text}>{next ? formatDay(next.date) : "What was that? Go through your old photos a day at a time, and say a few words about the ones you like."}</Text>
            {where ? (
              <Text style={styles.muted} numberOfLines={1}>
                {where}
              </Text>
            ) : null}
            <Text style={styles.link}>{next ? "What do you remember? ›" : "Look at the first ones ›"}</Text>
          </View>
        </Pressable>
      </Link>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700", marginTop: space.sm },
    card: {
      flexDirection: "row",
      alignItems: "center",
      gap: space.lg,
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: space.lg,
    },
    photo: { width: 84, height: 84, borderRadius: 12, backgroundColor: theme.chip },
    words: { flex: 1, gap: space.xs },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 14 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
  });
}
