import type { PersonData, ThingDTO, ThingKind, WorkMedium } from "@forget-me-not/schema";
import * as Crypto from "expo-crypto";
import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { type DraftThing, mediaInOrder, norm, thingOf } from "@/lib/draftThing";
import { KIND_CHIPS, KIND_WORDS, WORK_MEDIUM_WORDS, whatItIs, workWord } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { type MakeRoom, useRoomToType } from "@/lib/useBringUp";
import { Chip, TextLink } from "./ui";
import { LOOKUPS, useLookupMedia, WorkLookup } from "./WorkLookup";

/**
 * Finds someone or something already in the log, or offers to add a new one,
 * by name or by looking a title up. A new one is only handed over: it joins the
 * log when whatever it was picked for is saved.
 */
export function ThingPicker(props: {
  prompt: string;
  /** What may be picked. */
  kinds: readonly ThingKind[];
  /** Of several kinds, the one most likely meant. */
  first?: ThingKind;
  /** The kinds of work most likely meant. The others are not looked up. */
  likely?: readonly WorkMedium[];
  /** Of what is in the log, what is most likely meant: offered before anything is typed, and first after that. */
  fits?: (thing: ThingDTO) => boolean;
  /** What a new one of the likeliest kind is called, and what is known about it already. */
  startWith?: { word: string; data: Record<string, unknown> };
  things: readonly ThingDTO[];
  /** New ones that are not saved yet, which can be picked again. */
  pending?: readonly DraftThing[];
  /** What was picked before, and is not offered again. */
  taken?: ReadonlySet<string>;
  /** What to say about one of those when its name is typed. */
  takenNote?: string;
  /** Where this is. A dish is looked for and made there. */
  place?: DraftThing | null;
  onPick: (thing: DraftThing) => void;
  /** Told what is in the box, so that saving does not pass over a name that was typed and not picked. */
  onType?: (text: string) => void;
  /** Takes the words as they are, for what the log has no use for. Left out where only something in the log will do. */
  onWords?: (words: string) => void;
  onCancel: () => void;
  cancelLabel?: string;
  onGrow?: MakeRoom | undefined;
}) {
  const { kinds, taken, place = null, likely = [], fits = () => true, onWords } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const room = useRoomToType(props.onGrow);
  const [query, setQuery] = useState("");
  /** Where several kinds fit: set once "book, film or show" is picked, to ask which. */
  const [askingMedium, setAskingMedium] = useState(false);
  /** Set once the name is to be looked up, to what it would be. */
  const [looking, setLooking] = useState<WorkMedium | null>(null);
  const canLookUp = useLookupMedia();

  const q = norm(query);
  const main = kinds.length === 1 ? kinds[0] : props.first;
  const others = kinds.filter((kind) => kind !== main);

  // Things added a moment ago that are not saved yet can be picked again too.
  const known = new Set(props.things.map((thing) => thing.id));
  const pending = new Map((props.pending ?? []).filter((thing) => thing.fresh && !known.has(thing.id)).map((thing) => [thing.id, thing]));
  const all: ThingDTO[] = [
    ...props.things,
    ...[...pending.values()].map((thing) => ({ ...thing, aliases: [], data: thing.fresh?.data ?? {}, tags: [], place: null })),
  ].filter((thing) => kinds.includes(thing.kind));
  const candidates = all.filter((thing) => !taken?.has(thing.id));

  const named = (thing: ThingDTO) => norm(thing.name).includes(q) || thing.aliases.some((alias) => norm(alias).includes(q));
  const likelier = (thing: ThingDTO) => (fits(thing) ? 0 : 1);
  const here = (thing: ThingDTO) => (thing.kind === "dish" && place && thing.place?.id === place.id ? 0 : 1);
  const starts = (thing: ThingDTO) => (q !== "" && norm(thing.name).startsWith(q) ? 0 : 1);
  // Whoever you know comes before an author you once read.
  const isFamous = (thing: ThingDTO) => thing.kind === "person" && (thing.data as PersonData).public === true;
  const matches = candidates
    .filter((thing) => (q === "" ? fits(thing) : named(thing)))
    .sort((a, b) => likelier(a) - likelier(b) || here(a) - here(b) || starts(a) - starts(b) || Number(isFamous(a)) - Number(isFamous(b)) || a.name.localeCompare(b.name));
  const shown = matches.slice(0, 8);
  const there = q === "" ? [] : all.filter((thing) => taken?.has(thing.id) && named(thing)).slice(0, 3);

  /** Things of this kind that already go by exactly this name. A dish only counts at the same place. */
  function sameNamed(kind: ThingKind): ThingDTO[] {
    return all.filter(
      (thing) =>
        thing.kind === kind &&
        (kind !== "dish" || (thing.place?.id ?? null) === (place?.id ?? null)) &&
        (norm(thing.name) === q || thing.aliases.some((alias) => norm(alias) === q)),
    );
  }

  function pickNew(kind: ThingKind, data: Record<string, unknown> = {}) {
    props.onPick({
      id: Crypto.randomUUID(),
      kind,
      name: query.trim(),
      fresh: { data: { ...(kind === main ? props.startWith?.data : {}), ...data }, allowSameName: sameNamed(kind).length > 0 },
    });
  }

  const lookUpAs = canLookUp.filter((medium) => likely.length === 0 || likely.includes(medium));
  const wordFor = (kind: ThingKind) => (kind === main ? props.startWith?.word : undefined) ?? KIND_WORDS[kind];

  return (
    <View ref={room.part} style={styles.picker} onLayout={room.makeRoom}>
      <View style={styles.head}>
        <Text style={styles.prompt}>{props.prompt}</Text>
        <TextLink label={props.cancelLabel ?? "Cancel"} onPress={props.onCancel} />
      </View>
      <TextInput
        style={styles.search}
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          props.onType?.(text);
          setAskingMedium(false);
          setLooking(null);
        }}
        placeholder="Type a name"
        placeholderTextColor={theme.muted}
        accessibilityLabel={props.prompt}
        // Quick to go on with: "Passport", Enter, "Charger", Enter.
        onSubmitEditing={() => (onWords && !main && q !== "" && !matches.some((thing) => norm(thing.name) === q) ? onWords(query.trim()) : undefined)}
        submitBehavior="submit"
        autoFocus
        autoCorrect={false}
        maxLength={200}
        {...room.box}
      />

      {shown.map((thing) => (
        <Pressable
          key={thing.id}
          style={styles.result}
          onPress={() => props.onPick(pending.get(thing.id) ?? { id: thing.id, kind: thing.kind, name: thing.name })}
          accessibilityRole="button"
          accessibilityLabel={`Choose ${thing.name}`}
        >
          <Text style={styles.resultName}>{thing.name}</Text>
          <Text style={styles.resultNote}>
            {[
              kinds.length > 1 ? whatItIs(thing) : isFamous(thing) ? "famous" : null,
              thing.place ? `at ${thing.place.name}` : null,
              thing.aliases.length > 0 ? `also ${thing.aliases.join(", ")}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </Pressable>
      ))}
      {matches.length > shown.length ? <Text style={styles.resultNote}>Keep typing to narrow it down.</Text> : null}
      {there.map((thing) => (
        <View key={thing.id} style={styles.result}>
          <Text style={styles.resultTaken}>{thing.name}</Text>
          <Text style={styles.resultNote}>{props.takenNote ?? "Already picked"}</Text>
        </View>
      ))}
      {q !== "" && matches.length === 0 && there.length === 0 && !(onWords && !main) ? <Text style={styles.resultNote}>Nothing in your log by that name yet.</Text> : null}
      {q === "" && candidates.length === 0 ? <Text style={styles.resultNote}>Type a name to add the first one.</Text> : null}

      {q !== "" && onWords && !main && !askingMedium ? (
        <Pressable style={styles.result} onPress={() => onWords(query.trim())} accessibilityRole="button">
          <Text style={styles.resultNew}>Add "{query.trim()}"</Text>
          <Text style={styles.resultNote}>Just the words, for what your log has no use for.</Text>
        </Pressable>
      ) : null}
      {q === "" ? null : main === "work" || askingMedium ? (
        <View style={styles.options}>
          {lookUpAs.map((medium) =>
            looking === medium ? (
              <WorkLookup key={medium} words={query.trim()} medium={medium} onPick={(hit) => props.onPick(thingOf(hit, props.things))} />
            ) : (
              <Pressable key={medium} style={styles.result} onPress={() => setLooking(medium)} accessibilityRole="button">
                <Text style={styles.resultNew}>
                  Look up "{query.trim()}" as a {workWord(medium)}
                </Text>
                <Text style={styles.resultNote}>
                  Adds its {LOOKUPS[medium]?.brings} from {LOOKUPS[medium]?.from}.
                </Text>
              </Pressable>
            ),
          )}
          <Text style={styles.optionLabel}>
            {lookUpAs.length > 0 ? `Or add "${query.trim()}" as it is. It is a…` : `New: "${query.trim()}" is a…`}
          </Text>
          <View style={styles.chips}>
            {mediaInOrder(likely).map((medium) => (
              <Chip key={medium} label={WORK_MEDIUM_WORDS[medium]} onPress={() => pickNew("work", { medium })} />
            ))}
          </View>
        </View>
      ) : main ? (
        <Pressable style={styles.result} onPress={() => pickNew(main)} accessibilityRole="button">
          <Text style={styles.resultNew}>
            {sameNamed(main).length > 0
              ? `Add a different ${wordFor(main)} also called "${query.trim()}"`
              : `Add "${query.trim()}" as a new ${wordFor(main)}`}
          </Text>
          {main === "dish" && place ? <Text style={styles.resultNote}>It will belong to {place.name}.</Text> : null}
        </Pressable>
      ) : null}
      {q !== "" && main && onWords && others.length === 0 ? (
        <Pressable style={styles.result} onPress={() => onWords(query.trim())} accessibilityRole="button">
          <Text style={styles.resultNew}>Only write "{query.trim()}"</Text>
          <Text style={styles.resultNote}>Just the words, for what your log has no use for.</Text>
        </Pressable>
      ) : null}
      {q !== "" && others.length > 0 && !askingMedium ? (
        <View style={styles.options}>
          <Text style={styles.optionLabel}>{main ? "Or it is something else:" : onWords ? "Or something for your log. It is a…" : `New: "${query.trim()}" is a…`}</Text>
          <View style={styles.chips}>
            {others.map((kind) => (
              <Chip key={kind} label={KIND_CHIPS[kind]} onPress={() => (kind === "work" ? setAskingMedium(true) : pickNew(kind))} />
            ))}
            {main && onWords ? <Chip label="Just the words" onPress={() => onWords(query.trim())} /> : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    picker: { borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: space.md, gap: space.sm },
    head: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.md },
    prompt: { color: theme.muted, fontSize: 14, flex: 1 },
    search: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.background,
      color: theme.text,
      borderRadius: 12,
      paddingHorizontal: space.md,
      paddingVertical: space.sm + 2,
      fontSize: 16,
    },
    result: { paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    resultName: { color: theme.text, fontSize: 16 },
    resultTaken: { color: theme.muted, fontSize: 16 },
    resultNew: { color: theme.accent, fontSize: 16, fontWeight: "600" },
    resultNote: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    options: { gap: space.xs },
    optionLabel: { color: theme.muted, fontSize: 14 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  });
}
