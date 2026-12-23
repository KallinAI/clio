import { asksAboutNew, type ListDTO, type ListPageDTO, type ListSave, sameSuggests } from "@clio/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { ApiError, api } from "@/lib/api";
import { SUGGEST_CHOICES } from "@/lib/lists";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, Field, TextLink } from "./ui";

/** The name of a list and how it behaves, for a new one or one you have. */
export function ListForm(props: { list?: ListDTO; onSaved: (page: ListPageDTO) => void; onCancel: () => void; onDeleted?: () => void }) {
  const { list } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  // Made up once, so that saving again after a lost answer does not make a second list.
  const [id] = useState(() => list?.id ?? Crypto.randomUUID());
  const [name, setName] = useState(list?.name ?? "");
  const [description, setDescription] = useState(list?.description ?? "");
  const [ticksOff, setTicksOff] = useState(list?.ticksOff ?? false);
  const [ranked, setRanked] = useState(list?.ranked ?? false);
  const [suggests, setSuggests] = useState(list?.suggests ?? null);
  const [tag, setTag] = useState(list?.suggests?.tag ?? "");
  const [confirming, setConfirming] = useState(false);

  const refresh = () => client.invalidateQueries({ queryKey: ["log"] });
  const save = useMutation({
    mutationFn: () =>
      api.saveList(id, {
        name: name.trim(),
        description: description.trim() || null,
        ticksOff,
        ranked,
        suggests: mostly,
      } satisfies ListSave),
    onSuccess: (page) => {
      client.setQueryData(["log", "list", id], page);
      void refresh();
      void client.invalidateQueries({ queryKey: ["thing"] });
      props.onSaved(page);
    },
  });
  const remove = useMutation({
    mutationFn: async () => {
      try {
        await api.deleteList(id);
      } catch (error) {
        // Already gone: an earlier try got through and only its answer was lost.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => {
      props.onDeleted?.();
      client.removeQueries({ queryKey: ["log", "list", id] });
      void client.invalidateQueries({ queryKey: ["log", "lists"] });
      void client.invalidateQueries({ queryKey: ["thing"] });
    },
  });
  const mostly = suggests && { ...suggests, tag: tag.trim() || undefined };
  const busy = save.isPending || remove.isPending;
  const problem = save.error?.message ?? remove.error?.message;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{list ? "Change this list" : "New list"}</Text>
      <Field label="Name" value={name} onChangeText={setName} placeholder="Films to see, best tacos, gift ideas…" maxLength={100} autoFocus={!list} />
      <Field label="What it is for (optional)" value={description} onChangeText={setDescription} maxLength={1000} />
      <View style={styles.group}>
        <Text style={styles.label}>How it works</Text>
        <View style={styles.chips}>
          <Chip label="Tick things off" selected={ticksOff} onPress={() => setTicksOff(!ticksOff)} />
          <Chip label="Best first" selected={ranked} onPress={() => setRanked(!ranked)} />
        </View>
        <Text style={styles.note}>
          {ticksOff ? "For things still to do. What is done moves to the bottom. " : ""}
          {ranked ? (ticksOff ? "Numbered, in the order you put them in." : "Numbered. A few questions like “which was better?” find the place of each, and you can move them by hand.") : ticksOff ? "" : "Things simply belong on it."}
        </Text>
      </View>
      <View style={styles.group}>
        <Text style={styles.label}>Mostly for</Text>
        <View style={styles.chips}>
          {SUGGEST_CHOICES.map((choice) => (
            <Chip key={choice.label} label={choice.label} selected={sameSuggests(choice.suggests, suggests)} onPress={() => setSuggests(choice.suggests)} />
          ))}
        </View>
        <Text style={styles.note}>
          {ranked && !ticksOff && asksAboutNew(mostly) ? "When you log one of these, the day asks where it goes. " : ""}Adding looks for these first. Anything else can still go on it.
        </Text>
      </View>
      {suggests ? <Field label="Only with this tag or word (optional)" value={tag} onChangeText={setTag} placeholder="ramen, date night, sci-fi…" autoCapitalize="none" maxLength={60} /> : null}
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      {confirming ? (
        <View style={styles.question}>
          <Text style={styles.body}>Delete this list? The people, places, dishes and titles on it stay in your log. What is only words on it is gone.</Text>
          <View style={styles.actions}>
            <TextLink label="Yes, delete it" danger onPress={() => remove.mutate()} disabled={busy} />
            <TextLink label="Keep it" onPress={() => setConfirming(false)} disabled={busy} />
          </View>
        </View>
      ) : (
        <View style={styles.actions}>
          <View style={styles.grow}>
            <BigButton label={list ? "Save" : "Make the list"} onPress={() => save.mutate()} busy={save.isPending} disabled={busy || name.trim() === ""} />
          </View>
          <TextLink label="Cancel" onPress={props.onCancel} disabled={busy} />
          {list ? <TextLink label="Delete" danger onPress={() => setConfirming(true)} disabled={busy} /> : null}
        </View>
      )}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.accent, borderWidth: 1.5, borderRadius: 16, padding: space.lg, gap: space.md },
    title: { color: theme.text, fontSize: 17, fontWeight: "700" },
    group: { gap: space.sm },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    note: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    body: { color: theme.text, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    question: { backgroundColor: theme.background, borderColor: theme.border, borderWidth: 1, borderRadius: 12, padding: space.md, gap: space.sm },
    actions: { flexDirection: "row", alignItems: "center", gap: space.lg },
    grow: { flex: 1 },
  });
}
