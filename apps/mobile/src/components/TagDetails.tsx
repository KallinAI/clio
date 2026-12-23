import { TAG_STARTERS, type TagDetailDTO, type ThingDTO, type ThingKind, valueText } from "@clio/schema";
import { useQuery } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { type DraftThing, norm } from "@/lib/draftThing";
import { space, type Theme, useTheme } from "@/lib/theme";
import type { MakeRoom } from "@/lib/useBringUp";
import { ThingPicker } from "./ThingPicker";
import { Chip, Field } from "./ui";

/** What an entry being written says for a detail of one of its tags. */
export interface DraftValue {
  key: string;
  tag: string;
  /** The name of the detail. */
  detail: string;
  thing: DraftThing | null;
  words: string | null;
}

const ASKS: Record<ThingKind, string> = { person: "Who?", place: "Where?", dish: "Which dish or drink?", work: "Which book, film or show?" };

/** How the writer is named where a detail asks for a person. */
const ME = "me";

/** The details of the tags an entry has, each with room for what the entry says there. */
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
  const { values, onChange } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [adding, open] = useState<string | null>(null);
  const setAdding = (key: string | null) => {
    props.onType("");
    open(key);
  };
  const known = useQuery({ queryKey: ["log", "tags"], queryFn: api.tags });
  // A tag you never used before has the details it starts with, if it has any.
  const detailsOf = (tag: string): Pick<TagDetailDTO, "name" | "kind">[] =>
    [...(known.data?.find(({ name }) => norm(name) === norm(tag))?.details ?? TAG_STARTERS.find(({ name }) => known.data && name === norm(tag))?.details ?? [])];
  const tags = props.tags.filter((tag, at) => props.tags.findIndex((one) => norm(one) === norm(tag)) === at && detailsOf(tag).length > 0);

  const its = (tag: string, detail: string) => values.filter((value) => norm(value.tag) === norm(tag) && norm(value.detail) === norm(detail));
  const put = (tag: string, detail: string, what: Partial<Pick<DraftValue, "thing" | "words">>) => {
    setAdding(null);
    onChange([...values, { key: Crypto.randomUUID(), tag, detail, thing: null, words: null, ...what }]);
  };

  return tags.map((tag) => (
    <View key={norm(tag)} style={styles.card}>
      <Text style={styles.tag}>#{tag}</Text>
      {detailsOf(tag).map(({ name, kind }) => {
        const said = its(tag, name);
        const key = `${norm(tag)} ${norm(name)}`;
        if (kind === "words") {
          return (
            <Field
              key={key}
              label={name}
              accessibilityLabel={`${name}, for ${tag}`}
              value={said.map(valueText).join(", ")}
              // It is one text here, whatever it was before.
              onChangeText={(words) => onChange([...values.filter((value) => !said.includes(value)), ...(words === "" ? [] : [{ key: said[0]?.key ?? Crypto.randomUUID(), tag, detail: name, thing: null, words }])])}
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
                onPick={(thing) => put(tag, name, { thing })}
                onType={props.onType}
                onWords={(words) => put(tag, name, { words })}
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
                    accessibilityLabel={`${name}, for ${tag}: ${valueText(value)}. Take it out`}
                  />
                ))}
                {kind === "person" && !said.some(({ words }) => words === ME) ? <Chip label="Me" onPress={() => put(tag, name, { words: ME })} accessibilityLabel={`${name}, for ${tag}: me`} /> : null}
                <Chip label={kind === "person" ? "+ Someone" : "+ Add"} onPress={() => setAdding(key)} accessibilityLabel={`${name}, for ${tag}: add`} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  ));
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: space.md, gap: space.md },
    tag: { color: theme.text, fontSize: 15, fontWeight: "600" },
    group: { gap: space.xs },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  });
}
