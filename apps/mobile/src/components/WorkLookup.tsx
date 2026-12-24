import type { FoundWork, LookupHit, WorkMedium } from "@forget-me-not/schema";
import { useQuery } from "@tanstack/react-query";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Cover } from "./Cover";
import { TextLink } from "./ui";

/** Where each kind is looked up, and what a title brings along from there. */
export const LOOKUPS: Partial<Record<WorkMedium, { from: string; brings: string }>> = {
  book: { from: "Open Library", brings: "author, year and cover" },
  tv: { from: "TVmaze", brings: "year and cover" },
  movie: { from: "Wikipedia", brings: "director and year" },
};

/** What kinds of titles this server can look up. None until that is known. */
export function useLookupMedia(): WorkMedium[] {
  const media = useQuery({ queryKey: ["lookup-media"], queryFn: api.lookupMedia, staleTime: Number.POSITIVE_INFINITY });
  return (media.data ?? []).filter((medium) => LOOKUPS[medium]);
}

/** What is kept of a title that was picked. */
export const workOf = ({ catalog, title, medium, creators, year, cover }: LookupHit): FoundWork => ({ catalog, title, medium, creators, year, cover });

/**
 * What a public catalog has under these words, each with its cover if it has
 * covers, to pick from. It is asked as soon as this is on screen, so show it only when someone
 * wants to look something up.
 */
export function WorkLookup({ words, medium, onPick, busy = false }: { words: string; medium: WorkMedium; onPick: (hit: LookupHit) => void; busy?: boolean }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const from = LOOKUPS[medium]?.from ?? "the catalog";
  const found = useQuery({
    queryKey: ["lookup", medium, words],
    queryFn: () => api.lookup(medium, words),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  if (found.isPending || (found.isError && found.isFetching)) {
    return (
      <View style={styles.waiting}>
        <ActivityIndicator color={theme.muted} />
        <Text style={styles.muted}>Looking in {from}…</Text>
      </View>
    );
  }
  if (found.isError) {
    return (
      <View style={styles.block}>
        <Text style={styles.problem}>{found.error.message}</Text>
        <TextLink label="Try again" onPress={() => void found.refetch()} accessibilityLabel="Look it up again" />
      </View>
    );
  }
  if (found.data.length === 0) {
    return (
      <Text style={styles.muted}>
        {from} has nothing called "{words}". Check the spelling, or try fewer words.
      </Text>
    );
  }
  // Where none has a picture there is no need for a row of empty boxes.
  const pictured = found.data.some(({ cover }) => cover !== null);
  return (
    <View>
      {found.data.map((hit) => {
        const about = [hit.creators.join(", "), hit.note, hit.year].filter(Boolean).join(" · ");
        const known = hit.inLog ? (hit.inLog.name === hit.title ? "Already in your log" : `Already in your log as "${hit.inLog.name}"`) : null;
        return (
          <Pressable
            key={`${hit.catalog.source}:${hit.catalog.id}`}
            style={styles.hit}
            onPress={() => onPick(hit)}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel={`Pick ${[hit.title, about, known].filter(Boolean).join(". ")}`}
          >
            {pictured ? <Cover cover={hit.cover} width={44} preview /> : null}
            <View style={styles.words}>
              <Text style={styles.title}>{hit.title}</Text>
              {about ? <Text style={styles.muted}>{about}</Text> : null}
              {known ? <Text style={styles.known}>{known}</Text> : null}
            </View>
          </Pressable>
        );
      })}
      <Text style={styles.from}>From {from}.</Text>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    waiting: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm },
    block: { gap: space.sm, alignItems: "flex-start" },
    hit: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    words: { flex: 1, gap: 2 },
    title: { color: theme.text, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    known: { color: theme.accent, fontSize: 13, fontWeight: "600" },
    from: { color: theme.muted, fontSize: 13, paddingTop: space.xs },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
