import type { TagPageDTO } from "@forget-me-not/schema";
import { useQuery } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { api } from "@/lib/api";
import { draftFor, keepDraft, tagPage } from "@/lib/drafts";
import { today } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import type { MakeRoom } from "@/lib/useBringUp";
import { type Draft, EntryEditor, newDraft } from "./EntryEditor";
import { TextLink } from "./ui";

/** Writes an entry that has a tag, on the page of the tag or the list that fills itself from it, or picks some that are there already. That is what puts something there. */
export function AddTagged({ tag, userId, onGrow }: { tag: TagPageDTO; userId: string; onGrow: MakeRoom }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const page = tagPage(tag.name);
  // What is typed here is kept until it is saved or given up on, like an entry on its day.
  const [draft, setDraft] = useState<Draft | null>(() => draftFor(userId, page));
  const things = useQuery({ queryKey: ["things"], queryFn: api.things, enabled: draft !== null });
  // Known before the button is pressed, so that the boxes for its details are there at once.
  useQuery({ queryKey: ["log", "tags"], queryFn: api.tags });
  const change = (next: Draft | null) => {
    keepDraft(userId, page, next);
    setDraft(next);
  };
  const close = () => change(null);

  if (!draft) {
    return (
      <View style={styles.ways}>
        <BigButton label="Add something" onPress={() => change({ ...newDraft(today()), tags: tag.name })} quiet={tag.entries > 0} />
        <Link href={{ pathname: "/log", params: { for: tag.name } }} style={styles.link} accessibilityLabel={`Pick entries from your log for the tag ${tag.name}`}>
          Pick some from your log ›
        </Link>
      </View>
    );
  }
  if (things.data) return <EntryEditor draft={draft} onChange={change} things={things.data} onSaved={close} onCancel={close} onDeleted={close} onGrow={onGrow} detailsFirst />;
  if (!things.error) return <ActivityIndicator color={theme.muted} />;
  return (
    <View style={styles.section}>
      <Text style={styles.problem}>{things.error.message}</Text>
      <TextLink label="Try again" onPress={() => void things.refetch()} />
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    ways: { gap: space.xs },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600", alignSelf: "center" },
    section: { gap: space.sm },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
