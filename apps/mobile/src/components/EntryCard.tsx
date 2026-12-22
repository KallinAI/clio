import type { EntryDTO, MediaDTO } from "@clio/schema";
import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { describeLink, formatDate } from "@/lib/format";
import { serverFiles } from "@/lib/noteFiles";
import { space, type Theme, useTheme } from "@/lib/theme";
import { useSessionHeaders } from "@/lib/useSessionHeaders";
import { NoteFiles } from "./NoteFiles";
import { Photos } from "./Photos";
import { TextLink } from "./ui";

/**
 * One entry, read-only. Its people, places and other links open their own
 * pages; its date opens that day.
 *
 * In a list (the default) it shows its date and only the start of a long text.
 * On its own day, pass `onDay`: the date is left out and the text is shown whole.
 * Edit opens the entry by itself, except on its day, which has its own place to
 * change it (`onEdit`). A tag opens the log with only that tag, unless
 * the page has its own idea of it (`onTag`), as the log itself does.
 */
export function EntryCard({
  entry,
  onEdit,
  onTag,
  onDay = false,
}: {
  entry: EntryDTO;
  onEdit?: () => void;
  onTag?: (tag: string) => void;
  onDay?: boolean;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const media = [...entry.sources.notes.flatMap((note) => note.media), ...entry.sources.media];
  const called = `Edit ${entry.title ?? "entry"}`;
  const edit = onEdit ? (
    <TextLink label="Edit" onPress={onEdit} accessibilityLabel={called} />
  ) : onDay ? null : (
    <Link href={{ pathname: "/entry/[id]", params: { id: entry.id } }} asChild>
      <Pressable hitSlop={8} accessibilityRole="link" accessibilityLabel={called}>
        <Text style={styles.edit}>Edit</Text>
      </Pressable>
    </Link>
  );

  return (
    <View style={styles.card}>
      {onDay ? null : (
        <View style={styles.row}>
          {entry.precision === "day" ? (
            <Link href={{ pathname: "/day/[date]", params: { date: entry.date } }} asChild>
              <Pressable hitSlop={6} accessibilityRole="link" accessibilityLabel={`Open ${formatDate(entry.date)}`}>
                <Text style={[styles.date, styles.dateLink]}>{formatDate(entry.date)}</Text>
              </Pressable>
            </Link>
          ) : (
            <Text style={styles.date}>{formatDate(entry.date)}</Text>
          )}
          {edit}
        </View>
      )}
      {entry.status === "proposed" ? <Text style={styles.suggested}>A suggestion. Not part of your log until you save it.</Text> : null}
      {onDay ? (
        <View style={styles.row}>
          <Text style={[styles.title, styles.grow]}>{entry.title ?? ""}</Text>
          {edit}
        </View>
      ) : entry.title ? (
        <Text style={styles.title}>{entry.title}</Text>
      ) : null}
      {entry.body ? (
        <Text style={styles.body} numberOfLines={onDay ? undefined : 6}>
          {entry.body}
        </Text>
      ) : null}
      {entry.links.length > 0 || entry.tags.length > 0 ? (
        <View style={styles.chips}>
          {entry.links.map((link, index) => (
            <Link key={`${link.role}-${link.thing.id}-${index}`} href={{ pathname: "/thing/[id]", params: { id: link.thing.id } }} asChild>
              <Pressable accessibilityRole="link" accessibilityLabel={`${describeLink(link)}. Open ${link.thing.name}`}>
                <Text style={styles.chip}>{describeLink(link)}</Text>
              </Pressable>
            </Link>
          ))}
          {entry.tags.map((tag) =>
            onTag ? (
              <Pressable key={tag} onPress={() => onTag(tag)} accessibilityRole="button" accessibilityLabel={`Only the tag ${tag}`}>
                <Text style={[styles.chip, styles.tag]}>#{tag}</Text>
              </Pressable>
            ) : (
              <Link key={tag} href={{ pathname: "/log", params: { tag } }} asChild>
                <Pressable accessibilityRole="link" accessibilityLabel={`Everything with the tag ${tag}`}>
                  <Text style={[styles.chip, styles.tag]}>#{tag}</Text>
                </Pressable>
              </Link>
            ),
          )}
        </View>
      ) : null}
      {media.length > 0 ? <SourceFiles media={media} /> : null}
      {entry.sources.photos.length > 0 ? <Photos photos={entry.sources.photos} atFirst={onDay ? 8 : 4} /> : null}
    </View>
  );
}

/** The photos and recordings an entry was built from. */
function SourceFiles({ media }: { media: MediaDTO[] }) {
  const headers = useSessionHeaders();
  return <NoteFiles files={serverFiles(media, headers)} />;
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
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.md },
    date: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    dateLink: { color: theme.accent },
    edit: { color: theme.accent, fontSize: 13, fontWeight: "600" },
    suggested: { color: theme.muted, fontSize: 13, fontStyle: "italic" },
    title: { color: theme.text, fontSize: 17, fontWeight: "600" },
    grow: { flex: 1 },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.sm },
    chip: {
      backgroundColor: theme.chip,
      color: theme.text,
      fontSize: 13,
      paddingHorizontal: space.md,
      paddingVertical: space.xs,
      borderRadius: 999,
      overflow: "hidden",
    },
    tag: { color: theme.muted },
  });
}
