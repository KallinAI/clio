import { DETAIL_KINDS, type DetailKind, type TagPageDTO } from "@forget-me-not/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { ApiError, api } from "@/lib/api";
import { norm } from "@/lib/draftThing";
import { KIND_CHIPS, plural } from "@/lib/format";
import { refreshLog } from "@/lib/refresh";
import { starterCalled, typedTags } from "@/lib/tags";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, Field, TextLink } from "./ui";

const KIND_LABELS: Record<DetailKind, string> = { words: "Words", ...KIND_CHIPS };
/** More than this on one tag is a form to fill in, and not a note. */
const MOST_DETAILS = 12;

/** What a tag is called, what it is for, who puts it on and what it says more about, for a new one or one you have. */
export function TagForm(props: { tag?: TagPageDTO; onSaved: (tag: TagPageDTO) => void; onOpen?: (name: string) => void; onCancel: () => void; onDeleted?: () => void }) {
  const { tag } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const known = useQuery({ queryKey: ["log", "tags"], queryFn: api.tags }).data ?? [];
  // Without a model nobody reads what a tag is for but you.
  const isRead = useQuery({ queryKey: ["log", "filters"], queryFn: api.logFilters }).data?.asks ?? false;
  const [name, setName] = useState(tag?.name ?? "");
  const [about, setAbout] = useState(tag?.about ?? "");
  const [byHand, setByHand] = useState(tag?.byHand ?? false);
  const [details, setDetails] = useState(() => tag?.details ?? []);
  const [confirming, setConfirming] = useState<"details" | "delete" | null>(null);

  const typed = typedTags(name);
  const called = typed[0] ?? "";
  const starter = starterCalled(called);
  const other = known.find((one) => norm(one.name) === norm(called) && norm(one.name) !== norm(tag?.name ?? ""));
  // One that the assistant knows comes with its details when it is new. They can be changed once it is there.
  const comesWith = tag ? [] : (starter?.details ?? []);
  const named = details.filter(({ name: its }) => its.trim() !== "");
  const twice = named.find(({ name: its }, at) => named.findIndex((one) => norm(one.name) === norm(its)) !== at);
  // What entries say for a detail goes with it, so that is asked about first.
  const gone = (tag?.details ?? [])
    .filter(({ id }) => !named.some((one) => one.id === id))
    .map(({ id, name: its }) => ({ name: its, count: tag?.items.filter(({ values }) => values.some((value) => value.detailId === id)).length ?? 0 }))
    .filter(({ count }) => count > 0);

  const save = useMutation({
    mutationFn: () =>
      api.saveTag(tag?.name ?? called, {
        ...(tag && called !== tag.name ? { name: called } : {}),
        about: about.trim() || null,
        ...(byHand !== (tag?.byHand ?? false) ? { byHand } : {}),
        ...(tag || (comesWith.length === 0 && named.length > 0) ? { details: named.map(({ id, name: its, kind }) => ({ id, name: its.trim(), kind })) } : {}),
      }),
    onSuccess: (page) => {
      client.setQueryData(["log", "tag", norm(page.name)], page);
      props.onSaved(page);
      forget(page.name);
    },
  });
  const remove = useMutation({
    mutationFn: async () => {
      try {
        await api.deleteTag(tag?.name ?? "");
      } catch (error) {
        // Already gone: an earlier try got through and only its answer was lost.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => {
      props.onDeleted?.();
      forget(null);
    },
  });
  /** Nothing is to ask for a tag by a name it no longer has. */
  function forget(now: string | null) {
    if (tag && norm(tag.name) !== norm(now ?? "")) for (const about of ["tag", "older"]) client.removeQueries({ queryKey: ["log", about, norm(tag.name)] });
    void refreshLog(client);
  }
  const busy = save.isPending || remove.isPending;
  const problem = save.error?.message ?? remove.error?.message;
  const change = (id: string, part: Partial<(typeof details)[number]>) => setDetails(details.map((detail) => (detail.id === id ? { ...detail, ...part } : detail)));
  const up = (at: number) => setDetails(details.map((detail, index) => (index === at - 1 ? details[at] : index === at ? details[at - 1] : undefined) ?? detail));

  return (
    <View style={styles.card}>
      <Text style={styles.title}>{tag ? "Change this tag" : "New tag"}</Text>
      <Field label="Name" value={name} onChangeText={setName} placeholder="dream, neighbors, sourdough…" autoCapitalize="none" maxLength={60} autoFocus={!tag} />
      {typed.length > 1 ? <Text style={styles.problem}>One tag at a time, without a comma.</Text> : null}
      {other ? (
        <View style={styles.actions}>
          <Text style={styles.body}>You have #{other.name} already.</Text>
          {props.onOpen ? <TextLink label="Open it" onPress={() => props.onOpen?.(other.name)} /> : null}
        </View>
      ) : null}
      <View style={styles.group}>
        <Field label="What it is for" value={about} onChangeText={setAbout} placeholder={starter?.about ?? "Dreams I had at night"} maxLength={200} grow minHeight={64} />
        {isRead ? <Text style={styles.note}>This decides what gets the tag, in what you write from now on and in your older entries. Say what does not belong, too: “presents I gave, not the ones I got”.</Text> : null}
      </View>
      {isRead ? (
        <View style={styles.group}>
          <Text style={styles.label}>Who puts it on</Text>
          <View style={styles.chips}>
            <Chip label="The app, when something fits" selected={!byHand} onPress={() => setByHand(false)} />
            <Chip label="Only me" selected={byHand} onPress={() => setByHand(true)} />
          </View>
        </View>
      ) : null}

      <View style={styles.group}>
        <Text style={styles.label}>Details (optional)</Text>
        <Text style={styles.note}>
          {comesWith.length > 0
            ? `This one comes with ${comesWith.map(({ name: its }) => `“${its}”`).join(", ")}. You can change that once it is made.`
            : "What it says more about. Every entry with this tag has room for these, and in a list an entry goes by the first one."}
        </Text>
      </View>
      {comesWith.length > 0
        ? null
        : details.map((detail, at) => (
            <View key={detail.id} style={styles.detail}>
              <Field label={`Detail ${at + 1}`} value={detail.name} onChangeText={(its) => change(detail.id, { name: its })} placeholder="Who from, which one, how much…" maxLength={40} autoFocus={detail.name === ""} />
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
      {comesWith.length === 0 && details.length < MOST_DETAILS ? <TextLink label="Add a detail" onPress={() => setDetails([...details, { id: Crypto.randomUUID(), name: "", kind: "words" }])} /> : null}
      {twice ? <Text style={styles.problem}>Two of them are called “{twice.name.trim()}”.</Text> : null}
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}

      {confirming === "details" ? (
        <View style={styles.question}>
          {gone.map(({ name: its, count }) => (
            <Text key={its} style={styles.body}>
              “{its}” is filled in on {plural(count, "entry", "entries")}. That goes with it.
            </Text>
          ))}
          <View style={styles.actions}>
            <TextLink label="Yes, take it out" danger onPress={() => save.mutate()} disabled={busy} />
            <TextLink label="Keep it" onPress={() => setConfirming(null)} disabled={busy} />
          </View>
        </View>
      ) : confirming === "delete" && tag ? (
        <View style={styles.question}>
          {whatGoes(tag, isRead).map((line) => (
            <Text key={line} style={styles.body}>
              {line}
            </Text>
          ))}
          <View style={styles.actions}>
            <TextLink label="Yes, delete it" danger onPress={() => remove.mutate()} disabled={busy} />
            <TextLink label="Keep it" onPress={() => setConfirming(null)} disabled={busy} />
          </View>
        </View>
      ) : (
        <>
          <View style={styles.actions}>
            <View style={styles.grow}>
              <BigButton
                label={tag ? "Save" : "Make the tag"}
                onPress={() => (gone.length > 0 ? setConfirming("details") : save.mutate())}
                busy={save.isPending}
                disabled={busy || called === "" || typed.length > 1 || other !== undefined || twice !== undefined}
              />
            </View>
            <TextLink label="Cancel" onPress={props.onCancel} disabled={busy} />
          </View>
          {tag && props.onDeleted ? <TextLink label="Delete this tag" danger onPress={() => setConfirming("delete")} disabled={busy} accessibilityLabel={`Delete the tag ${tag.name}`} /> : null}
        </>
      )}
    </View>
  );
}

/** What deleting a tag comes to: "It comes off 3 entries, which stay in your log." */
function whatGoes(tag: TagPageDTO, isRead: boolean): string[] {
  const all = tag.entries + tag.others;
  const on = [tag.entries > 0 ? plural(tag.entries, "entry", "entries") : "", tag.others > 0 ? plural(tag.others, tag.entries > 0 ? "other thing" : "thing", tag.entries > 0 ? "other things" : "things") : ""];
  const [lists, one] = [tag.lists.map(({ name }) => `“${name}”`).join(" and "), tag.lists.length === 1];
  return [
    all > 0 ? `It comes off ${on.filter(Boolean).join(" and ")}, which ${all === 1 ? "stays" : "stay"} in your log.` : "Nothing in your log has it.",
    tag.items.some(({ values }) => values.length > 0) ? "What is filled in for its details goes with it." : "",
    lists ? `Your ${one ? "list" : "lists"} ${lists} ${one ? "goes" : "go"} too.` : "",
    isRead && starterCalled(tag.name) ? `This tag is there from the start, and is used again when something fits. If you do not want that, keep it${tag.byHand ? "" : " and pick “Only me”"}.` : "",
  ].filter(Boolean);
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.accent, borderWidth: 1.5, borderRadius: 16, padding: space.lg, gap: space.md },
    title: { color: theme.text, fontSize: 17, fontWeight: "700" },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    note: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    group: { gap: space.xs },
    detail: { gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border, paddingTop: space.md },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
    grow: { flex: 1 },
    question: { backgroundColor: theme.background, borderColor: theme.border, borderWidth: 1, borderRadius: 12, padding: space.md, gap: space.sm },
    body: { color: theme.text, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
