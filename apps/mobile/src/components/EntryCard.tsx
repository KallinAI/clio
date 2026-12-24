import type { EntryDTO, MediaDTO } from "@forget-me-not/schema";
import { Link } from "expo-router";
import { type ReactNode, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { describeLink, formatDate, fromWhere } from "@/lib/format";
import { serverFiles } from "@/lib/noteFiles";
import { display, prose, space, type Theme, useTheme } from "@/lib/theme";
import { Icon } from "./Icon";
import { useSessionHeaders } from "@/lib/useSessionHeaders";
import { NoteFiles } from "./NoteFiles";
import { Photos } from "./Photos";
import { TagValues } from "./TagValues";
import { TextLink } from "./ui";

/**
 * One entry, read-only. Its people, places and other links open their own
 * pages; its date opens that day.
 *
 * In a list (the default) a long entry can be opened without leaving the list.
 * On its own day, pass `onDay`: the date gives way to the `time` it was written,
 * and the text is shown whole.
 * Edit opens the entry by itself, except on its day, which has its own place to
 * change it (`onEdit`). A tag opens its page with everything that has it, unless
 * the page has its own idea of it (`onTag`), as the log itself does. With
 * `onTagOff` each has a cross to take it off.
 * What the assistant still wants to know about it goes below, as children.
 */
export function EntryCard({
  entry,
  onEdit,
  onTag,
  onTagOff,
  onDay = false,
  time = null,
  children,
}: {
  entry: EntryDTO;
  onEdit?: () => void;
  onTag?: (tag: string) => void;
  onTagOff?: (tag: string) => void;
  onDay?: boolean;
  time?: string | null;
  children?: ReactNode;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const media = [...entry.sources.notes.flatMap((note) => note.media), ...entry.sources.media];
  const joined = entry.sources.notes.length;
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
  const date = onDay ? (
    time
  ) : entry.precision === "day" ? (
    <Link href={{ pathname: "/day/[date]", params: { date: entry.date } }} asChild>
      <Pressable hitSlop={6} accessibilityRole="link" accessibilityLabel={`Open ${formatDate(entry.date)}`}>
        <Text style={[styles.date, styles.dateLink]}>{formatDate(entry.date)}</Text>
      </Pressable>
    </Link>
  ) : (
    formatDate(entry.date)
  );
  // The first of these has Edit beside it. A note that is only its own words has no title, and an entry made by hand no time.
  const [first, ...others] = [
    typeof date === "string" ? (
      <Text key="date" style={styles.date}>
        {date}
      </Text>
    ) : (
      date
    ),
    entry.title ? (
      <Text key="title" style={styles.title}>
        {entry.title}
      </Text>
    ) : null,
    entry.body ? (
      onDay ? <Text key="body" style={styles.body}>{entry.body}</Text>
        : <Excerpt key="body" text={entry.body} theme={theme} />
    ) : null,
  ].filter((line) => line !== null);

  return (
    <View style={styles.card}>
      {first || edit ? (
        <View style={styles.row}>
          <View style={styles.grow}>{first}</View>
          {edit}
        </View>
      ) : null}
      {entry.status === "proposed" ? <Text style={styles.suggested}>A suggestion. Not part of your log until you save it.</Text> : null}
      {others}
      {entry.links.length > 0 || entry.tags.length > 0 ? (
        <View style={styles.chips}>
          {entry.links.map((link, index) => (
            <Link key={`${link.role}-${link.thing.id}-${index}`} href={{ pathname: "/thing/[id]", params: { id: link.thing.id } }} asChild>
              <Pressable style={styles.entity} accessibilityRole="link" accessibilityLabel={`${describeLink(link)}. Open ${link.thing.name}`}>
                <Icon name={link.thing.kind} size={14} color={theme.accent} />
                <Text style={styles.detail}>{describeLink(link)}</Text>
              </Pressable>
            </Link>
          ))}
          {entry.tags.map((tag) => {
            const its = onTag ? (
              <Pressable key={tag} onPress={() => onTag(tag)} accessibilityRole="button" accessibilityLabel={`Only the tag ${tag}`}>
                <Text style={onTagOff ? styles.tagged : [styles.chip, styles.tag]}>#{tag}</Text>
              </Pressable>
            ) : (
              <Link key={tag} href={{ pathname: "/tag/[name]", params: { name: tag } }} asChild>
                <Pressable accessibilityRole="link" accessibilityLabel={`Everything with the tag ${tag}`}>
                  <Text style={onTagOff ? styles.tagged : [styles.chip, styles.tag]}>#{tag}</Text>
                </Pressable>
              </Link>
            );
            return onTagOff ? (
              <View key={tag} style={styles.withCross}>
                {its}
                <Pressable onPress={() => onTagOff(tag)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Take the tag ${tag} off`}>
                  <Text style={styles.cross}>×</Text>
                </Pressable>
              </View>
            ) : (
              its
            );
          })}
        </View>
      ) : null}
      <TagValues values={entry.tagValues} />
      {media.length > 0 ? <SourceFiles media={media} /> : null}
      {entry.sources.photos.length > 0 ? <Photos photos={entry.sources.photos} atFirst={onDay ? 8 : 4} /> : null}
      {entry.filledIn ? <Text style={styles.small}>{`${joined > 1 ? `Put together from ${joined} notes and filled in for you.` : "Filled in for you."} ${fromWhere(entry.links)}`.trim()}</Text> : null}
      {children}
    </View>
  );
}

/** Keep a short note together. For a longer one, end at a paragraph or a word. */
function opening(text: string) {
  const lines = text.split("\n", 6).join("\n");
  const first = text.length > 180 ? lines.split(/\n\s*\n/, 1)[0]! : lines;
  if (first.length <= 240) return first.trimEnd();
  const start = Array.from(first).slice(0, 240).join("");
  if (start === first) return first;
  return start.replace(/\s+\S*$/, "").trimEnd() + "…";
}

function Excerpt({ text, theme }: { text: string; theme: Theme }) {
  const styles = makeStyles(theme);
  const [expanded, setExpanded] = useState(false);
  const full = text.trim();
  const preview = opening(full);
  return (
    <View>
      <Text style={styles.body}>{expanded ? full : preview}</Text>
      {preview !== full ? (
        <Pressable
          accessibilityRole="button"
          aria-expanded={expanded}
          onPress={() => setExpanded(!expanded)}
          style={styles.read}
          hitSlop={5}
        >
          <Text style={styles.edit}>{expanded ? "Show less" : "Read full entry"}</Text>
        </Pressable>
      ) : null}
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
      borderRadius: 14,
      padding: 18,
      gap: 7,
    },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: space.md },
    date: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    dateLink: { color: theme.warm },
    edit: { color: theme.accent, fontSize: 14, fontWeight: "600" },
    suggested: { color: theme.muted, fontSize: 13, fontStyle: "italic" },
    title: { color: theme.text, fontSize: 20, lineHeight: 27, letterSpacing: -0.35, fontFamily: display },
    grow: { flex: 1, alignItems: "flex-start" },
    small: { color: theme.muted, fontSize: 13, lineHeight: 18, marginTop: space.xs },
    body: { color: theme.text, fontFamily: prose, fontSize: 17, lineHeight: 27 },
    read: { alignSelf: "flex-start", paddingTop: space.sm, paddingBottom: space.xs },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: space.xs },
    entity: { backgroundColor: theme.tint, flexDirection: "row", gap: 5, alignItems: "center", maxWidth: "100%", borderRadius: 7, paddingHorizontal: 9, paddingVertical: 6 },
    detail: { color: theme.accent, fontSize: 13, lineHeight: 18, flexShrink: 1 },
    chip: {
      backgroundColor: theme.chip,
      color: theme.text,
      fontSize: 13,
      paddingHorizontal: space.md,
      paddingVertical: space.xs,
      borderRadius: 7,
      overflow: "hidden",
    },
    tag: { color: theme.muted },
    withCross: { flexDirection: "row", alignItems: "center", backgroundColor: theme.chip, borderRadius: 999, paddingHorizontal: space.md, gap: space.sm },
    tagged: { color: theme.muted, fontSize: 13, paddingVertical: space.xs },
    cross: { color: theme.muted, fontSize: 17, lineHeight: 20 },
  });
}
