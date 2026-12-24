import { type ThingDTO, type ThingKind, valueText } from "@forget-me-not/schema";
import * as Crypto from "expo-crypto";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { type DraftThing, norm } from "@/lib/draftThing";
import { space, type Theme, useTheme } from "@/lib/theme";
import type { MakeRoom } from "@/lib/useBringUp";
import { useDetailsOf } from "@/lib/useDetailsOf";
import { ThingPicker } from "./ThingPicker";
import { Chip, Field, TextLink } from "./ui";

/** What an entry being written says for a detail of one of its tags. */
export interface DraftValue {
  key: string;
  tag: string;
  /** The name of the detail. */
  detail: string;
  thing: DraftThing | null;
  words: string | null;
  /** Which of several things with that tag it is said of: the scarf, or the record. */
  set: number;
}

const ASKS: Record<ThingKind, string> = { person: "Who?", place: "Where?", dish: "Which dish or drink?", work: "Which book, film or show?" };

/** How the writer is named where a detail asks for a person. */
const ME = "me";

/** One of several things with a tag, with fields of its own. */
interface Shown {
  tag: string;
  set: number;
}

/** The details of the tags an entry has, each with room for what the entry says there. One that tells of several presents has them once for each. */
export function TagDetails(props: {
  tags: string[];
  values: DraftValue[];
  onChange: (values: DraftValue[]) => void;
  things: ThingDTO[];
  /** New ones on this entry that are not saved yet. */
  pending: DraftThing[];
  /** Told what is typed into the box for a name, and with nothing once that is closed. */
  onType: (text: string) => void;
  onGrow?: MakeRoom;
}) {
  const { values } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [adding, open] = useState<string | null>(null);
  const setAdding = (key: string | null) => {
    props.onType("");
    open(key);
  };
  // Emptying the last box of one does not take its boxes away.
  const [kept, keep] = useState<Shown[]>([]);
  const detailsOf = useDetailsOf();
  const tags = props.tags.filter((tag, at) => props.tags.findIndex((one) => norm(one) === norm(tag)) === at && detailsOf(tag).length > 0);

  const isOf = (tag: string) => (one: { tag: string }) => norm(one.tag) === norm(tag);
  const setsOf = (tag: string) => {
    const sets = [...new Set([...values, ...kept].filter(isOf(tag)).map(({ set }) => set))].sort((a, b) => a - b);
    return sets.length > 0 ? sets : [0];
  };
  const shown = () => tags.flatMap((tag) => setsOf(tag).map((set): Shown => ({ tag, set })));
  const onChange = (next: DraftValue[]) => {
    keep(shown());
    props.onChange(next);
  };
  const put = (tag: string, set: number, detail: string, what: Partial<Pick<DraftValue, "thing" | "words">>) => {
    setAdding(null);
    onChange([...values, { key: Crypto.randomUUID(), tag, detail, thing: null, words: null, set, ...what }]);
  };
  const addSet = (tag: string) => keep([...shown(), { tag, set: Math.max(...setsOf(tag)) + 1 }]);
  const takeOut = (tag: string, set: number) => {
    const isIt = (one: Shown) => isOf(tag)(one) && one.set === set;
    keep(shown().filter((one) => !isIt(one)));
    props.onChange(values.filter((value) => !isIt(value)));
  };

  return tags.map((tag) => {
    const sets = setsOf(tag);
    const isFilled = values.some((value) => isOf(tag)(value) && value.set === sets.at(-1) && valueText(value).trim() !== "");
    return (
      <View key={norm(tag)} style={styles.card}>
        <Text style={styles.tag}>#{tag}</Text>
        {sets.map((set, at) => {
          const own = values.filter((value) => isOf(tag)(value) && value.set === set);
          const which = sets.length > 1 ? `, ${at + 1} of ${sets.length}` : "";
          return (
            <View key={set} style={at > 0 ? styles.nextSet : styles.set}>
              {detailsOf(tag).map(({ name, kind }) => {
                const said = own.filter((value) => norm(value.detail) === norm(name));
                const key = `${norm(tag)} ${set} ${norm(name)}`;
                const called = `${name}, for ${tag}${which}`;
                if (kind === "words") {
                  return (
                    <Field
                      key={key}
                      label={name}
                      accessibilityLabel={called}
                      value={said.map(valueText).join(", ")}
                      // It is one text here, whatever it was before.
                      onChangeText={(words) => onChange([...values.filter((value) => !said.includes(value)), ...(words === "" ? [] : [{ key: said[0]?.key ?? Crypto.randomUUID(), tag, detail: name, thing: null, words, set }])])}
                      maxLength={300}
                    />
                  );
                }
                return (
                  <View key={key} style={styles.group}>
                    <Text style={styles.label}>{name}</Text>
                    {adding === key ? (
                      <ThingPicker
                        prompt={ASKS[kind]}
                        kinds={[kind]}
                        things={props.things}
                        pending={props.pending}
                        taken={new Set(said.flatMap(({ thing }) => thing?.id ?? []))}
                        onPick={(thing) => put(tag, set, name, { thing })}
                        onType={props.onType}
                        onWords={(words) => put(tag, set, name, { words })}
                        onCancel={() => setAdding(null)}
                        onGrow={props.onGrow}
                      />
                    ) : (
                      <View style={styles.chips}>
                        {said.map((value) => (
                          <Chip
                            key={value.key}
                            label={`${value.words === ME ? "Me" : valueText(value)} ×`}
                            selected
                            onPress={() => onChange(values.filter((other) => other !== value))}
                            accessibilityLabel={`${called}: ${valueText(value)}. Take it out`}
                          />
                        ))}
                        {kind === "person" && !said.some(({ words }) => words === ME) ? <Chip label="Me" onPress={() => put(tag, set, name, { words: ME })} accessibilityLabel={`${called}: me`} /> : null}
                        <Chip label={kind === "person" ? "+ Someone" : "+ Add"} onPress={() => setAdding(key)} accessibilityLabel={`${called}: add`} />
                      </View>
                    )}
                  </View>
                );
              })}
              {sets.length > 1 ? <TextLink label="Take this one out" onPress={() => takeOut(tag, set)} accessibilityLabel={`Take this one out of ${tag}${which}`} /> : null}
            </View>
          );
        })}
        {isFilled ? <TextLink label="+ Another one" onPress={() => addSet(tag)} accessibilityLabel={`Another one for ${tag}`} /> : null}
      </View>
    );
  });
}

function makeStyles(theme: Theme) {
  const set = { gap: space.md } as const;
  return StyleSheet.create({
    card: { borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: space.md, gap: space.md },
    tag: { color: theme.text, fontSize: 15, fontWeight: "600" },
    set,
    nextSet: { ...set, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: space.md },
    group: { gap: space.xs },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  });
}
