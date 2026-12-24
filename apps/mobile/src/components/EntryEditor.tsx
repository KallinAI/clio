import {
  type EntryDTO,
  type EntrySave,
  type EventDTO,
  type EventRef,
  type LinkDetail,
  type LinkRole,
  type LookupHit,
  type NoteDTO,
  type PhotoRef,
  ROLE_TARGET_KINDS,
  type SameNameProblem,
  setsBeside,
  type StopDTO,
  type ThingDTO,
  UNKNOWN_DATE,
  valueText,
  type WorkData,
  type WorkMedium,
} from "@forget-me-not/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { ApiError, api } from "@/lib/api";
import { type DraftThing, norm, thingOf, toNewThing } from "@/lib/draftThing";
import {
  describeLink,
  formatDate,
  formatTime,
  KIND_WORDS,
  listed,
  MEDIUM_CHOICES,
  PROGRESS_CHOICES,
  REACTION_CHOICES,
  readWhen,
  typedWhen,
  workWord,
} from "@/lib/format";
import { refreshLog } from "@/lib/refresh";
import { typedTags } from "@/lib/tags";
import { space, type Theme, useTheme } from "@/lib/theme";
import type { MakeRoom } from "@/lib/useBringUp";
import { Cover } from "./Cover";
import { Photos } from "./Photos";
import { SameName } from "./SameName";
import type { StopAnswers } from "./StopCard";
import { type DraftValue, TagDetails } from "./TagDetails";
import { ThingPicker } from "./ThingPicker";
import { Chip, Field, TextLink } from "./ui";
import { LOOKUPS, useLookupMedia, WorkLookup } from "./WorkLookup";

export interface DraftLink {
  key: string;
  role: LinkRole;
  detail: LinkDetail;
  thing: DraftThing;
  /** Set for someone new whom Immich recognized. Saving the entry ties that face to them. */
  immichId?: string;
}

/** An entry while it is being written. Nothing here is saved until Save. */
export interface Draft {
  id: string;
  /** False for an entry that has never been saved. */
  existing: boolean;
  /** As typed: "Dec 21, 2026", "May 2019", "2019". Empty for something you did without knowing when. */
  when: string;
  title: string;
  body: string;
  tags: string;
  /** What it says for the details of those tags. */
  values: DraftValue[];
  links: DraftLink[];
  /** The quick notes it is built from. */
  notes: NoteDTO[];
  mediaIds: string[];
  /** The photos in Immich it is built from. */
  photos: PhotoRef[];
  /** The calendar events it is built from. */
  events: EventRef[];
  /** Other entries that became part of it, and go once it is saved. */
  joined: string[];
}

/** A blank entry for a day. */
export const newDraft = (date: string): Draft => ({
  id: Crypto.randomUUID(),
  existing: false,
  when: typedWhen(date),
  title: "",
  body: "",
  tags: "",
  values: [],
  links: [],
  notes: [],
  mediaIds: [],
  photos: [],
  events: [],
  joined: [],
});

/** An entry started from a stop: its photos, the place if it is known, and everyone who is. */
export function draftOfStop(date: string, stop: StopDTO, { place, newPeople }: StopAnswers): Draft {
  // Someone in a photo you took was there with you. Changeable on the card, like everything else.
  const beside = (thing: DraftThing, immichId?: string): DraftLink => ({
    key: Crypto.randomUUID(),
    role: "with",
    detail: { medium: "in_person" },
    thing,
    ...(immichId ? { immichId } : {}),
  });
  const people = [
    ...stop.people.flatMap((face) => (face.person ? [beside(face.person)] : [])),
    ...newPeople.map((face) =>
      beside({ id: Crypto.randomUUID(), kind: "person", name: face.name, fresh: { data: {}, allowSameName: false } }, face.immichId),
    ),
  ];
  const names = people.map((link) => link.thing.name);
  return {
    ...newDraft(date),
    title: place ? [place.name, ...(names.length > 0 ? [`with ${listed(names)}`] : [])].join(" ") : "",
    links: [...(place ? [{ key: Crypto.randomUUID(), role: "at" as const, detail: {}, thing: place }] : []), ...people],
    photos: stop.photos,
  };
}

export const refOf = ({ id, title, startsAt }: EventRef): EventRef => ({ id, title, startsAt });

/** An entry started from a calendar event: what it was called, where, and whoever it names. */
export function draftOfEvent(date: string, event: EventDTO): Draft {
  const [known, another] = event.places;
  const place: DraftThing | null = event.newPlace
    ? { id: Crypto.randomUUID(), kind: "place", name: event.newPlace, fresh: { data: {}, allowSameName: false } }
    : known && !another
      ? known
      : null;
  return {
    ...newDraft(date),
    title: event.title,
    links: [
      ...(place ? [{ key: Crypto.randomUUID(), role: "at" as const, detail: {}, thing: place }] : []),
      // At a place, so in person. Without one it could as well have been a call, and saving asks.
      ...event.people.map((person) => ({
        key: Crypto.randomUUID(),
        role: "with" as const,
        detail: place ? { medium: "in_person" as const } : {},
        thing: person,
      })),
    ],
    events: [refOf(event)],
  };
}

export function draftOf(entry: EntryDTO): Draft {
  return {
    id: entry.id,
    existing: true,
    when: typedWhen(entry.date),
    title: entry.title ?? "",
    body: entry.body ?? "",
    tags: entry.tags.join(", "),
    values: entry.tagValues.map(({ tag, name, thing, words, set }) => ({ key: Crypto.randomUUID(), tag, detail: name, thing, words, set })),
    links: entry.links.map((link) => ({ key: Crypto.randomUUID(), role: link.role, detail: link.detail, thing: link.thing })),
    notes: entry.sources.notes,
    mediaIds: entry.sources.media.map((file) => file.id),
    photos: entry.sources.photos,
    events: entry.sources.events,
    joined: [],
  };
}

/** Makes another entry part of the one being written: its words, who and what, and everything it was built from. */
export function joinInto(draft: Draft, entry: EntryDTO): Draft {
  const other = draftOf(entry);
  const all = <T,>(ours: T[], theirs: T[], key: (item: T) => string) => [...ours, ...theirs.filter((item) => !ours.some((mine) => key(mine) === key(item)))];
  // A title that the assistant made up says nothing you said.
  const words = other.body && entry.filledIn ? [other.body] : [other.title, other.body];
  return {
    ...draft,
    body: [draft.body.trim(), ...words].filter(Boolean).join("\n\n"),
    tags: [...new Set([draft.tags, other.tags].flatMap(typedTags))].join(", "),
    values: all(draft.values, setsBeside(draft.values, other.values, ({ detail }) => detail), (value) => norm([value.tag, value.set, value.detail, value.thing?.id ?? valueText(value)].join(" "))),
    links: all(draft.links, other.links, ({ role, thing }) => `${role} ${thing.id}`),
    notes: all(draft.notes, other.notes, ({ id }) => id),
    mediaIds: all(draft.mediaIds, other.mediaIds, (id) => id),
    photos: all(draft.photos, other.photos, ({ id }) => id),
    events: all(draft.events, other.events, ({ id }) => id),
    joined: [...draft.joined, entry.id],
  };
}

/** What gets sent when the entry is saved. */
export function toSave(draft: Draft): EntrySave {
  // A new dish belongs to the place this entry is at.
  const place = draft.links.find((link) => link.role === "at")?.thing;
  const tags = typedTags(draft.tags);
  // A tag that was taken out takes what was said for it along.
  const values = draft.values.filter((value) => valueText(value).trim() !== "" && tags.some((tag) => norm(tag) === norm(value.tag)));
  const fresh = new Map<string, DraftThing>();
  for (const { thing } of [...draft.links, ...values]) if (thing?.fresh) fresh.set(thing.id, thing);
  return {
    date: readWhen(draft.when) ?? "",
    title: draft.title.trim() || null,
    body: draft.body.trim() || null,
    status: "confirmed",
    tags,
    tagValues: values.map((value) => ({ tag: value.tag, detail: value.detail, ...(value.thing ? { thingId: value.thing.id } : { words: valueText(value).trim() }), set: value.set })),
    links: draft.links.map((link) => ({ thingId: link.thing.id, role: link.role, detail: link.detail })),
    newThings: [...fresh.values()].map((thing) => toNewThing(thing, place)),
    noteIds: draft.notes.map((note) => note.id),
    mediaIds: draft.mediaIds,
    photos: draft.photos,
    events: draft.events,
    photoPeople: draft.links.flatMap((link) =>
      link.immichId && link.role === "with" ? [{ immichId: link.immichId, personId: link.thing.id }] : [],
    ),
  };
}

/** What is still missing, in plain words. Null when the entry can be saved. */
export function whatIsMissing(draft: Draft): string | null {
  if (readWhen(draft.when) === null) return "Write when like Dec 21, 2026, May 2019 or 2019. Leave it empty if you don't know.";
  if (!draft.title.trim() && !draft.body.trim() && draft.links.length === 0 && !toSave(draft).tagValues?.length) {
    return "Add a title, a few words, or someone or something it involved.";
  }
  const unsaid = draft.links.find((link) => link.role === "with" && !link.detail.medium);
  if (unsaid) return `Say how you were with ${unsaid.thing.name}: in person, on a call, or another way.`;
  return null;
}

const ADD_LABELS: { role: LinkRole; label: string }[] = [
  { role: "with", label: "With someone" },
  { role: "at", label: "At a place" },
  { role: "ate", label: "Ate" },
  { role: "drank", label: "Drank" },
  { role: "watched", label: "Watched" },
  { role: "read", label: "Read" },
  { role: "listened", label: "Listened to" },
  { role: "played", label: "Played" },
  { role: "mentioned", label: "Mentioned" },
];

const PROMPTS: Record<LinkRole, string> = {
  with: "Who were you with?",
  at: "Where were you?",
  ate: "What did you eat?",
  drank: "What did you drink?",
  watched: "What did you watch?",
  read: "What did you read?",
  listened: "What did you listen to?",
  played: "What did you play?",
  mentioned: "Who or what came up?",
};

/** The kinds of work most likely meant by each way of taking one in, listed first. */
const LIKELY_MEDIA: Partial<Record<LinkRole, WorkMedium[]>> = {
  watched: ["movie", "tv"],
  read: ["book"],
  listened: ["album", "song", "podcast"],
  played: ["game"],
};

const WORK_ROLES: LinkRole[] = ["watched", "read", "listened", "played"];

/** Deletes an entry. One that is gone already will do: an earlier try got through and only its answer was lost. */
async function takeOut(id: string): Promise<void> {
  try {
    await api.deleteEntry(id);
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 404)) throw error;
  }
}

/**
 * The card an entry is written and edited on: its words, who and what it
 * involved, tags, and the notes it came from.
 */
export function EntryEditor(props: {
  draft: Draft;
  onChange: (draft: Draft) => void;
  /** Everything already in the log, to pick from. */
  things: ThingDTO[];
  onSaved: (entry: EntryDTO) => void;
  onCancel: () => void;
  onDeleted: () => void;
  onGrow?: MakeRoom;
  /** It is written for its tag, so the details of that are asked for first. */
  detailsFirst?: boolean;
}) {
  const { draft, onChange, things } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const [adding, open] = useState<LinkRole | null>(null);
  /** A name that is typed into a box and not picked yet. */
  const typed = useRef("");
  const setAdding = (role: LinkRole | null) => {
    typed.current = "";
    open(role);
  };
  const [openLink, setOpenLink] = useState<string | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [sameName, setSameName] = useState<SameNameProblem["sameName"]>([]);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const save = useMutation({
    mutationFn: async () => {
      const entry = await api.saveEntry(draft.id, toSave(draft));
      // What they said is in this one now. One that could not be taken out is still there to see, and to delete.
      await Promise.allSettled(draft.joined.map(takeOut));
      return entry;
    },
    onSuccess: (entry) => {
      void refreshLog(client);
      props.onSaved(entry);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.sameName) setSameName(error.sameName);
    },
  });

  const remove = useMutation({
    mutationFn: () => takeOut(draft.id),
    onSuccess: () => {
      void refreshLog(client);
      props.onDeleted();
    },
  });

  const busy = save.isPending || remove.isPending;

  function change(part: Partial<Draft>) {
    setMissing(null);
    onChange({ ...draft, ...part });
  }

  function trySave() {
    const name = typed.current.trim();
    const problem = name ? `“${name}” is typed but not picked yet. Choose who or what that is, or press Cancel there.` : whatIsMissing(draft);
    setMissing(problem);
    if (problem) {
      const unsaid = draft.links.find((link) => link.role === "with" && !link.detail.medium);
      if (unsaid) setOpenLink(unsaid.key);
      return;
    }
    setSameName([]);
    save.mutate();
  }

  function addLink(role: LinkRole, thing: DraftThing) {
    // Whoever else was there was most likely there the same way.
    const before = draft.links.filter((link) => link.role === "with").at(-1)?.detail.medium;
    const link: DraftLink = {
      key: Crypto.randomUUID(),
      role,
      thing,
      detail: role === "with" && before ? { medium: before } : {},
    };
    change({ links: [...draft.links, link] });
    setOpenLink(link.key);
    setAdding(null);
  }

  function changeLink(key: string, detail: LinkDetail) {
    change({ links: draft.links.map((link) => (link.key === key ? { ...link, detail } : link)) });
  }

  /** What was said for the details of a tag, with one of the things in it put in place of another. */
  const valuesWith = (newId: string, thing: (before: DraftThing) => DraftThing) =>
    draft.values.map((value) => (value.thing?.id === newId ? { ...value, thing: thing(value.thing) } : value));

  /** "It is the one I already have": point the links at it instead of making that new thing. */
  function pickExisting(newId: string, existing: DraftThing) {
    const seen = new Set<string>();
    const links = draft.links
      .map((link) => (link.thing.id === newId ? { ...link, thing: existing } : link))
      .filter((link) => {
        const key = `${link.role}:${link.thing.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    change({ links, values: valuesWith(newId, () => existing) });
    setSameName(sameName.filter((item) => item.id !== newId));
    save.reset();
  }

  /** "It is this one": what was only a name takes over what the catalog says. */
  function pickFound(newId: string, hit: LookupHit) {
    pickExisting(newId, thingOf(hit, things));
  }

  /** "It is a different one": make it anyway, on purpose. */
  function keepAsNew(newId: string) {
    const another = (thing: DraftThing): DraftThing => (thing.fresh ? { ...thing, fresh: { ...thing.fresh, allowSameName: true } } : thing);
    change({ links: draft.links.map((link) => (link.thing.id === newId ? { ...link, thing: another(link.thing) } : link)), values: valuesWith(newId, another) });
    setSameName(sameName.filter((item) => item.id !== newId));
    save.reset();
  }

  const place = draft.links.find((link) => link.role === "at")?.thing ?? null;
  const pending = [...draft.links.map((link) => link.thing), ...draft.values.flatMap(({ thing }) => thing ?? [])];
  const problem = missing ?? (sameName.length > 0 ? null : (save.error?.message ?? remove.error?.message ?? null));
  const details = <TagDetails tags={typedTags(draft.tags)} values={draft.values} onChange={(values) => change({ values })} things={things} pending={pending} onType={(text) => (typed.current = text)} onGrow={props.onGrow} />;

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{draft.existing ? "Edit entry" : "New entry"}</Text>

      {draft.notes.length > 0 ? (
        <View style={styles.sources}>
          <Text style={styles.label}>From your {draft.notes.length === 1 ? "note" : "notes"}</Text>
          {draft.notes.map((note) => (
            <View key={note.id} style={styles.sourceRow}>
              <Text style={styles.sourceText} numberOfLines={3}>
                <Text style={styles.sourceTime}>{formatTime(note.capturedAt, note.timezone)} </Text>
                {note.text ?? note.transcript ?? describeFiles(note)}
              </Text>
              <TextLink
                label="Take out"
                onPress={() => change({ notes: draft.notes.filter((other) => other.id !== note.id) })}
                accessibilityLabel="Take this note out of the entry"
              />
            </View>
          ))}
        </View>
      ) : null}

      {draft.events.length > 0 ? (
        <View style={styles.sources}>
          <Text style={styles.label}>From your calendar</Text>
          {draft.events.map((event) => (
            <View key={event.id} style={styles.sourceRow}>
              <Text style={styles.sourceText} numberOfLines={3}>
                {event.title}
              </Text>
              <TextLink
                label="Take out"
                onPress={() => change({ events: draft.events.filter((other) => other.id !== event.id) })}
                accessibilityLabel={`Take ${event.title} out of the entry`}
              />
            </View>
          ))}
        </View>
      ) : null}

      {draft.photos.length > 0 ? (
        <View style={styles.sources}>
          <Text style={styles.label}>Photos</Text>
          <Photos photos={draft.photos} onRemove={(id) => change({ photos: draft.photos.filter((photo) => photo.id !== id) })} />
        </View>
      ) : null}

      {props.detailsFirst ? details : null}
      <Field
        label="Title"
        value={draft.title}
        onChangeText={(title) => change({ title })}
        placeholder="What happened, in a few words"
        maxLength={300}
      />
      <Field
        label="More about it"
        grow
        value={draft.body}
        onChangeText={(body) => change({ body })}
        placeholder="Anything you want to remember"
      />

      <View style={styles.group}>
        <Text style={styles.label}>Who, where and what</Text>
        {draft.links.map((link) => (
          <LinkRow
            key={link.key}
            link={link}
            place={place}
            open={openLink === link.key}
            onOpen={() => setOpenLink(openLink === link.key ? null : link.key)}
            onChange={(detail) => changeLink(link.key, detail)}
            onFound={(hit) => pickFound(link.thing.id, hit)}
            onRemove={() => change({ links: draft.links.filter((other) => other.key !== link.key) })}
            theme={theme}
          />
        ))}
        {adding ? (
          <ThingPicker
            prompt={PROMPTS[adding]}
            kinds={ROLE_TARGET_KINDS[adding]}
            likely={LIKELY_MEDIA[adding]}
            things={things}
            pending={pending}
            taken={new Set(draft.links.filter((link) => link.role === adding).map((link) => link.thing.id))}
            place={place}
            onType={(text) => (typed.current = text)}
            onPick={(thing) => addLink(adding, thing)}
            onCancel={() => setAdding(null)}
            onGrow={props.onGrow}
          />
        ) : (
          <View style={styles.chips}>
            {ADD_LABELS.map(({ role, label }) => (
              <Chip key={role} label={`+ ${label}`} onPress={() => setAdding(role)} accessibilityLabel={`Add: ${label}`} />
            ))}
          </View>
        )}
      </View>

      <Field
        label="Tags"
        value={draft.tags}
        onChangeText={(tags) => change({ tags })}
        placeholder="Separated by commas, like birthday, family"
        autoCapitalize="none"
      />
      {props.detailsFirst ? null : details}
      <View style={styles.group}>
        <Field
          label="When"
          value={draft.when}
          onChangeText={(when) => change({ when })}
          placeholder="Dec 21, 2026, May 2019, 2019, or empty"
          autoCorrect={false}
          maxLength={40}
        />
        {readWhen(draft.when) === UNKNOWN_DATE ? <Text style={styles.label}>No date. It goes to the end of your log, under “{formatDate(UNKNOWN_DATE)}”.</Text> : null}
      </View>

      {sameName.map((item) => (
        <SameName key={item.id} item={item} onExisting={(match) => pickExisting(item.id, match)} onNew={() => keepAsNew(item.id)} />
      ))}

      {problem ? <Text style={styles.problem}>{problem}</Text> : null}

      {confirmingDelete ? (
        <View style={styles.question}>
          <Text style={styles.questionText}>
            {draft.notes.length > 0
              ? "Delete this entry? You can put your note back at the bottom of its day. People and places you added yourself stay."
              : "Delete this entry? People and places stay."}
          </Text>
          <View style={styles.actions}>
            <TextLink label="Yes, delete it" danger onPress={() => remove.mutate()} disabled={busy} />
            <TextLink label="Keep it" onPress={() => setConfirmingDelete(false)} disabled={busy} />
          </View>
        </View>
      ) : (
        <View style={styles.buttons}>
          <View style={styles.grow}>
            <BigButton label="Save" onPress={trySave} busy={save.isPending} disabled={busy || sameName.length > 0} />
          </View>
          <TextLink label="Cancel" onPress={props.onCancel} disabled={busy} />
          {draft.existing ? <TextLink label="Delete" danger onPress={() => setConfirmingDelete(true)} disabled={busy} /> : null}
        </View>
      )}
    </View>
  );
}

function describeFiles(note: NoteDTO): string {
  const photos = note.media.filter((file) => file.kind === "photo").length;
  const voice = note.media.filter((file) => file.kind === "audio").length;
  const parts = [photos > 0 ? (photos === 1 ? "A photo" : `${photos} photos`) : null, voice > 0 ? "a voice note" : null].filter(Boolean);
  return parts.length > 0 ? parts.join(" and ") : "A note with no words";
}

/** One link on the card. Tap it to say more about it. */
function LinkRow(props: {
  link: DraftLink;
  /** Where the entry is at, which is where a new dish belongs. */
  place: DraftThing | null;
  open: boolean;
  onOpen: () => void;
  onChange: (detail: LinkDetail) => void;
  /** A new book or show was looked up, and this is the one. */
  onFound: (hit: LookupHit) => void;
  onRemove: () => void;
  theme: Theme;
}) {
  const { link, open } = props;
  const styles = makeStyles(props.theme);
  const { role, detail } = link;
  const needsMedium = role === "with" && !detail.medium;
  const media = useLookupMedia();
  const [looking, setLooking] = useState(false);
  // A new book or show that is only a name so far.
  const medium = link.thing.kind === "work" && !link.thing.fresh?.catalog ? media.find((one) => one === link.thing.fresh?.data.medium) : undefined;
  const fresh = link.thing.fresh
    ? link.thing.kind === "dish" && props.place
      ? `New dish at ${props.place.name}`
      : `New ${link.thing.kind === "work" ? workWord(link.thing.fresh.data.medium) : KIND_WORDS[link.thing.kind]}`
    : null;

  /** Tapping the choice that is already picked clears it. */
  function toggle<K extends "reaction" | "progress">(key: K, value: NonNullable<LinkDetail[K]>) {
    props.onChange({ ...detail, [key]: detail[key] === value ? undefined : value });
  }

  /** What a catalog said about it, so you can see that it is the right one. */
  const details = link.thing.fresh?.catalog ? (link.thing.fresh.data as Partial<WorkData>) : null;
  const about = [details?.creators?.join(", "), details?.year].filter(Boolean).join(", ");

  return (
    <View style={[styles.link, needsMedium && styles.linkNeedsAnswer]}>
      <View style={styles.sourceRow}>
        {details?.cover ? <Cover cover={details.cover} width={36} preview /> : null}
        <Pressable
          onPress={props.onOpen}
          style={styles.grow}
          accessibilityRole="button"
          accessibilityLabel={`${describeLink(link)}. ${open ? "Hide" : "Show"} choices`}
        >
          <Text style={styles.linkText}>{describeLink(link)}</Text>
          {about ? <Text style={styles.linkNote}>{about}</Text> : null}
          {fresh ? <Text style={styles.linkNote}>{fresh}. Added to your log when you save.</Text> : null}
          {needsMedium && !open ? <Text style={styles.problemSmall}>Say how you were with them.</Text> : null}
        </Pressable>
        <TextLink label="Remove" onPress={props.onRemove} accessibilityLabel={`Remove ${link.thing.name}`} />
      </View>

      {open && medium ? (
        looking ? (
          <WorkLookup words={link.thing.name} medium={medium} onPick={props.onFound} />
        ) : (
          <TextLink label={`Look it up for its ${LOOKUPS[medium]?.brings}`} onPress={() => setLooking(true)} />
        )
      ) : null}

      {open && role === "with" ? (
        <View style={styles.options}>
          <Text style={styles.optionLabel}>How were you with them?</Text>
          <View style={styles.chips}>
            {MEDIUM_CHOICES.map((choice) => (
              <Chip
                key={choice.value}
                label={choice.label}
                selected={detail.medium === choice.value}
                onPress={() => props.onChange({ ...detail, medium: choice.value })}
              />
            ))}
          </View>
        </View>
      ) : null}

      {open && WORK_ROLES.includes(role) ? (
        <View style={styles.options}>
          <Text style={styles.optionLabel}>How far along? (optional)</Text>
          <View style={styles.chips}>
            {PROGRESS_CHOICES.map((choice) => (
              <Chip
                key={choice.value}
                label={choice.label}
                selected={detail.progress === choice.value}
                onPress={() => toggle("progress", choice.value)}
              />
            ))}
          </View>
        </View>
      ) : null}

      {open && role !== "with" && role !== "mentioned" ? (
        <View style={styles.options}>
          <Text style={styles.optionLabel}>How was it? (optional)</Text>
          <View style={styles.chips}>
            {REACTION_CHOICES.map((choice) => (
              <Chip
                key={choice.value}
                label={choice.label}
                selected={detail.reaction === choice.value}
                onPress={() => toggle("reaction", choice.value)}
              />
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.accent,
      borderWidth: 1.5,
      borderRadius: 16,
      padding: space.lg,
      gap: space.md,
    },
    cardTitle: { color: theme.text, fontSize: 17, fontWeight: "700" },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    group: { gap: space.sm },
    grow: { flex: 1 },
    sources: { gap: space.xs },
    sourceRow: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.md },
    sourceText: { flex: 1, color: theme.text, fontSize: 15, lineHeight: 21 },
    sourceTime: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    link: {
      borderWidth: 1,
      borderColor: theme.border,
      borderRadius: 12,
      paddingHorizontal: space.md,
      paddingVertical: space.sm,
      gap: space.sm,
    },
    linkNeedsAnswer: { borderColor: theme.danger },
    linkText: { color: theme.text, fontSize: 16, fontWeight: "600" },
    linkNote: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    options: { gap: space.xs },
    optionLabel: { color: theme.muted, fontSize: 14, flex: 1 },
    question: {
      backgroundColor: theme.background,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 12,
      padding: space.md,
      gap: space.sm,
    },
    questionText: { color: theme.text, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    problemSmall: { color: theme.danger, fontSize: 13 },
    buttons: { flexDirection: "row", alignItems: "center", gap: space.lg },
    actions: { flexDirection: "row", gap: space.xl },
  });
}
