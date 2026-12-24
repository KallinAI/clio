import { byDetail, bySet, type TagLookDTO } from "@forget-me-not/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useIsFocused } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { api, ApiError } from "@/lib/api";
import { norm } from "@/lib/draftThing";
import { dateOf, formatDate, plural } from "@/lib/format";
import { useRefreshWhenRead } from "@/lib/reading";
import { refreshLog } from "@/lib/refresh";
import { space, type Theme, useTheme } from "@/lib/theme";
import { PickLine } from "./PickEntries";
import { TextLink } from "./ui";

/** How often to see how far it is, while the assistant is looking. */
const AGAIN_MS = 2500;
/** How many lines to show before "Show all". */
const FIRST_LINES = 8;

const isLooking = (look: TagLookDTO | undefined) => look !== undefined && look.seen < look.of;

/**
 * Entries from before a tag was there that it may fit, all ticked, for one yes.
 * On the page of the tag it also says how far the assistant is with looking for
 * them. Among its questions (`asked`) there is only what it found.
 */
export function OlderEntries({ tag, asked = false }: { tag: string; asked?: boolean }) {
  const styles = makeStyles(useTheme());
  const client = useQueryClient();
  const showing = useIsFocused();
  const key = ["log", "older", norm(tag)];
  // Without a model nobody looks.
  const isRead = useQuery({ queryKey: ["log", "filters"], queryFn: api.logFilters }).data?.asks ?? false;
  const { data: look, error } = useQuery({ queryKey: key, queryFn: () => api.older(tag), enabled: isRead, refetchInterval: ({ state }) => showing && isLooking(state.data) && AGAIN_MS });
  const [without, setWithout] = useState<readonly string[]>([]);
  const [all, setAll] = useState(false);
  const [answered, setAnswered] = useState<{ count: number; ids: string[] } | null>(null);
  useRefreshWhenRead(isLooking(look));

  const start = useMutation({
    mutationFn: () => api.lookForOlder(tag),
    onSuccess: (now) => {
      setAnswered(null);
      client.setQueryData(key, now);
    },
  });
  const say = useMutation({
    mutationFn: ({ put, leave }: { put: string[]; leave: string[] }) => api.answerOlder(tag, { put, leave }),
    onSuccess: ({ changed }, { put, leave }) => {
      const ids = [...put, ...leave];
      client.setQueryData<TagLookDTO>(key, (now) => now && { ...now, found: now.found.filter(({ id }) => !ids.includes(id)) });
      setAnswered({ count: changed.length, ids });
      setWithout([]);
      void refreshLog(client);
    },
  });
  const undo = useMutation({
    mutationFn: (ids: string[]) => api.answerOlder(tag, { back: ids }),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: key });
      setAnswered(null);
      void refreshLog(client);
    },
  });

  // It has another name by now, or is gone.
  const isGone = error instanceof ApiError && error.status === 404;
  if (!isRead || !look?.can || isGone) return null;
  const { found, more } = look;
  const ticked = found.filter(({ id }) => !without.includes(id)).map(({ id }) => id);
  const left = found.filter(({ id }) => without.includes(id)).map(({ id }) => id);
  const busy = say.isPending || undo.isPending;
  const problem = say.error?.message ?? undo.error?.message ?? start.error?.message;
  const turn = (id: string) => setWithout(without.includes(id) ? without.filter((other) => other !== id) : [...without, id]);

  return (
    <>
      {asked || !isLooking(look) ? null : (
        <Text style={styles.muted} aria-live="polite">
          Looking through your older entries: {look.seen.toLocaleString("en-US")} of {look.of.toLocaleString("en-US")}.
        </Text>
      )}
      {answered ? (
        <View style={styles.answered} aria-live="polite">
          <Text style={styles.body}>{answered.count === 0 ? `None of them got #${tag}.` : `#${tag} is on ${plural(answered.count, "older entry", "older entries")} now.`}</Text>
          <TextLink label="Undo" onPress={() => undo.mutate(answered.ids)} disabled={busy} accessibilityLabel={`Take back what you said about older entries for ${tag}`} />
        </View>
      ) : null}
      {found.length > 0 ? (
        <View style={styles.card}>
          <View style={styles.top}>
            <Text style={styles.heading} accessibilityRole="header">
              Does #{tag} fit {found.length === 1 ? "this older entry" : "these older entries"}?
            </Text>
            {asked ? (
              <Link href={{ pathname: "/tag/[name]", params: { name: tag } }} style={styles.link} accessibilityLabel={`Open the tag ${tag}`}>
                Open it ›
              </Link>
            ) : null}
          </View>
          <View style={styles.lines}>
            {(all ? found : found.slice(0, FIRST_LINES)).map(({ id, date, says, details }, index) => (
              <PickLine
                key={id}
                name={says}
                rest={[formatDate(date), ...bySet(details).flatMap((its) => byDetail(its).map(({ name, values }) => `${name}: ${values.map(({ words }) => words).join(", ")}`))]}
                isIn={!without.includes(id)}
                divided={index > 0}
                onPress={() => turn(id)}
                lines={6}
              />
            ))}
          </View>
          {found.length > FIRST_LINES ? <TextLink label={all ? "Show fewer" : `Show all ${found.length}`} onPress={() => setAll(!all)} /> : null}
          <BigButton label={`Put #${tag} on ${plural(ticked.length, "entry", "entries")}`} onPress={() => say.mutate({ put: ticked, leave: left })} busy={say.isPending} disabled={busy || ticked.length === 0} />
          <View style={styles.links}>
            <TextLink label={found.length === 1 ? "No" : "None of these"} onPress={() => say.mutate({ put: [], leave: found.map(({ id }) => id) })} disabled={busy} accessibilityLabel={`Put ${tag} on none of these`} />
          </View>
          {left.length > 0 && ticked.length > 0 ? <Text style={styles.muted}>What you leave out does not come up again.</Text> : null}
          {more > 0 ? <Text style={styles.muted}>There are {more.toLocaleString("en-US")} more after these.</Text> : null}
        </View>
      ) : asked || isLooking(look) || answered ? null : look.lookedAt === null ? (
        <TextLink label="Look for older entries it fits" onPress={() => start.mutate()} disabled={start.isPending} />
      ) : (
        <View style={styles.links}>
          <Text style={styles.muted}>{look.of === 0 ? "There are no older entries to look through." : `Looked through ${plural(look.of, "older entry", "older entries")} on ${formatDate(dateOf(look.lookedAt))}. Nothing more fits.`}</Text>
          <TextLink label="Look again" onPress={() => start.mutate()} disabled={start.isPending} accessibilityLabel={`Look for older entries that ${tag} fits again`} />
        </View>
      )}
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
    </>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    answered: { backgroundColor: theme.chip, borderRadius: 14, paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.xs },
    top: { gap: space.xs },
    lines: { borderColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
    heading: { color: theme.text, fontSize: 17, fontWeight: "700", lineHeight: 23 },
    links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.xl, rowGap: space.sm },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
