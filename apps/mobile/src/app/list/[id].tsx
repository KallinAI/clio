import { belongsOn, type ListItemAdd, type ListItemDTO, type ListPageDTO, type SameNameProblem, THING_KINDS, UNKNOWN_DATE } from "@clio/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { ListForm } from "@/components/ListForm";
import { ListItem, type Move } from "@/components/ListItem";
import { Placing } from "@/components/Placing";
import { SameName } from "@/components/SameName";
import { ThingPicker } from "@/components/ThingPicker";
import { Chip, TextLink } from "@/components/ui";
import { ApiError, api } from "@/lib/api";
import { type DraftThing, toNewThing } from "@/lib/draftThing";
import { today } from "@/lib/format";
import { type Facet, facetGroups, fitsIn, howMany, pickerFor, ranksByAsking } from "@/lib/lists";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { type MakeRoom, useBringUp } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";

/** From this many things on, a list can be searched and narrowed down. Fewer are seen at a glance. */
const LONG = 6;
/** How many choices of one group to show before "More". */
const FIRST_FACETS = 10;

export default function ListScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = typeof params.id === "string" ? params.id : "";
  const theme = useTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const hasBack = useHasBack();
  const headerHeight = useHeaderHeight();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const bringUp = useBringUp(scroller);
  const page = useQuery({ queryKey: ["log", "list", id], queryFn: () => api.list(id), enabled: id !== "" });

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scroller}
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={page.isRefetching && !page.isPending} onRefresh={() => void page.refetch()} tintColor={theme.muted} />}
      >
        <Stack.Screen options={{ title: page.data?.name ?? "" }} />
        {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
        {page.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
        {page.error ? (
          <View style={styles.section}>
            <Text style={styles.problem}>{page.error.message}</Text>
            <TextLink label="Try again" onPress={() => void page.refetch()} />
          </View>
        ) : null}
        {page.data ? <List key={id} list={page.data} theme={theme} onGrow={bringUp} onDeleted={() => (hasBack ? router.back() : router.replace("/lists"))} /> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Whether questions can find out where something goes. Plain words are moved by hand, and nothing is compared with them. */
const canBePlaced = (list: ListPageDTO, item: ListItemDTO) => ranksByAsking(list) && item.line === null && list.items.some(({ id, line }) => id !== item.id && line === null);

/** A change to the list, and which thing on it that is about, to say there when it did not work. */
interface Change {
  item?: string;
  send: () => Promise<ListPageDTO>;
}

function List({ list, theme, onGrow, onDeleted }: { list: ListPageDTO; theme: Theme; onGrow: MakeRoom; onDeleted: () => void }) {
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const things = useQuery({ queryKey: ["things"], queryFn: api.things });
  const [settings, setSettings] = useState(false);
  const [adding, setAdding] = useState(list.items.length === 0);
  /** What was added last, to take back, and how many so far: each one starts the box for a name afresh. */
  const [added, setAdded] = useState<{ item: string; name: string; count: number } | null>(null);
  /** Something new whose name is in the log already, and the question that raises. */
  const [asked, setAsked] = useState<{ thing: DraftThing; about: SameNameProblem["sameName"] } | null>(null);
  const [openItem, setOpenItem] = useState<string | null>(null);
  /** What is being given its place, on a ranked list. */
  const [placing, setPlacing] = useState<{ item: ListItemDTO; start: "found" | "compare"; added: boolean } | null>(null);
  /** Ticked off since this page was opened. They stay where they are, so that a slip of the finger is easy to put right. */
  const [justDone, setJustDone] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [picked, setPicked] = useState<Facet[]>([]);
  const [narrowing, setNarrowing] = useState(false);
  const [allOf, setAllOf] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);

  const change = useMutation({
    mutationFn: ({ send }: Change) => send(),
    onSuccess: (page) => {
      client.setQueryData(["log", "list", list.id], page);
      // Whatever else shows lists: the start page, a search, an answer. The list itself is up to date already.
      void client.invalidateQueries({ queryKey: ["log"], predicate: ({ queryKey }) => queryKey[1] !== "list" });
      for (const key of ["things", "thing", "day"]) void client.invalidateQueries({ queryKey: [key] });
    },
  });
  const problemOf = (item: string | undefined) => (change.error && change.variables.item === item ? change.error.message : null);

  function put(name: string, what: ListItemAdd, onSameName?: (about: SameNameProblem["sameName"]) => void) {
    const item = Crypto.randomUUID();
    setAsked(null);
    change.mutate(
      { send: () => api.addToList(list.id, item, what) },
      {
        onSuccess: (page) => {
          const its = page.items.find(({ id }) => id === item);
          if (its && canBePlaced(page, its)) {
            // Where it goes is the next question, and the box to type in would be in its way.
            setAdding(false);
            setAdded(null);
            setPlacing({ item: its, start: "found", added: true });
          } else setAdded({ item, name, count: (added?.count ?? 0) + 1 });
        },
        onError: (error) => {
          if (!(onSameName && error instanceof ApiError && error.sameName)) return;
          onSameName(error.sameName);
          change.reset();
        },
      },
    );
  }
  const add = (thing: DraftThing) => put(thing.name, { thingId: thing.id, newThings: thing.fresh ? [toNewThing(thing)] : [] }, (about) => setAsked({ thing, about }));

  /** A place that is settled becomes a question again, about how you found it first when that is not known. */
  function place(item: ListItemDTO) {
    const ask = () => {
      setAdding(false);
      setOpenItem(null);
      setPlacing({ item, start: item.reaction ? "compare" : "found", added: false });
    };
    if (item.against.length > 0) ask();
    else change.mutate({ item: item.id, send: () => api.changeListItem(list.id, item.id, { afresh: true }) }, { onSuccess: ask });
  }

  function tick(item: ListItemDTO) {
    const { maybeDone } = item;
    // An entry since then knows when it was, and the list leads back to it.
    // An entry without a date does not say when it was done, so it is done as of today.
    const done = item.done ? null : maybeDone ? { date: maybeDone.date === UNKNOWN_DATE ? today() : maybeDone.date, entryId: maybeDone.entryId } : { date: today() };
    change.mutate({ item: item.id, send: () => api.changeListItem(list.id, item.id, { done }) }, { onSuccess: () => setJustDone(done ? [...justDone, item.id] : justDone.filter((id) => id !== item.id)) });
  }

  const isDone = (item: ListItemDTO) => list.ticksOff && item.done !== null && !justDone.includes(item.id);
  const left = list.items.filter((item) => !isDone(item));
  const done = list.items.filter(isDone).sort((a, b) => (b.done?.date ?? "").localeCompare(a.done?.date ?? ""));

  const long = list.items.length >= LONG;
  const groups = long ? facetGroups(left) : [];
  const narrowed = long && (typed.trim() !== "" || picked.length > 0);
  const fits = (item: ListItemDTO) => !narrowed || fitsIn(item, picked, typed);
  const shown = left.filter(fits);
  const shownDone = done.filter(fits);
  const isPicked = (facet: Facet) => picked.some(({ group, value }) => group === facet.group && value === facet.value);
  const pick = (facet: Facet) => setPicked([...picked.filter(({ group }) => group !== facet.group), ...(isPicked(facet) ? [] : [facet])]);

  /** Up and down go by what is on the page: with the list narrowed down, up is above the one shown before it. */
  function movesOf(index: number): Move[] {
    const [above, below, top] = [shown[index - 1], shown[index + 1], left[0]];
    const moves: Move[] = [];
    if (above) moves.push({ label: "up", before: above.id });
    if (below) moves.push({ label: "down", before: list.items[list.items.indexOf(below) + 1]?.id ?? null });
    if (top && index > 1) moves.push({ label: "to the top", before: top.id });
    if (index < shown.length - 2) moves.push({ label: "to the end", before: null });
    return moves;
  }

  const covers = list.items.some(({ thing }) => thing.cover);
  const rows = (items: ListItemDTO[], movable: boolean) => (
    <View style={styles.card}>
      {items.map((item, index) => (
        <ListItem
          key={item.id}
          listId={list.id}
          item={item}
          first={index === 0}
          rank={list.ranked && movable ? left.indexOf(item) + 1 : null}
          covers={covers}
          onTick={list.ticksOff ? () => tick(item) : undefined}
          onPlace={canBePlaced(list, item) ? () => place(item) : undefined}
          moves={movable ? movesOf(index) : []}
          things={things.data ?? []}
          open={openItem === item.id}
          onOpen={(open) => setOpenItem(open ? item.id : null)}
          run={(send, then) => change.mutate({ item: item.id, send }, then ? { onSuccess: then } : undefined)}
          busy={change.isPending}
          problem={problemOf(item.id)}
          onGrow={onGrow}
        />
      ))}
    </View>
  );

  if (settings) return <ListForm list={list} onSaved={() => setSettings(false)} onCancel={() => setSettings(false)} onDeleted={onDeleted} />;

  const addProblem = problemOf(undefined);
  return (
    <>
      <View style={styles.top}>
        <Text style={styles.name}>{list.name}</Text>
        {list.description ? <Text style={styles.body}>{list.description}</Text> : null}
        <View style={styles.links}>
          <Text style={styles.muted}>{howMany(list)}</Text>
          <TextLink label="Change" onPress={() => setSettings(true)} accessibilityLabel="Change this list" />
        </View>
      </View>

      {adding ? (
        <ThingPicker
          key={added?.count}
          prompt={`What goes on “${list.name}”?`}
          kinds={THING_KINDS}
          {...pickerFor(list.suggests)}
          fits={(thing) => belongsOn(list.suggests, thing)}
          things={things.data ?? []}
          taken={new Set(list.items.map(({ thing }) => thing.id))}
          takenNote="Already on this list"
          onPick={add}
          onWords={(line) => put(line, { line })}
          onCancel={() => {
            setAdding(false);
            setAsked(null);
            setAdded(null);
          }}
          cancelLabel="Close"
          onGrow={onGrow}
        />
      ) : (
        <>
          {placing ? (
            <Placing
              key={`${placing.item.id} ${placing.start}`}
              list={list}
              thing={placing.item.thing}
              itemId={placing.item.id}
              reaction={placing.item.reaction}
              start={placing.start}
              {...(placing.added ? { instead: "undo" } : {})}
              onClose={() => setPlacing(null)}
              onGrow={onGrow}
            />
          ) : null}
          <BigButton
            label={placing?.added ? "Add another" : "Add something"}
            onPress={() => {
              setPlacing(null);
              setAdding(true);
            }}
            quiet={list.items.length > 0}
          />
        </>
      )}
      {asked?.about.map((item) => (
        <SameName key={item.id} item={item} onExisting={add} onNew={() => add({ ...asked.thing, fresh: { data: {}, ...asked.thing.fresh, allowSameName: true } })} />
      ))}
      {adding && added && list.items.some(({ id }) => id === added.item) ? (
        <View style={styles.added}>
          <Text style={styles.addedText}>“{added.name}” is on the list.</Text>
          <TextLink label="Undo" onPress={() => change.mutate({ send: () => api.takeOffList(list.id, added.item) })} disabled={change.isPending} accessibilityLabel={`Take ${added.name} off again`} />
        </View>
      ) : null}
      {addProblem ? <Text style={styles.problem}>{addProblem}</Text> : null}

      {long ? (
        <View style={styles.section}>
          <TextInput
            style={styles.search}
            value={typed}
            onChangeText={setTyped}
            placeholder="Find on this list"
            placeholderTextColor={theme.muted}
            accessibilityLabel="Find on this list"
            autoCorrect={false}
            maxLength={100}
          />
          <View style={styles.chips}>
            {picked.map((facet) => (
              <Chip key={facet.group} label={`${facet.label} ×`} selected onPress={() => pick(facet)} accessibilityLabel={`Not only ${facet.label}`} />
            ))}
            {groups.length > 0 ? <TextLink label={narrowing ? "Hide the choices" : "Narrow it down"} onPress={() => setNarrowing(!narrowing)} /> : null}
          </View>
          {narrowing
            ? groups.map(({ group, facets }) => (
                <View key={group} style={styles.facets}>
                  <Text style={styles.label}>{group}</Text>
                  <View style={styles.chips}>
                    {(allOf === group ? facets : facets.slice(0, FIRST_FACETS)).map((facet) => (
                      <Chip
                        key={facet.value}
                        label={`${facet.label} ${facet.count}`}
                        selected={isPicked(facet)}
                        onPress={() => pick(facet)}
                        accessibilityLabel={`Only ${facet.label}, ${facet.count}`}
                      />
                    ))}
                    {facets.length > FIRST_FACETS && allOf !== group ? <TextLink label="More" onPress={() => setAllOf(group)} accessibilityLabel={`More under ${group}`} /> : null}
                  </View>
                </View>
              ))
            : null}
        </View>
      ) : null}

      {shown.length > 0 ? rows(shown, true) : null}
      {shown.length === 0 && narrowed ? <Text style={styles.muted}>{shownDone.length > 0 ? "Only among what is done." : "Nothing on this list fits that."}</Text> : null}
      {shown.length === 0 && !narrowed && done.length > 0 ? <Text style={styles.muted}>Everything on it is done.</Text> : null}

      {shownDone.length > 0 ? (
        <View style={styles.section}>
          <TextLink label={showDone ? "Hide what is done" : `Done: ${shownDone.length}`} onPress={() => setShowDone(!showDone)} accessibilityLabel={showDone ? "Hide what is done" : `Show what is done, ${shownDone.length}`} />
          {showDone ? rows(shownDone, false) : null}
        </View>
      ) : null}
    </>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    spinner: { marginVertical: space.xl },
    top: { gap: space.xs },
    name: { color: theme.text, fontSize: 28, fontWeight: "700" },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    section: { gap: space.sm },
    facets: { gap: space.xs },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
    added: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, backgroundColor: theme.chip, borderRadius: 14, padding: space.md },
    addedText: { color: theme.text, fontSize: 15, lineHeight: 21, flexShrink: 1 },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: space.md, paddingVertical: space.xs },
    search: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      color: theme.text,
      borderRadius: 12,
      paddingHorizontal: space.md,
      paddingVertical: space.sm + 2,
      fontSize: 16,
    },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
