import { isDay, type ListItemDTO, type ListPageDTO, type PlaceData, type ThingDTO, UNKNOWN_DATE } from "@clio/schema";
import { Link } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { toNewThing } from "@/lib/draftThing";
import { formatDate, lastTime, onceWithoutDate } from "@/lib/format";
import { aboutItem } from "@/lib/lists";
import { space, type Theme, useTheme } from "@/lib/theme";
import { type MakeRoom, useRoomToType } from "@/lib/useBringUp";
import { Cover } from "./Cover";
import { ThingPicker } from "./ThingPicker";
import { describeHit } from "./ThingRow";
import { Field, TextLink } from "./ui";

/** A place in the list that something can move to: just before another item, or with null the end. */
export interface Move {
  label: string;
  before: string | null;
}

interface Props {
  listId: string;
  item: ListItemDTO;
  first: boolean;
  /** Its place on a ranked list. */
  rank: number | null;
  /** Asks what is needed to find its place, on a list that is ranked that way. */
  onPlace: (() => void) | undefined;
  /** Some of the list have a cover, so a book or show without one leaves its place empty. */
  covers: boolean;
  /** Ticks it off, or puts it back. Left out on a list that does not do that. */
  onTick: (() => void) | undefined;
  moves: Move[];
  things: readonly ThingDTO[];
  /** Its choices are showing. */
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Sends a change. The answer is the list as it is then. */
  run: (send: () => Promise<ListPageDTO>, then?: () => void) => void;
  busy: boolean;
  problem: string | null;
  onGrow: MakeRoom;
}

/** One thing on a list: what it is, what you said about it there, and what can be done with it. */
export function ListItem(props: Props) {
  const { item, rank, onTick, open, run, busy } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const { line, thing, maybeDone } = item;
  const done = onTick ? item.done : null;
  const provisional = item.against.length > 0;
  const about = aboutItem(item);
  const words = (
    <View style={styles.words}>
      <Text style={done ? styles.nameDone : styles.name}>{thing.name}</Text>
      {about ? <Text style={styles.muted}>{about}</Text> : null}
      {item.note ? <Text style={styles.note}>{item.note}</Text> : null}
      {item.suggestedBy ? <Text style={styles.muted}>Suggested by {item.suggestedBy.name}</Text> : null}
      {done ? <Text style={styles.muted}>Done {formatDate(done.date)}</Text> : thing.times > 0 && !maybeDone ? <Text style={styles.muted}>{describeHit(thing)}</Text> : null}
    </View>
  );

  return (
    <View style={props.first ? styles.item : styles.itemDivided}>
      <View style={styles.row}>
        {onTick ? (
          <Pressable
            onPress={onTick}
            disabled={busy}
            hitSlop={10}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: done !== null, disabled: busy }}
            accessibilityLabel={done ? `Put ${thing.name} back` : `Tick off ${thing.name}`}
            style={done ? styles.ticked : styles.tick}
          >
            {done ? <Text style={styles.check}>✓</Text> : null}
          </Pressable>
        ) : null}
        {rank === null ? null : (
          <Text style={styles.rank} accessibilityLabel={provisional ? `About number ${rank}` : `Number ${rank}`}>
            {provisional ? "~" : ""}
            {rank}
          </Text>
        )}
        {line === null ? (
          <Link href={{ pathname: "/thing/[id]", params: { id: thing.id } }} asChild>
            <Pressable style={styles.main} accessibilityRole="link" accessibilityLabel={`Open ${thing.name}. ${about}`}>
              {props.covers && thing.kind === "work" ? <Cover cover={thing.cover} width={40} /> : null}
              {words}
            </Pressable>
          </Link>
        ) : (
          // Plain words have no page. What can be done with them is all here.
          <View style={styles.main}>{words}</View>
        )}
        <Pressable
          onPress={() => props.onOpen(!open)}
          hitSlop={10}
          style={styles.more}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={open ? `Close the choices for ${thing.name}` : `Change ${thing.name} on this list`}
        >
          <Text style={styles.dots}>{open ? "×" : "⋯"}</Text>
        </Pressable>
      </View>

      {done?.entryId && isDay(done.date) ? (
        <Link href={{ pathname: "/day/[date]", params: { date: done.date } }} style={styles.link} accessibilityLabel={`The entry about ${thing.name}`}>
          See the entry ›
        </Link>
      ) : null}
      {maybeDone && onTick ? (
        <View style={styles.links}>
          <Text style={styles.asked}>
            {maybeDone.date === UNKNOWN_DATE ? onceWithoutDate(thing) : `${lastTime(thing)} ${formatDate(maybeDone.date)}`}.
          </Text>
          <TextLink label="Tick it off" onPress={onTick} disabled={busy} accessibilityLabel={`Tick off ${thing.name}${maybeDone.date === UNKNOWN_DATE ? "" : `, done ${formatDate(maybeDone.date)}`}`} />
          <TextLink
            label="Not yet"
            onPress={() => run(() => api.changeListItem(props.listId, item.id, { notBy: maybeDone.entryId }))}
            disabled={busy}
            accessibilityLabel={`${thing.name} is not done yet`}
          />
        </View>
      ) : null}
      {provisional && props.onPlace && !open ? (
        <View style={styles.links}>
          <Text style={styles.muted}>About here.</Text>
          <TextLink label="Find its place" onPress={props.onPlace} disabled={busy} accessibilityLabel={`Find the place of ${thing.name}`} />
        </View>
      ) : null}
      {open ? <Choices {...props} theme={theme} /> : null}
      {props.problem ? <Text style={styles.problem}>{props.problem}</Text> : null}
    </View>
  );
}

/** What can be said about something on a list, and where it can go. */
function Choices({ listId, item, things, moves, run, busy, theme, ...props }: Props & { theme: Theme }) {
  const styles = makeStyles(theme);
  const { thing, suggestedBy } = item;
  const known = thing.kind === "place" ? things.find(({ id }) => id === thing.id) : undefined;
  const itsCity = (item.data as PlaceData).city ?? "";
  const [line, setLine] = useState(item.line ?? "");
  const [note, setNote] = useState(item.note ?? "");
  const [city, setCity] = useState(itsCity);
  const [asking, setAsking] = useState(false);
  const room = useRoomToType(props.onGrow);
  const newCity = known !== undefined && city.trim() !== itsCity;
  const newLine = line.trim() !== "" && line.trim() !== (item.line ?? "");

  /** The note belongs to the list. The city belongs to the place, wherever that shows up. */
  async function save(): Promise<ListPageDTO> {
    if (known && newCity) {
      const { name, aliases, data } = known;
      await api.changeThing(known.id, { name, aliases, data: { ...data, city: city.trim() || undefined }, tags: item.tags });
    }
    return api.changeListItem(listId, item.id, { ...(newLine ? { line: line.trim() } : {}), note: note.trim() || null });
  }

  return (
    <View ref={room.part} style={styles.choices}>
      {item.line === null ? null : <Field label="What it says" value={line} onChangeText={setLine} maxLength={300} {...room.box} />}
      <Field label="Note" value={note} onChangeText={setNote} placeholder={item.line === null ? "Why it is on here, what to order" : "Anything to remember about it"} grow minHeight={46} maxLength={2000} {...room.box} />
      {known ? <Field label="City or town" value={city} onChangeText={setCity} maxLength={100} {...room.box} /> : null}
      {newCity || newLine || note.trim() !== (item.note ?? "") ? (
        <TextLink label="Save" onPress={() => run(save, () => props.onOpen(false))} disabled={busy} accessibilityLabel={`Save what you wrote about ${thing.name}`} />
      ) : null}
      {asking ? (
        <ThingPicker
          prompt="Who suggested it?"
          kinds={["person"]}
          things={things}
          onPick={(person) => {
            setAsking(false);
            run(() => api.changeListItem(listId, item.id, { suggestedBy: person.id, newThings: person.fresh ? [toNewThing(person)] : [] }));
          }}
          onCancel={() => setAsking(false)}
          onGrow={props.onGrow}
        />
      ) : (
        <View style={styles.links}>
          <TextLink label={suggestedBy ? "Someone else suggested it" : "Who suggested it?"} onPress={() => setAsking(true)} disabled={busy} />
          {suggestedBy ? <TextLink label="Nobody did" onPress={() => run(() => api.changeListItem(listId, item.id, { suggestedBy: null }))} disabled={busy} /> : null}
        </View>
      )}
      {moves.length > 0 ? (
        <View style={styles.links}>
          <Text style={styles.muted}>Move</Text>
          {moves.map(({ label, before }) => (
            <TextLink key={label} label={label} onPress={() => run(() => api.changeListItem(listId, item.id, { before }))} disabled={busy} accessibilityLabel={`Move ${thing.name} ${label}`} />
          ))}
        </View>
      ) : null}
      {props.onPlace ? (
        <View style={styles.links}>
          <TextLink label="Find its place" onPress={props.onPlace} disabled={busy} accessibilityLabel={`Find the place of ${thing.name}`} />
          {item.against.length > 0 ? (
            <TextLink label="It is right here" onPress={() => run(() => api.changeListItem(listId, item.id, { keep: true }), () => props.onOpen(false))} disabled={busy} accessibilityLabel={`${thing.name} is in the right place`} />
          ) : null}
        </View>
      ) : null}
      <TextLink label="Take it off the list" danger onPress={() => run(() => api.takeOffList(listId, item.id))} disabled={busy} accessibilityLabel={`Take ${thing.name} off the list`} />
    </View>
  );
}

function makeStyles(theme: Theme) {
  const item = { paddingVertical: space.md, gap: space.sm } as const;
  const tick = { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: theme.muted, alignItems: "center", justifyContent: "center" } as const;
  const name = { color: theme.text, fontSize: 16, fontWeight: "600" } as const;
  return StyleSheet.create({
    item,
    itemDivided: { ...item, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    row: { flexDirection: "row", alignItems: "center", gap: space.md },
    tick,
    ticked: { ...tick, borderColor: theme.accent, backgroundColor: theme.accent },
    check: { color: theme.onAccent, fontSize: 14, fontWeight: "700", lineHeight: 18 },
    rank: { color: theme.muted, fontSize: 16, fontWeight: "700", minWidth: 30, textAlign: "right" },
    main: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.md },
    words: { flex: 1, gap: 2 },
    name,
    nameDone: { ...name, color: theme.muted, textDecorationLine: "line-through" },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    note: { color: theme.text, fontSize: 14, lineHeight: 20 },
    more: { paddingHorizontal: space.xs },
    dots: { color: theme.muted, fontSize: 20, fontWeight: "700", lineHeight: 24 },
    links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
    link: { color: theme.accent, fontSize: 14, fontWeight: "600" },
    asked: { color: theme.text, fontSize: 14, lineHeight: 20 },
    choices: { gap: space.md, borderRadius: 12, backgroundColor: theme.background, padding: space.md },
    problem: { color: theme.danger, fontSize: 14, lineHeight: 20 },
  });
}
