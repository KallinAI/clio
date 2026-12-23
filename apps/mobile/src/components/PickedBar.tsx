import { MOST_PICKED, MOST_SHARED_ENTRIES } from "@clio/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BigButton } from "@/capture/ui";
import { api } from "@/lib/api";
import { norm } from "@/lib/draftThing";
import { refreshLog } from "@/lib/refresh";
import { paramsOf, SHARES } from "@/lib/shares";
import { isInUse, typedTags } from "@/lib/tags";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { Chip, Field, TextLink } from "./ui";

/** How many of your tags to offer. Typing finds the others. */
const OFFERED = 8;

/** A tag that was put on some entries: all that were picked, and those among them that did not have it. */
interface Tagging {
  tag: string;
  entries: readonly string[];
  changed: string[];
}

/** How many entries are picked in the log, and what to do with them: put a tag on all, which is how a trip or an album is made, or share them. */
export function PickedBar(props: {
  picks: ReadonlySet<string>;
  /** How many of them are not among what the page shows now. */
  elsewhere: number;
  /** The tag they are picked for, when one came here from there. */
  forTag?: string;
  onPick: (ids: readonly string[], on: boolean) => void;
  onDone: () => void;
}) {
  const { picks, elsewhere, forTag, onPick } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const inset = useSafeAreaInsets().bottom;
  const canShare = useQuery({ queryKey: SHARES, queryFn: api.shares }).data?.ready ?? false;
  const [naming, setNaming] = useState(false);
  const [last, setLast] = useState<Tagging | null>(null);

  const put = useMutation({
    mutationFn: ({ tag, entries }: Omit<Tagging, "changed">) => api.tagEntries(tag, { entries: [...entries], on: true }),
    onSuccess: ({ name, changed }, { entries }) => {
      setLast({ tag: name, entries, changed });
      setNaming(false);
      onPick(entries, false);
      void refreshLog(client);
    },
  });
  const undo = useMutation({
    mutationFn: ({ tag, changed }: Tagging) => api.tagEntries(tag, { entries: changed, on: false }),
    // They are picked again, to do something else with them.
    onSuccess: (_, { entries }) => {
      setLast(null);
      onPick(entries, true);
      void refreshLog(client);
    },
  });
  const count = picks.size;
  const tooMany = count > MOST_PICKED;
  const problem = put.error?.message ?? undo.error?.message;
  const putOn = (tag: string) => put.mutate({ tag, entries: [...picks] });

  return (
    <View style={[styles.bar, { paddingBottom: inset + space.md }]}>
      <View style={styles.inside}>
        <View style={styles.top}>
          <Text style={styles.count} aria-live="polite">
            {count > 0 ? `${count.toLocaleString("en-US")} picked${elsewhere > 0 ? `, ${elsewhere.toLocaleString("en-US")} of them not shown here` : ""}` : last ? wordsFor(last) : "Tap what you want to pick."}
          </Text>
          {/* Never "Done" beside what is picked: it would be lost just when somebody means to go on with it. */}
          {count === 0 ? <TextLink label="Done" onPress={props.onDone} accessibilityLabel="Stop picking" /> : naming ? null : <TextLink label="Clear" onPress={() => onPick([...picks], false)} accessibilityLabel="Pick none" />}
        </View>

        {count === 0 ? (
          last ? (
            <View style={styles.links}>
              <Link href={{ pathname: "/tag/[name]", params: { name: last.tag } }} dismissTo={forTag !== undefined && norm(forTag) === norm(last.tag)} style={styles.link} accessibilityLabel={`Open the tag ${last.tag}`}>
                Open it ›
              </Link>
              {last.changed.length > 0 ? <TextLink label="Undo" onPress={() => undo.mutate(last)} disabled={undo.isPending} accessibilityLabel={`Take the tag ${last.tag} off again`} /> : null}
            </View>
          ) : null
        ) : tooMany ? (
          <Text style={styles.muted}>That is more than can be done at once. Pick up to {MOST_PICKED.toLocaleString("en-US")}.</Text>
        ) : naming ? (
          <WhichTag busy={put.isPending} onPut={putOn} onCancel={() => setNaming(false)} />
        ) : (
          <>
            {forTag ? <BigButton label={`Put #${forTag} on ${count === 1 ? "it" : "them"}`} onPress={() => putOn(forTag)} busy={put.isPending} /> : <BigButton label={`Put a tag on ${count === 1 ? "it" : "them"}`} onPress={() => setNaming(true)} />}
            <View style={styles.links}>
              {forTag ? <TextLink label="Another tag" onPress={() => setNaming(true)} disabled={put.isPending} /> : null}
              {!canShare ? null : count <= MOST_SHARED_ENTRIES ? (
                <Link href={{ pathname: "/shared/[id]", params: { id: "new", ...paramsOf({ entries: [...picks] }) } }} style={styles.link} accessibilityLabel="Make a page to share from what is picked">
                  Share as a page ›
                </Link>
              ) : (
                <Text style={styles.muted}>A page to share has room for {MOST_SHARED_ENTRIES}.</Text>
              )}
            </View>
          </>
        )}
        {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      </View>
    </View>
  );
}

function wordsFor({ tag, entries, changed }: Tagging): string {
  const one = entries.length === 1;
  if (changed.length === 0) return one ? `It had #${tag} already.` : `They all had #${tag} already.`;
  const before = entries.length - changed.length;
  return `#${tag} is on ${one ? "it" : `all ${entries.length.toLocaleString("en-US")}`} now.${before > 0 ? ` ${before.toLocaleString("en-US")} had it already.` : ""}`;
}

/** One of your tags or a new one. */
function WhichTag({ busy, onPut, onCancel }: { busy: boolean; onPut: (tag: string) => void; onCancel: () => void }) {
  const styles = makeStyles(useTheme());
  const [typed, setTyped] = useState("");
  const known = useQuery({ queryKey: ["log", "tags"], queryFn: api.tags }).data ?? [];
  const names = typedTags(typed);
  const name = names.length === 1 ? names[0] : undefined;
  const offered = known
    .filter((tag) => isInUse(tag) && norm(tag.name).includes(norm(names[0] ?? "")))
    .sort((one, other) => other.entries - one.entries)
    .slice(0, OFFERED);
  return (
    <>
      <Field
        label="Which tag?"
        value={typed}
        onChangeText={setTyped}
        onSubmitEditing={() => (name && !busy ? onPut(name) : undefined)}
        placeholder="A trip, a project, anything"
        autoFocus
        autoCorrect={false}
        returnKeyType="done"
        maxLength={60}
      />
      {names.length > 1 ? <Text style={styles.muted}>One tag at a time, without a comma.</Text> : null}
      {offered.length > 0 && names.length < 2 ? (
        <View style={styles.chips}>
          {offered.map((tag) => (
            <Chip key={tag.name} label={`#${tag.name}`} onPress={() => (busy ? undefined : onPut(tag.name))} accessibilityLabel={`Put the tag ${tag.name} on`} />
          ))}
        </View>
      ) : null}
      <BigButton label="Put it on" onPress={() => (name ? onPut(name) : undefined)} busy={busy} disabled={!name} />
      <View style={styles.links}>
        <TextLink label="Cancel" onPress={onCancel} disabled={busy} accessibilityLabel="Put no tag on" />
      </View>
    </>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    bar: { backgroundColor: theme.surface, borderTopColor: theme.border, borderTopWidth: 1, paddingTop: space.md, paddingHorizontal: space.lg },
    inside: { width: "100%", maxWidth: MAX_WIDTH - 2 * space.lg, alignSelf: "center", gap: space.md },
    top: { flexDirection: "row", alignItems: "flex-start", gap: space.lg },
    count: { flex: 1, color: theme.text, fontSize: 15, fontWeight: "600", lineHeight: 21 },
    links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.lg, rowGap: space.sm },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
