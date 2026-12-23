import type { EntryDTO, LogQuery, TextHit, ThingKind } from "@clio/schema";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Keyboard, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Answer } from "@/components/Answer";
import { EntryCard } from "@/components/EntryCard";
import { ListRows } from "@/components/ListRows";
import { ThingRows } from "@/components/ThingRow";
import { Chip, TextLink } from "@/components/ui";
import { looksLikeQuestion } from "@/lib/answerText";
import { api } from "@/lib/api";
import { formatDay, formatMonth, KIND_HEADINGS, KIND_ORDER, plural } from "@/lib/format";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useHasBack } from "@/lib/useHasBack";

/** How long typing has to stop before the search is sent. */
const TYPING_PAUSE_MS = 250;
/** How many names and notes to show before "Show all". */
const FIRST_NAMES = 8;
const FIRST_TEXTS = 3;

/** Browsers draw a ring around the text being typed in. The type does not know the word for "none". */
const noRing = Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null;

const one = (value: string | string[] | undefined) => (typeof value === "string" && value !== "" ? value : undefined);

/** Entries under the month they are from. One known only by its year stands under the year. */
function byMonth(entries: EntryDTO[]): { month: string; entries: EntryDTO[] }[] {
  const groups: { month: string; entries: EntryDTO[] }[] = [];
  for (const entry of entries) {
    const month = entry.date.slice(0, 7);
    const last = groups.at(-1);
    if (last?.month === month) last.entries.push(entry);
    else groups.push({ month, entries: [entry] });
  }
  return groups;
}

/** The whole log: search it by words, ask it something, or look through it by kind, year and tag. */
export default function LogScreen() {
  const params = useLocalSearchParams<{ q?: string; ask?: string; kind?: string; tag?: string; year?: string; focus?: string }>();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const hasBack = useHasBack();

  const [typed, setTyped] = useState(one(params.ask) ?? one(params.q) ?? "");
  const [q, setQ] = useState(one(params.q)?.trim() ?? "");
  /** The question being answered. Typing on goes back to searching. */
  const [asked, setAsked] = useState(one(params.ask) ?? null);
  const [typing, setTyping] = useState(false);
  const [narrowing, setNarrowing] = useState(false);
  const kind = KIND_ORDER.find((known) => known === one(params.kind));
  const tag = one(params.tag);
  const year = one(params.year);

  // Search once typing stops, and keep the words in the address, so a reload or a bookmark comes back to them.
  useEffect(() => {
    const words = typed.trim();
    if (words === q || asked !== null) return;
    const timer = setTimeout(() => {
      setQ(words);
      router.setParams({ q: words || undefined });
    }, TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, q, asked, router]);

  const query: LogQuery = { q: q || undefined, kind, tag, year: year ? Number(year) : undefined };
  const filters = useQuery({ queryKey: ["log", "filters"], queryFn: api.logFilters });
  const log = useInfiniteQuery({
    queryKey: ["log", "search", query],
    queryFn: ({ pageParam }) => api.log({ ...query, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.reduce((count, page) => count + page.entries.length, 0) : undefined),
    // What was found stays on the page while the next search runs, so it does not flicker with every letter.
    placeholderData: keepPreviousData,
  });

  const first = log.data?.pages[0];
  const things = first?.things ?? [];
  const lists = first?.lists ?? [];
  const texts = first?.texts ?? [];
  // An entry saved between two pages moves the rest down by one, and would show up twice.
  const entries = [...new Map(log.data?.pages.flatMap((page) => page.entries).map((entry) => [entry.id, entry])).values()];
  const nothing = first !== undefined && things.length === 0 && lists.length === 0 && texts.length === 0 && entries.length === 0;
  const narrowed = Boolean(q || kind || tag || year);

  const words = typed.trim();
  // What reads as a question can be asked, and so can words that nothing was found for.
  const canAsk = filters.data?.asks === true && words !== "" && (looksLikeQuestion(words) || (nothing && words === q && /\s/.test(words)));
  const type = (text: string) => {
    setTyped(text);
    if (asked === null) return;
    setAsked(null);
    router.setParams({ ask: undefined });
  };
  const ask = () => {
    if (!canAsk) return;
    Keyboard.dismiss();
    setAsked(words);
    router.setParams({ ask: words, q: undefined });
  };

  const pick = (change: { kind?: ThingKind; tag?: string; year?: string }) => router.setParams(change);
  const pickTag = (name: string) => pick({ tag: tag?.toLowerCase() === name.toLowerCase() ? undefined : name });

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={
        <RefreshControl refreshing={log.isRefetching && !log.isPlaceholderData && !log.isFetchingNextPage} onRefresh={() => void log.refetch()} tintColor={theme.muted} />
      }
    >
      {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}

      <View style={typing ? styles.searchBoxTyping : styles.searchBox}>
        <TextInput
          value={typed}
          onChangeText={type}
          onSubmitEditing={ask}
          onFocus={() => setTyping(true)}
          onBlur={() => setTyping(false)}
          autoFocus={one(params.focus) !== undefined}
          placeholder={filters.data?.asks ? "Search, or ask a question…" : "Search names, food, words…"}
          placeholderTextColor={theme.muted}
          accessibilityLabel="Search your log"
          autoCorrect={false}
          returnKeyType="search"
          maxLength={200}
          style={styles.searchInput}
        />
        {typed ? <TextLink label="Clear" onPress={() => type("")} accessibilityLabel="Clear the search" /> : null}
      </View>

      {canAsk && asked === null ? (
        <Pressable onPress={ask} accessibilityRole="button" accessibilityLabel={`Ask your log: ${words}`} style={({ pressed }) => [styles.ask, pressed ? styles.pressed : null]}>
          <Text style={styles.askLabel}>Ask your log</Text>
        </Pressable>
      ) : null}

      {asked !== null ? (
        <Answer question={asked} />
      ) : (
        <>
          <View style={styles.chips}>
            <Chip label="Everything" selected={!kind} onPress={() => pick({ kind: undefined })} />
            {KIND_ORDER.map((each) => (
              <Chip key={each} label={KIND_HEADINGS[each]} selected={kind === each} onPress={() => pick({ kind: kind === each ? undefined : each })} />
            ))}
          </View>

          <View style={styles.chips}>
            {year ? <Chip label={`${year} ×`} selected onPress={() => pick({ year: undefined })} accessibilityLabel={`Any year, not only ${year}`} /> : null}
            {tag ? <Chip label={`#${tag} ×`} selected onPress={() => pick({ tag: undefined })} accessibilityLabel={`Any tag, not only ${tag}`} /> : null}
            {tag ? (
              <Link href={{ pathname: "/tag/[name]", params: { name: tag } }} style={styles.link}>
                All about #{tag} ›
              </Link>
            ) : null}
            {filters.data && (filters.data.years.length > 0 || filters.data.tags.length > 0) ? (
              <TextLink label={narrowing ? "Hide years and tags" : "Years and tags"} onPress={() => setNarrowing(!narrowing)} />
            ) : null}
          </View>
          {narrowing && filters.data ? (
            <View style={styles.chips}>
              {filters.data.years.map(String).map((each) => (
                <Chip key={each} label={each} selected={year === each} onPress={() => pick({ year: year === each ? undefined : each })} />
              ))}
              {filters.data.tags.map(({ name, count }) => (
                <Chip
                  key={name}
                  label={`#${name} ${count}`}
                  selected={tag?.toLowerCase() === name.toLowerCase()}
                  onPress={() => pickTag(name)}
                  accessibilityLabel={`Only the tag ${name}, ${plural(count, "entry", "entries")}`}
                />
              ))}
            </View>
          ) : null}

          {log.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
          {log.error ? (
            <View style={styles.card}>
              <Text style={styles.problem}>{log.error.message}</Text>
              <TextLink label="Try again" onPress={() => void log.refetch()} />
            </View>
          ) : null}
          {nothing && !canAsk ? (
            <Text style={styles.muted}>
              {q ? `Nothing found for “${q}”.${kind || tag || year ? " Try it without the filters." : ""}` : narrowed ? "Nothing in your log fits this." : "Nothing logged yet."}
            </Text>
          ) : null}

          {/* What is on the page belongs to the search before this one until the answer is in. */}
          <View style={log.isPlaceholderData ? styles.stale : styles.results}>
            {things.length > 0 ? (
              <FirstFew key={`names-${q}-${kind}`} heading={kind ? KIND_HEADINGS[kind] : "Names"} count={things.length} atFirst={FIRST_NAMES} theme={theme}>
                {(shown) => <ThingRows things={things.slice(0, shown)} />}
              </FirstFew>
            ) : null}

            {lists.length > 0 ? (
              <View style={styles.section}>
                <Text style={styles.heading}>Lists</Text>
                <ListRows lists={lists} />
              </View>
            ) : null}

            {texts.length > 0 ? (
              <FirstFew key={`texts-${q}`} heading="In your notes, not in an entry" count={texts.length} atFirst={FIRST_TEXTS} theme={theme}>
                {(shown) => <TextHits hits={texts.slice(0, shown)} theme={theme} />}
              </FirstFew>
            ) : null}

            {byMonth(entries).map((group) => (
              <View key={group.month} style={styles.section}>
                <Text style={styles.heading}>{formatMonth(group.month)}</Text>
                {group.entries.map((entry) => (
                  <EntryCard key={entry.id} entry={entry} onTag={pickTag} />
                ))}
              </View>
            ))}
            {log.hasNextPage ? (
              <View style={styles.more}>
                <TextLink label={log.isFetchingNextPage ? "Loading…" : "Show more"} disabled={log.isFetchingNextPage} onPress={() => void log.fetchNextPage()} />
              </View>
            ) : null}
          </View>
        </>
      )}
    </ScrollView>
  );
}

/** A heading with the first few of something, and a way to see all of them. */
function FirstFew(props: { heading: string; count: number; atFirst: number; theme: Theme; children: (shown: number) => React.ReactNode }) {
  const styles = makeStyles(props.theme);
  const [all, setAll] = useState(false);
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>{props.heading}</Text>
      {props.children(all ? props.count : props.atFirst)}
      {!all && props.count > props.atFirst ? <TextLink label={`Show all ${props.count}`} onPress={() => setAll(true)} /> : null}
    </View>
  );
}

/** Words found in a note or in what you told about a day. Each opens its day. */
function TextHits({ hits, theme }: { hits: TextHit[]; theme: Theme }) {
  const styles = makeStyles(theme);
  return (
    <View style={styles.list}>
      {hits.map((hit, index) => (
        <Link key={`${hit.date}-${hit.from}-${index}`} href={{ pathname: "/day/[date]", params: { date: hit.date } }} asChild>
          <Pressable style={index > 0 ? styles.rowDivided : styles.row} accessibilityRole="link" accessibilityLabel={`Open ${formatDay(hit.date)}`}>
            <Text style={styles.small}>
              {formatDay(hit.date)} · {hit.from === "note" ? "quick note" : "what you told"}
            </Text>
            <Text style={styles.body} numberOfLines={3}>
              {hit.parts.map((part, at) => (
                <Text key={at} style={part.found ? styles.found : null}>
                  {part.text}
                </Text>
              ))}
            </Text>
          </Pressable>
        </Link>
      ))}
    </View>
  );
}

function makeStyles(theme: Theme) {
  const searchBox = {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 2,
    borderRadius: 14,
    paddingHorizontal: space.lg,
  } as const;
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    searchBox,
    // The whole box shows that you are typing in it, in place of the browser's ring around the text.
    searchBoxTyping: { ...searchBox, borderColor: theme.accent },
    searchInput: { flex: 1, minWidth: 0, color: theme.text, fontSize: 17, paddingVertical: space.md, ...noRing },
    ask: { backgroundColor: theme.accent, borderRadius: 14, paddingVertical: space.md, alignItems: "center" },
    askLabel: { color: theme.onAccent, fontSize: 16, fontWeight: "600" },
    pressed: { opacity: 0.8 },
    chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
    spinner: { marginVertical: space.xl },
    results: { gap: space.lg },
    stale: { gap: space.lg, opacity: 0.5 },
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.sm },
    list: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      paddingHorizontal: space.lg,
      paddingVertical: space.xs,
    },
    row: { gap: 2, paddingVertical: space.md },
    rowDivided: { gap: 2, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    small: { color: theme.accent, fontSize: 13, fontWeight: "600" },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    found: { fontWeight: "700" },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    more: { alignItems: "center", paddingVertical: space.md },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
  });
}
