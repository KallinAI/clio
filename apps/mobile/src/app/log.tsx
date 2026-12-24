import { daysInWords, isDay, type LogQuery, type Span, type TextHit, type ThingKind } from "@forget-me-not/schema";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useEffect, useState } from "react";
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Answer } from "@/components/Answer";
import { DatesAndTags } from "@/components/DatesAndTags";
import { EntryCard } from "@/components/EntryCard";
import { Icon } from "@/components/Icon";
import { ListRows } from "@/components/ListRows";
import { PickedBar } from "@/components/PickedBar";
import { PickEntries } from "@/components/PickEntries";
import { ShareLink } from "@/components/ShareLink";
import { ThingRows } from "@/components/ThingRow";
import { Chip, TextLink } from "@/components/ui";
import { looksLikeQuestion } from "@/lib/answerText";
import { api } from "@/lib/api";
import { norm } from "@/lib/draftThing";
import { formatDay, formatMonth, KIND_HEADINGS, KIND_ORDER } from "@/lib/format";
import { byMonth, useBackEnds } from "@/lib/picking";
import { heading, MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useHasBack } from "@/lib/useHasBack";

/** How long typing has to stop before the search is sent. */
const TYPING_PAUSE_MS = 250;
/** How many names and notes to show before "Show all". */
const FIRST_NAMES = 8;
const FIRST_TEXTS = 3;

/** Browsers draw a ring around the text being typed in. The type does not know the word for "none". */
const noRing = Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null;

const one = (value: string | string[] | undefined) => (typeof value === "string" && value !== "" ? value : undefined);

/** The days in the address. It can be opened from anywhere, so they may be none. */
function daysOf({ from = "", to = "" }: { from?: string; to?: string }): Span | null {
  return isDay(from) && isDay(to) && from <= to ? { from, to } : null;
}

/**
 * The whole log: search it by words, ask it something, or look through it by
 * kind, days and tag. Several entries can be picked, for a tag on all of them
 * or a page to share. `for` is a tag they are to be picked for.
 */
export default function LogScreen() {
  const params = useLocalSearchParams<{ q?: string; ask?: string; kind?: string; tag?: string; from?: string; to?: string; focus?: string; for?: string }>();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const headerHeight = useHeaderHeight();

  const [typed, setTyped] = useState(one(params.ask) ?? one(params.q) ?? "");
  const [q, setQ] = useState(one(params.q)?.trim() ?? "");
  /** The question being answered. Typing on goes back to searching. */
  const [asked, setAsked] = useState(one(params.ask) ?? null);
  const [typing, setTyping] = useState(false);
  const [narrowing, setNarrowing] = useState(false);
  const kind = KIND_ORDER.find((known) => known === one(params.kind));
  const tag = one(params.tag);
  const days = daysOf(params);
  const forTag = one(params.for);
  /** The entries that are picked, by their ids. They stay so whatever is searched for next. Null while nothing is to be picked. */
  const [picks, setPicks] = useState<ReadonlySet<string> | null>(() => (forTag === undefined ? null : new Set()));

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

  const query: LogQuery = { q: q || undefined, kind, tag, ...days };
  const filters = useQuery({ queryKey: ["log", "filters"], queryFn: api.logFilters });
  const log = useInfiniteQuery({
    queryKey: ["log", "search", query],
    queryFn: ({ pageParam }) => api.log({ ...query, offset: pageParam }),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.reduce((count, page) => count + page.entries.length, 0) : undefined),
    // What was found stays on the page while the next search runs, so it does not flicker with every letter.
    placeholderData: keepPreviousData,
  });

  const picking = picks !== null && asked === null;
  const all = useQuery({ queryKey: ["log", "all", query], queryFn: () => api.logAll(query), enabled: picking });

  const first = log.data?.pages[0];
  const things = first?.things ?? [];
  const lists = first?.lists ?? [];
  const texts = first?.texts ?? [];
  // An entry saved between two pages moves the rest down by one, and would show up twice.
  const entries = [...new Map(log.data?.pages.flatMap((page) => page.entries).map((entry) => [entry.id, entry])).values()];
  const nothing = first !== undefined && entries.length === 0 && (picking || (things.length === 0 && lists.length === 0 && texts.length === 0));
  const filtered = Boolean(kind || tag || days);

  const hasFilters = filters.data !== undefined && filters.data.years.length + filters.data.tags.length > 0;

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

  const narrow = (change: { kind?: ThingKind; tag?: string; from?: string; to?: string }) => router.setParams(change);
  const narrowToDays = (its: Span | null) => narrow({ from: its?.from, to: its?.to });
  const narrowToTag = (name: string) => narrow({ tag: norm(tag ?? "") === norm(name) ? undefined : name });

  const pick = (ids: readonly string[], on: boolean) =>
    setPicks((now) => {
      const next = new Set(now);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  function stopPicking() {
    setPicks(null);
    router.setParams({ for: undefined });
  }
  useBackEnds(picking, stopPicking);
  const shown = all.data && !all.data.more ? new Set(all.data.entries.map(({ id }) => id)) : null;
  const elsewhere = shown && picks ? [...picks].filter((id) => !shown.has(id)).length : 0;

  return (
    // On a phone the keyboard would otherwise cover what can be done with what is picked.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.content, end]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl refreshing={log.isRefetching && !log.isPlaceholderData && !log.isFetchingNextPage} onRefresh={() => void log.refetch()} tintColor={theme.muted} />
        }
      >
        {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}

        <View style={typing ? styles.searchBoxTyping : styles.searchBox}>
          <Icon name="search" size={21} color={typing ? theme.accent : theme.muted} />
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
              <Chip label="Everything" selected={!kind} onPress={() => narrow({ kind: undefined })} />
              {KIND_ORDER.map((each) => (
                <Chip key={each} label={KIND_HEADINGS[each]} selected={kind === each} onPress={() => narrow({ kind: kind === each ? undefined : each })} />
              ))}
            </View>

            <View style={styles.ways}>
              {days ? <Chip label={`${daysInWords(days)} ×`} selected onPress={() => narrowToDays(null)} accessibilityLabel={`Any day, not only ${daysInWords(days)}`} /> : null}
              {tag ? <Chip label={`#${tag} ×`} selected onPress={() => narrow({ tag: undefined })} accessibilityLabel={`Any tag, not only ${tag}`} /> : null}
              {tag ? (
                <Link href={{ pathname: "/tag/[name]", params: { name: tag } }} style={styles.link}>
                  All about #{tag} ›
                </Link>
              ) : null}
              {days && !q && !kind && !tag && !picking && entries.length > 0 ? <ShareLink of={days} label="Share these days" /> : null}
              {hasFilters ? <TextLink label={narrowing ? "Hide dates and tags" : "Dates and tags"} onPress={() => setNarrowing(!narrowing)} /> : null}
              {entries.length > 0 && !picking ? <TextLink label="Pick several" onPress={() => setPicks(new Set())} accessibilityLabel="Pick several entries" /> : null}
            </View>
            {narrowing && filters.data ? <DatesAndTags filters={filters.data} days={days} tag={tag} onDays={narrowToDays} onTag={narrowToTag} /> : null}

            {log.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
            {log.error ? (
              <View style={styles.card}>
                <Text style={styles.problem}>{log.error.message}</Text>
                <TextLink label="Try again" onPress={() => void log.refetch()} />
              </View>
            ) : null}
            {nothing && !canAsk ? (
              <Text style={styles.muted}>
                {q ? `Nothing found for “${q}”.${filtered ? " Try it without the filters." : ""}` : filtered ? "Nothing in your log fits this." : "Nothing logged yet."}
              </Text>
            ) : null}

            {/* What is on the page belongs to the search before this one until the answer is in. */}
            <View style={log.isPlaceholderData ? styles.stale : styles.results}>
              {things.length > 0 && !picking ? (
                <FirstFew key={`names-${q}-${kind}`} heading={kind ? KIND_HEADINGS[kind] : "Names"} count={things.length} atFirst={FIRST_NAMES} theme={theme}>
                  {(shown) => <ThingRows things={things.slice(0, shown)} />}
                </FirstFew>
              ) : null}

              {lists.length > 0 && !picking ? (
                <View style={styles.section}>
                  <Text style={styles.heading}>Lists</Text>
                  <ListRows lists={lists} />
                </View>
              ) : null}

              {texts.length > 0 && !picking ? (
                <FirstFew key={`texts-${q}`} heading="In your notes, not in an entry" count={texts.length} atFirst={FIRST_TEXTS} theme={theme}>
                  {(shown) => <TextHits hits={texts.slice(0, shown)} theme={theme} />}
                </FirstFew>
              ) : null}

              {picking ? (
                <PickEntries entries={entries} all={all.data} picks={picks} onPick={pick} />
              ) : (
                byMonth(entries).map((group) => (
                  <View key={group.month} style={styles.section}>
                    <Text style={styles.heading}>{formatMonth(group.month)}</Text>
                    {group.entries.map((entry) => (
                      <EntryCard key={entry.id} entry={entry} onTag={narrowToTag} />
                    ))}
                  </View>
                ))
              )}
              {log.hasNextPage ? (
                <View style={styles.more}>
                  <TextLink label={log.isFetchingNextPage ? "Loading…" : "Show more"} disabled={log.isFetchingNextPage} onPress={() => void log.fetchNextPage()} />
                </View>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>
      {picking ? <PickedBar picks={picks} elsewhere={elsewhere} forTag={forTag} onPick={pick} onDone={stopPicking} /> : null}
    </KeyboardAvoidingView>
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
    searchInput: { flex: 1, minWidth: 0, color: theme.text, fontSize: 17, paddingVertical: 15, ...noRing },
    ask: { backgroundColor: theme.accent, borderRadius: 14, paddingVertical: space.md, alignItems: "center" },
    askLabel: { color: theme.onAccent, fontSize: 16, fontWeight: "600" },
    pressed: { opacity: 0.8 },
    chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
    ways: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", rowGap: space.sm, columnGap: space.md },
    spinner: { marginVertical: space.xl },
    results: { gap: space.lg },
    stale: { gap: space.lg, opacity: 0.5 },
    section: { gap: space.sm },
    heading: { ...heading, color: theme.text },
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
