import { type ReadLink, takeDate, type WorkMedium } from "@clio/schema";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { describeLink, formatDate, KIND_HEADINGS, MEDIUM_CHOICES, plural, REACTION_CHOICES, ROLE_WORDS, WORK_MEDIUM_WORDS, workWord } from "@/lib/format";
import { allTags, detailsOn, type FoundName, hasTag, hasYear, isOut, namesIn, plainly, renameAll, type ReviewedEntry, type ReviewedNote, saidFor, setsIn, switchTag, tagsOn, whenFrom, withDetail, withTags } from "@/lib/oldNotes";
import { typedTags } from "@/lib/tags";
import { space, type Theme, useTheme } from "@/lib/theme";
import { useDetailsOf } from "@/lib/useDetailsOf";
import { TagValues } from "./TagValues";
import { Chip, Field, TextLink } from "./ui";

/** How many parts to show before "Show all". */
const FIRST = 20;

type Change = (change: (notes: ReviewedNote[]) => ReviewedNote[]) => void;

/**
 * The parts of a pasted note that say when something happened, and what was
 * read out of each, to look over and put right. Nothing is saved yet.
 */
export function DatedNotes(props: {
  notes: ReviewedNote[];
  onChange: Change;
  reading: boolean;
  onRead: () => void;
  onStop: () => void;
  /** Why the reading stopped by itself. */
  problem: string | null;
  /** Said when nothing on this server can read them. */
  unread: string | null;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [open, setOpen] = useState(false);
  const { notes } = props;
  const fresh = notes.filter(({ state }) => state !== "known");
  const waiting = fresh.filter(({ state }) => state === "waiting").length;
  const known = notes.length - fresh.length;
  // They would jump about while more of them are found.
  const tags = props.reading ? [] : allTags(fresh);
  const change = (key: string, to: (note: ReviewedNote) => ReviewedNote) => props.onChange((all) => all.map((one) => (one.key === key ? to(one) : one)));

  return (
    <View style={styles.all}>
      <View style={styles.card} accessibilityLiveRegion="polite">
        <Text style={styles.heading}>What happened when</Text>
        <Text style={styles.text}>
          {plural(notes.length, "part of your note says", "parts of your note say")} when something happened, {whenFrom(notes)}.
        </Text>
        {known > 0 ? <Text style={styles.muted}>{fresh.length === 0 ? "All of it came in before, so there is nothing to do." : `${known} of them came in before and ${known === 1 ? "stays as it is" : "stay as they are"}.`}</Text> : null}
        {props.unread ? <Text style={styles.muted}>{props.unread}</Text> : null}
        {props.reading ? (
          <View style={styles.row}>
            <ActivityIndicator color={theme.muted} />
            <Text style={[styles.text, styles.grow]}>
              Reading {fresh.length - waiting + 1} of {fresh.length}
            </Text>
            <TextLink label="Stop" onPress={props.onStop} />
          </View>
        ) : waiting > 0 ? (
          <>
            {props.problem ? <Text style={styles.problem}>{props.problem}</Text> : null}
            <Text style={styles.text}>{waiting === fresh.length ? "None of it is read yet." : `${waiting} ${waiting === 1 ? "is" : "are"} not read yet.`}</Text>
            <View style={styles.actions}>
              <TextLink label={props.problem ? "Try again" : "Read the rest"} onPress={props.onRead} />
              <TextLink label="Take the rest the way it is written" onPress={() => props.onChange((all) => all.map((note) => (note.state === "waiting" ? plainly(note) : note)))} />
            </View>
          </>
        ) : null}
        {tags.length > 0 ? (
          <View style={styles.group}>
            <Text style={styles.label}>Tags. Press one to leave it off everywhere.</Text>
            <View style={styles.chips}>
              {tags.map(({ tag, count }) => (
                <Chip key={tag} label={count > 1 ? `#${tag} ×${count}` : `#${tag}`} selected={count > 0} onPress={() => props.onChange((all) => switchTag(all, tag, count === 0))} accessibilityLabel={`#${tag}`} />
              ))}
            </View>
          </View>
        ) : null}
      </View>

      {!props.reading ? <Names notes={fresh} onChange={props.onChange} theme={theme} /> : null}

      {(open ? fresh : fresh.slice(0, FIRST)).map((note) => (
        <OnePart key={note.key} note={note} onChange={(to) => change(note.key, to)} theme={theme} />
      ))}
      {fresh.length > FIRST && !open ? <TextLink label={`Show all ${fresh.length}`} onPress={() => setOpen(true)} /> : null}
    </View>
  );
}

/** Asks for the year when a note never says it. The days after the first follow from it. */
export function WhichYear({ first, count, onYear }: { first: string; count: number; onYear: (year: number) => void }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [year, setYear] = useState("");
  const isYear = /^(?:19|20)\d{2}$/.test(year.trim());
  // Any year does to put the day into words. This one has a February 29.
  const day = formatDate(`2024-${first}`).replace(/,? 2024$/, "");
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Which year is this from?</Text>
      <Text style={styles.text}>Your note has {plural(count, "date", "dates")} and never says the year. The first one is {day}.</Text>
      <Field label={`${day} of the year`} value={year} onChangeText={setYear} onSubmitEditing={() => isYear && onYear(Number(year))} placeholder="2019" inputMode="numeric" maxLength={4} />
      <BigButton label="Go on" onPress={() => onYear(Number(year))} disabled={!isYear} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** Every name once, because one put right here is right in all the parts. */
function Names({ notes, onChange, theme }: { notes: ReviewedNote[]; onChange: Change; theme: Theme }) {
  const styles = makeStyles(theme);
  const [picked, setPicked] = useState<FoundName | null>(null);
  const [name, setName] = useState("");
  const names = namesIn(notes);
  if (names.length === 0) return null;

  const same = (one: FoundName) => picked !== null && one.kind === picked.kind && one.medium === picked.medium && one.name === picked.name;
  function finish(to: string | null) {
    if (picked) onChange((all) => renameAll(all, picked, to));
    setPicked(null);
  }
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Names in it</Text>
      <Text style={styles.muted}>Press one to correct it everywhere at once. Two that get the same name become one.</Text>
      {(["person", "place", "work"] as const).map((kind) => {
        const its = names.filter((one) => one.kind === kind);
        if (its.length === 0) return null;
        return (
          <View key={kind} style={styles.group}>
            <Text style={styles.label}>{KIND_HEADINGS[kind]}</Text>
            <View style={styles.chips}>
              {its.map((one) => (
                <Chip
                  key={`${one.medium} ${one.name}`}
                  label={one.count > 1 ? `${one.name} ×${one.count}` : one.name}
                  selected={same(one)}
                  onPress={() => {
                    setPicked(same(one) ? null : one);
                    setName(one.name);
                  }}
                  accessibilityLabel={`Correct ${one.name}`}
                />
              ))}
            </View>
            {picked?.kind === kind ? (
              <View style={styles.editor}>
                <Field label={kind === "work" ? `Name of this ${workWord(picked.medium)}` : `Name of this ${kind}`} value={name} onChangeText={setName} onSubmitEditing={() => name.trim() && finish(name.trim())} maxLength={200} />
                <View style={styles.actions}>
                  <TextLink label="Change it everywhere" onPress={() => finish(name.trim())} disabled={name.trim() === "" || name.trim() === picked.name} />
                  <TextLink label="Take it out everywhere" onPress={() => finish(null)} />
                  <TextLink label="Cancel" onPress={() => setPicked(null)} />
                </View>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

// ---------------------------------------------------------------------------
// One part
// ---------------------------------------------------------------------------

function OnePart({ note, onChange, theme }: { note: ReviewedNote; onChange: (to: (note: ReviewedNote) => ReviewedNote) => void; theme: Theme }) {
  const styles = makeStyles(theme);
  const { entries, state } = note;
  const when = formatDate(note.date);
  const setEntry = (at: number, entry: ReviewedEntry) => onChange((now) => ({ ...now, entries: now.entries.map((one, index) => (index === at ? entry : one)) }));
  const setOut = (out: boolean) => onChange((now) => ({ ...now, entries: now.entries.map((entry) => ({ ...entry, out })) }));

  if (isOut(note)) {
    return (
      <View style={styles.skipped}>
        <Text style={[styles.muted, styles.grow]} numberOfLines={1}>
          {when} is left out: {note.text}
        </Text>
        <TextLink label="Put it back" onPress={() => setOut(false)} accessibilityLabel={`Put ${when} back`} />
      </View>
    );
  }
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={[styles.date, styles.grow]}>{when}</Text>
        {entries.length > 0 ? <TextLink label="Leave it out" onPress={() => setOut(true)} accessibilityLabel={`Leave out ${when}`} /> : null}
      </View>
      {note.guessed ? <Text style={styles.note}>The year is not in your note. It fits the dates around this one.</Text> : null}
      <Text style={styles.muted}>{note.text}</Text>
      {state === "waiting" ? <Text style={styles.note}>Not read yet</Text> : null}
      {entries.map((entry, at) =>
        entry.out ? (
          <View key={at} style={styles.row}>
            <Text style={[styles.muted, styles.grow]} numberOfLines={1}>
              “{entry.title ?? "One of them"}” is left out.
            </Text>
            <TextLink label="Put it back" onPress={() => setEntry(at, { ...entry, out: false })} accessibilityLabel={`Put ${entry.title ?? "it"} back`} />
          </View>
        ) : (
          <OneEntry key={at} entry={entry} note={note} onChange={(to) => setEntry(at, to)} theme={theme} />
        ),
      )}
    </View>
  );
}

function OneEntry({ entry, note, onChange, theme }: { entry: ReviewedEntry; note: ReviewedNote; onChange: (entry: ReviewedEntry) => void; theme: Theme }) {
  const styles = makeStyles(theme);
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <EntryForm
        entry={entry}
        onDone={(to) => {
          onChange(to);
          setEditing(false);
        }}
        onCancel={() => setEditing(false)}
        theme={theme}
      />
    );
  }
  const called = entry.title ?? "The way it is written";
  const tags = tagsOn(entry);
  return (
    <View style={styles.entry}>
      <View style={styles.row}>
        <Text style={[entry.title ? styles.name : styles.note, styles.grow]}>{called}</Text>
        <TextLink label="Change" onPress={() => setEditing(true)} accessibilityLabel={`Change ${called}`} />
        {note.entries.length > 1 ? <TextLink label="Leave out" onPress={() => onChange({ ...entry, out: true })} accessibilityLabel={`Leave out ${called}`} /> : null}
      </View>
      {entry.date !== note.date ? <Text style={styles.note}>{formatDate(entry.date)}</Text> : null}
      {entry.links.length > 0 || tags.length > 0 ? (
        <View style={styles.chips}>
          {entry.links.map((link, index) => (
            <Text key={index} style={styles.link}>
              {describeLink({ ...link, thing: link })}
            </Text>
          ))}
          {tags.map((tag) => (
            <Text key={`#${tag}`} style={[styles.link, styles.tag]}>
              #{tag}
            </Text>
          ))}
        </View>
      ) : null}
      <TagValues values={detailsOn(entry).map(({ tag, detail, kind, words, set }) => ({ tag, detailId: detail, name: detail, kind, thing: null, words, set: set ?? 0 }))} />
    </View>
  );
}

const ADD: { label: string; link: Pick<ReadLink, "role" | "kind" | "medium"> }[] = [
  { label: "Someone", link: { role: "with", kind: "person", medium: null } },
  { label: "A place", link: { role: "at", kind: "place", medium: null } },
  { label: "A dish", link: { role: "ate", kind: "dish", medium: null } },
  { label: "A drink", link: { role: "drank", kind: "dish", medium: null } },
  { label: "A movie", link: { role: "watched", kind: "work", medium: "movie" } },
  { label: "A TV show", link: { role: "watched", kind: "work", medium: "tv" } },
  { label: "A book", link: { role: "read", kind: "work", medium: "book" } },
  { label: "Music", link: { role: "listened", kind: "work", medium: "album" } },
  { label: "A game", link: { role: "played", kind: "work", medium: "game" } },
];
/** What else something could be that you watched or listened to. */
const COULD_BE: Partial<Record<ReadLink["role"], WorkMedium[]>> = { watched: ["movie", "tv", "other"], listened: ["album", "song", "podcast"] };

function EntryForm({ entry, onDone, onCancel, theme }: { entry: ReviewedEntry; onDone: (entry: ReviewedEntry) => void; onCancel: () => void; theme: Theme }) {
  const styles = makeStyles(theme);
  const [title, setTitle] = useState(entry.title ?? "");
  const [when, setWhen] = useState(formatDate(entry.date));
  const [body, setBody] = useState(entry.body ?? "");
  const [links, setLinks] = useState(entry.links);
  const [tagged, setTagged] = useState(tagsOn(entry).join(", "));
  const [details, setDetails] = useState(entry.details);
  const detailsOf = useDetailsOf();
  const tags = typedTags(tagged).filter((tag, at, all) => all.findIndex((one) => hasTag([one], tag)) === at);
  const day = takeDate(when);
  const date = day?.rest === "" && hasYear(day) ? day.date : null;
  const isEmpty = title.trim() === "" && body.trim() === "" && links.every(({ name }) => name.trim() === "");
  const setLink = (at: number, link: ReadLink) => setLinks(links.map((one, index) => (index === at ? link : one)));

  return (
    <View style={styles.editor}>
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={200} />
      <Field label="When" value={when} onChangeText={setWhen} placeholder="May 12, 2019, May 2019 or 2019" />
      <Field label="Text" value={body} onChangeText={setBody} grow minHeight={48} />
      {links.map((link, at) => (
        <View key={at} style={styles.group}>
          <View style={styles.row}>
            <View style={styles.grow}>
              <Field label={labelOf(link)} value={link.name} onChangeText={(name) => setLink(at, { ...link, name, isTown: undefined })} maxLength={200} />
            </View>
            <TextLink label="Take out" onPress={() => setLinks(links.filter((_, index) => index !== at))} accessibilityLabel={`Take out ${link.name || "this"}`} />
          </View>
          <View style={styles.chips}>
            {link.role === "with"
              ? MEDIUM_CHOICES.map(({ value, label }) => (
                  <Chip key={value} label={label} selected={(link.detail.medium ?? "unknown") === value} onPress={() => setLink(at, { ...link, detail: { ...link.detail, medium: value } })} />
                ))
              : link.role === "mentioned"
                ? null
                : REACTION_CHOICES.map(({ value, label }) => {
                    const { reaction, ...rest } = link.detail;
                    return <Chip key={value} label={label} selected={reaction === value} onPress={() => setLink(at, { ...link, detail: reaction === value ? rest : { ...rest, reaction: value } })} />;
                  })}
          </View>
          {COULD_BE[link.role] ? (
            <View style={styles.chips}>
              {COULD_BE[link.role]?.map((medium) => (
                <Chip key={medium} label={WORK_MEDIUM_WORDS[medium]} selected={link.medium === medium} onPress={() => setLink(at, { ...link, medium })} />
              ))}
            </View>
          ) : null}
        </View>
      ))}
      <View style={styles.group}>
        <Text style={styles.label}>Add</Text>
        <View style={styles.chips}>
          {ADD.map(({ label, link }) => (
            <Chip key={label} label={label} onPress={() => setLinks([...links, { ...link, name: "", detail: {} }])} accessibilityLabel={`Add ${label.toLowerCase()}`} />
          ))}
        </View>
      </View>
      <Field label="Tags, with commas between" value={tagged} onChangeText={setTagged} autoCapitalize="none" maxLength={1000} />
      {tags.map((tag) => {
        const its = detailsOf(tag);
        // The ones it came with: a box that is emptied stays, to be filled in again.
        const sets = setsIn(entry.details, tag);
        return its.length === 0 ? null : (
          <View key={tag} style={styles.group}>
            <Text style={styles.label}>#{tag}</Text>
            {sets.map((set, at) => (
              <View key={set} style={at > 0 ? styles.nextSet : styles.group}>
                {its.map(({ name, kind }) => (
                  <DetailField
                    key={name}
                    label={name}
                    called={`${name}, for ${tag}${sets.length > 1 ? `, ${at + 1} of ${sets.length}` : ""}`}
                    isPerson={kind === "person"}
                    said={saidFor(details, tag, set, name).map(({ words }) => words)}
                    onChange={(typed) => setDetails((now) => withDetail(now, tag, set, its, name, typed))}
                  />
                ))}
              </View>
            ))}
          </View>
        );
      })}
      {date ? null : <Text style={styles.problem}>Write when like May 12, 2019, May 2019 or 2019.</Text>}
      <View style={styles.actions}>
        <TextLink
          label="Done"
          disabled={date === null || isEmpty}
          onPress={() =>
            date &&
            onDone({
              ...entry,
              date,
              title: title.trim() || null,
              body: body.trim() || null,
              links: links.map((link) => ({ ...link, name: link.name.trim() })).filter(({ name }) => name !== ""),
              ...withTags(entry, tags),
              details,
            })
          }
        />
        <TextLink label="Cancel" onPress={onCancel} />
      </View>
    </View>
  );
}

/** What is said for one detail of a tag, as one text: "Mom, Dad". What is typed stays the way it is typed. */
function DetailField({ label, called, isPerson, said, onChange }: { label: string; called: string; isPerson: boolean; said: string[]; onChange: (typed: string) => void }) {
  const [typed, setTyped] = useState(said.join(", "));
  return (
    <Field
      label={label}
      accessibilityLabel={called}
      value={typed}
      onChangeText={(text) => {
        setTyped(text);
        onChange(text);
      }}
      placeholder={isPerson ? "Names with commas between, or me" : undefined}
      maxLength={300}
    />
  );
}

/** "With", "Watched (movie)". */
function labelOf({ role, medium }: ReadLink): string {
  const word = ROLE_WORDS[role];
  return `${word.charAt(0).toUpperCase()}${word.slice(1)}${medium && medium !== "other" ? ` (${workWord(medium)})` : ""}`;
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    all: { gap: space.lg },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    skipped: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    date: { color: theme.text, fontSize: 17, fontWeight: "700" },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    note: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    entry: { gap: space.sm, borderTopColor: theme.border, borderTopWidth: 1, paddingTop: space.md },
    link: { color: theme.text, backgroundColor: theme.chip, fontSize: 14, borderRadius: 999, paddingHorizontal: space.md, paddingVertical: 6, overflow: "hidden" },
    tag: { color: theme.muted },
    group: { gap: space.sm },
    nextSet: { gap: space.sm, borderTopColor: theme.border, borderTopWidth: 1, paddingTop: space.md },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.lg },
    chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: space.xl },
    editor: { backgroundColor: theme.background, borderRadius: 12, padding: space.md, gap: space.md },
    grow: { flex: 1 },
  });
}
