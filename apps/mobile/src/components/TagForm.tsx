import { DETAIL_KINDS, type DetailKind, type TagPageDTO } from "@clio/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { api } from "@/lib/api";
import { norm } from "@/lib/draftThing";
import { KIND_CHIPS, plural } from "@/lib/format";
import { refreshLog } from "@/lib/refresh";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, Field, TextLink } from "./ui";

const KIND_LABELS: Record<DetailKind, string> = { words: "Words", ...KIND_CHIPS };
/** More than this on one tag is a form to fill in, and not a note. */
const MOST_DETAILS = 12;

/** What a tag says more about: a name for each detail, and what goes there. */
export function TagForm({ tag, onDone }: { tag: TagPageDTO; onDone: () => void }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const [details, setDetails] = useState(() => (tag.details.length > 0 ? tag.details : [{ id: Crypto.randomUUID(), name: "", kind: "words" as DetailKind }]));
  const [confirming, setConfirming] = useState(false);

  const named = details.filter(({ name }) => name.trim() !== "");
  const twice = named.find(({ name }, at) => named.findIndex((one) => norm(one.name) === norm(name)) !== at);
  // What entries say for a detail goes with it, so that is asked about first.
  const gone = tag.details
    .filter(({ id }) => !named.some((one) => one.id === id))
    .map(({ id, name }) => ({ name, count: tag.items.filter(({ values }) => values.some((value) => value.detailId === id)).length }))
    .filter(({ count }) => count > 0);

  const save = useMutation({
    mutationFn: () => api.saveTag(tag.name, { details: named.map(({ id, name, kind }) => ({ id, name: name.trim(), kind })) }),
    onSuccess: async () => {
      await refreshLog(client);
      onDone();
    },
  });
  const change = (id: string, part: Partial<(typeof details)[number]>) => setDetails(details.map((detail) => (detail.id === id ? { ...detail, ...part } : detail)));
  const up = (at: number) => setDetails(details.map((detail, index) => (index === at - 1 ? details[at] : index === at ? details[at - 1] : undefined) ?? detail));

  return (
    <View style={styles.card}>
      <Text style={styles.title}>What #{tag.name} says more about</Text>
      <Text style={styles.note}>Every entry with this tag has room for these. In a list, an entry goes by the first one.</Text>
      {details.map((detail, at) => (
        <View key={detail.id} style={styles.detail}>
          <Field label={`Detail ${at + 1}`} value={detail.name} onChangeText={(name) => change(detail.id, { name })} placeholder="Who from, which one, how much…" maxLength={40} autoFocus={tag.details.length === 0 && at === 0} />
          <View style={styles.chips}>
            {DETAIL_KINDS.map((kind) => (
              <Chip key={kind} label={KIND_LABELS[kind]} selected={detail.kind === kind} onPress={() => change(detail.id, { kind })} accessibilityLabel={`Detail ${at + 1}: ${KIND_LABELS[kind]}`} />
            ))}
          </View>
          <View style={styles.actions}>
            {at > 0 ? <TextLink label="Move up" onPress={() => up(at)} accessibilityLabel={`Move detail ${at + 1} up`} /> : null}
            <TextLink label="Take out" onPress={() => setDetails(details.filter(({ id }) => id !== detail.id))} accessibilityLabel={`Take out detail ${at + 1}`} />
          </View>
        </View>
      ))}
      {details.length < MOST_DETAILS ? <TextLink label="Add a detail" onPress={() => setDetails([...details, { id: Crypto.randomUUID(), name: "", kind: "words" }])} /> : null}
      {twice ? <Text style={styles.problem}>Two of them are called “{twice.name.trim()}”.</Text> : null}
      {save.error ? <Text style={styles.problem}>{save.error.message}</Text> : null}
      {confirming ? (
        <View style={styles.question}>
          {gone.map(({ name, count }) => (
            <Text key={name} style={styles.body}>
              “{name}” is filled in on {plural(count, "entry", "entries")}. That goes with it.
            </Text>
          ))}
          <View style={styles.actions}>
            <TextLink label="Yes, take it out" danger onPress={() => save.mutate()} disabled={save.isPending} />
            <TextLink label="Keep it" onPress={() => setConfirming(false)} disabled={save.isPending} />
          </View>
        </View>
      ) : (
        <View style={styles.actions}>
          <View style={styles.grow}>
            <BigButton label="Save" onPress={() => (gone.length > 0 ? setConfirming(true) : save.mutate())} busy={save.isPending} disabled={save.isPending || twice !== undefined} />
          </View>
          <TextLink label="Cancel" onPress={onDone} disabled={save.isPending} />
        </View>
      )}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.accent, borderWidth: 1.5, borderRadius: 16, padding: space.lg, gap: space.md },
    title: { color: theme.text, fontSize: 17, fontWeight: "700" },
    note: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    detail: { gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border, paddingTop: space.md },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    actions: { flexDirection: "row", alignItems: "center", gap: space.lg },
    grow: { flex: 1 },
    question: { backgroundColor: theme.background, borderColor: theme.border, borderWidth: 1, borderRadius: 12, padding: space.md, gap: space.sm },
    body: { color: theme.text, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
