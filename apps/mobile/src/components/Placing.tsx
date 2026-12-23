import type { ListItemChange, ListItemDTO, ListPageDTO, Reaction, ThingSummary } from "@clio/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Link } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { REACTION_CHOICES, whatYouDid } from "@/lib/format";
import { aboutItem } from "@/lib/lists";
import { space, type Theme, useTheme } from "@/lib/theme";
import type { MakeRoom } from "@/lib/useBringUp";
import { Chip, TextLink } from "./ui";

/** Answers before it is left at a guess: a new one has a place in four taps or fewer. */
const MOST = 4;

/** How you found it, whether it stays after doing it again, or which of two was better. Null for the most telling one to compare it with. */
type Question = "found" | "again" | { with: string | null };

/**
 * Finds the place of something on a ranked list with a few questions. Each
 * answer is saved and moves it right away, so stopping halfway is fine: its
 * place is a guess then, to be asked about another time.
 */
export function Placing(props: {
  list: { id: string; name: string };
  thing: ThingSummary;
  /** Null when it is not on the list yet. The first answer puts it there. */
  itemId: string | null;
  /** The entry it came up in, which says how you found it from then on. */
  entryId?: string | null;
  /** How you found it, as far as is known. */
  reaction?: Reaction | null;
  start: "found" | "again" | "compare";
  /** What the first question offers instead of an answer: that it does not go on this list, or to undo that it was put there. */
  instead?: "leave out" | "undo";
  /** How many answers to ask for, when not the usual few. */
  most?: number;
  /** Told once there was an answer. */
  onBegin?: () => void;
  onClose: () => void;
  onGrow?: MakeRoom;
}) {
  const { list, thing, entryId = null, instead } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const part = useRef<ComponentRef<typeof View>>(null);
  const page = useQuery({ queryKey: ["log", "list", list.id], queryFn: () => api.list(list.id) });
  // Made up once, so that sending the first answer again does not put it there twice.
  const [itemId] = useState(() => props.itemId ?? Crypto.randomUUID());
  /** What was asked so far, the last one now. A slip of the finger is put right by going back and answering again. */
  const [asked, setAsked] = useState<Question[]>([props.start === "compare" ? { with: null } : props.start]);
  const [most, setMost] = useState(props.most ?? MOST);
  /** Items it could not be compared with. */
  const [cannotSay, setCannotSay] = useState<string[]>([]);

  const items = page.data?.items ?? [];
  const at = items.findIndex(({ id }) => id === itemId);
  const item = items[at];
  /** What it can be moved past. Plain words have no place of their own to compare with. */
  const above = items.slice(0, Math.max(at, 0)).findLast(({ line }) => line === null);
  const below = items.slice(at + 1).find(({ line }) => line === null);
  const question = asked.at(-1);
  const answers = asked.length - 1;
  const next = item?.against.find((id) => !cannotSay.includes(id));
  const other = typeof question === "object" ? items.find(({ id }) => id === (question.with ?? next)) : undefined;

  const answer = useMutation({
    mutationFn: (change: ListItemChange) =>
      item || !change.found ? api.changeListItem(list.id, itemId, change) : api.addToList(list.id, itemId, { thingId: thing.id, found: change.found }),
    onSuccess: (now) => {
      keep(now);
      // The question that was answered, by name, so that going back asks the same one.
      setAsked([...asked.slice(0, -1), other ? { with: other.id } : (question ?? "found"), { with: null }]);
      props.onBegin?.();
    },
  });
  const takeAway = useMutation({
    mutationFn: async () => {
      if (item) keep(await api.takeOffList(list.id, itemId));
      if (instead === "leave out") await api.leaveOut(list.id, thing.id);
    },
    onSuccess: () => {
      refresh();
      props.onClose();
    },
  });
  const later = useMutation({ mutationFn: () => api.changeListItem(list.id, itemId, { later: true }), onSuccess: keep });
  const busy = answer.isPending || takeAway.isPending;
  const problem = answer.error ?? takeAway.error ?? page.error;

  function keep(now: ListPageDTO) {
    client.setQueryData(["log", "list", list.id], now);
    refresh();
  }
  function refresh() {
    for (const key of ["log", "thing", "day"]) void client.invalidateQueries({ queryKey: [key] });
  }
  function leave() {
    // Asked about again some other evening, not right away.
    if (props.start === "compare" && answers === 0 && item) later.mutate();
    props.onClose();
  }
  const compare = (was: "better" | "worse" | "same", neighbor?: ListItemDTO) => {
    const compared = neighbor ?? other;
    if (compared) answer.mutate({ compared: { with: compared.id, was }, ...(neighbor ? { afresh: true } : {}) });
  };

  if (page.isPending) return null;
  const rank = item ? `${item.against.length > 0 ? "about " : ""}number ${at + 1}` : "";
  const toList = (
    <Link href={{ pathname: "/list/[id]", params: { id: list.id } }} style={styles.link}>
      {list.name}
    </Link>
  );
  const back = asked.length > 1 ? <TextLink label="Back" onPress={() => setAsked(asked.slice(0, -1))} disabled={busy} accessibilityLabel="Back to the question before" /> : null;
  const over = typeof question === "object" && question.with === null && (!other || answers >= most);

  return (
    <View ref={part} style={over ? styles.over : styles.card} onLayout={() => (part.current ? props.onGrow?.(part.current, true) : undefined)}>
      {question === "found" ? (
        <>
          <Text style={styles.body}>
            {instead === "leave out" ? (
              <>
                “{thing.name}” could go on {toList}. How was it?
              </>
            ) : (
              <>How was “{thing.name}”?</>
            )}
          </Text>
          <View style={styles.chips}>
            {REACTION_CHOICES.map(({ value, label }) => (
              <Chip
                key={value}
                label={label}
                selected={(item?.reaction ?? props.reaction) === value}
                onPress={() => (busy ? undefined : answer.mutate({ found: { reaction: value, ...(entryId ? { entryId } : {}) } }))}
                accessibilityLabel={`${label}: ${thing.name}`}
              />
            ))}
          </View>
          <View style={styles.links}>
            {instead ? (
              <TextLink
                label={instead === "undo" ? "Take it off again" : "Not on this list"}
                onPress={() => takeAway.mutate()}
                disabled={busy}
                accessibilityLabel={instead === "undo" ? `Take ${thing.name} off again` : `${thing.name} does not go on ${list.name}`}
              />
            ) : null}
            <TextLink label={instead === "undo" ? "Leave it at the end" : "Later"} onPress={leave} disabled={busy} />
          </View>
        </>
      ) : null}

      {question === "again" && item ? (
        <>
          <Text style={styles.body}>
            {whatYouDid(item.thing)} “{thing.name}”, {rank} on {toList}. Is that still its place?
          </Text>
          <View style={styles.chips}>
            <Chip label="Keep it there" onPress={() => (busy ? undefined : answer.mutate({ keep: true }))} accessibilityLabel={`Keep ${thing.name} where it is`} />
            {above ? <Chip label="Move it up" onPress={() => (busy ? undefined : compare("better", above))} accessibilityLabel={`Move ${thing.name} up`} /> : null}
            {below ? <Chip label="Move it down" onPress={() => (busy ? undefined : compare("worse", below))} accessibilityLabel={`Move ${thing.name} down`} /> : null}
          </View>
          <View style={styles.links}>
            <TextLink label="Later" onPress={leave} disabled={busy} />
          </View>
        </>
      ) : null}

      {typeof question === "object" && other && !over && item ? (
        <>
          <Text style={styles.body}>Which was better?</Text>
          <View style={styles.two}>
            <One item={item} onPress={() => compare("better")} busy={busy} styles={styles} />
            <One item={other} onPress={() => compare("worse")} busy={busy} styles={styles} />
          </View>
          <View style={styles.links}>
            <TextLink label="About the same" onPress={() => compare("same")} disabled={busy} />
            <TextLink
              label="Can't say"
              onPress={() => {
                setCannotSay([...cannotSay, other.id]);
                setAsked([...asked.slice(0, -1), { with: null }]);
              }}
              disabled={busy}
            />
            {back}
            <TextLink label={answers === 0 ? "Later" : "Enough"} onPress={leave} disabled={busy} />
          </View>
          <Text style={styles.muted}>
            “{thing.name}” is {rank} on {toList}.
          </Text>
        </>
      ) : null}

      {over && item ? (
        <>
          <Text style={styles.muted}>
            “{thing.name}” is {rank} on {toList}.
          </Text>
          <View style={styles.links}>
            {next ? <TextLink label="One more question" onPress={() => setMost(answers + 1)} accessibilityLabel={`One more question about ${thing.name}`} /> : null}
            {back}
            <TextLink label="Done" onPress={props.onClose} accessibilityLabel={`Done with ${thing.name}`} />
          </View>
        </>
      ) : null}
      {problem ? <Text style={styles.problem}>{problem.message}</Text> : null}
    </View>
  );
}

/** One of the two, as a button that says it was the better one. */
const One = ({ item, onPress, busy, styles }: { item: ListItemDTO; onPress: () => void; busy: boolean; styles: ReturnType<typeof makeStyles> }) => (
  <Pressable
    onPress={onPress}
    disabled={busy}
    accessibilityRole="button"
    accessibilityLabel={`${item.thing.name} was better`}
    accessibilityState={{ disabled: busy }}
    style={({ pressed }) => (pressed || busy ? styles.onePressed : styles.one)}
  >
    <Text style={styles.name}>{item.thing.name}</Text>
    <Text style={styles.about}>{aboutItem(item)}</Text>
  </Pressable>
);

function makeStyles(theme: Theme) {
  const card = { backgroundColor: theme.surface, borderColor: theme.accent, borderWidth: 1.5, borderRadius: 16, padding: space.lg, gap: space.md } as const;
  const one = { flex: 1, backgroundColor: theme.chip, borderRadius: 14, padding: space.md, gap: 2, minHeight: 68, justifyContent: "center" } as const;
  return StyleSheet.create({
    card,
    over: { ...card, borderColor: theme.border, borderWidth: 1, gap: space.sm },
    body: { color: theme.text, fontSize: 16, lineHeight: 23, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    link: { color: theme.accent, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
    two: { flexDirection: "row", gap: space.sm },
    one,
    onePressed: { ...one, opacity: 0.6 },
    name: { color: theme.text, fontSize: 16, fontWeight: "600", textAlign: "center" },
    about: { color: theme.muted, fontSize: 13, lineHeight: 18, textAlign: "center" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
