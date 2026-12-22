import {
  type CatalogRef,
  type EntryDTO,
  type EntrySave,
  type EventDTO,
  type EventRef,
  isDay,
  type LinkDetail,
  type LinkRole,
  type LookupHit,
  type NoteDTO,
  type PhotoRef,
  type ProposalDTO,
  ROLE_TARGET_KINDS,
  type SameNameProblem,
  type StopDTO,
  type ThingDTO,
  type ThingKind,
  WORK_MEDIA,
  type WorkData,
  type WorkMedium,
} from "@clio/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { type ComponentRef, useEffect, useEffectEvent, useRef, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { ApiError, api } from "@/lib/api";
import {
  describeLink,
  formatTime,
  KIND_WORDS,
  listed,
  MEDIUM_CHOICES,
  PROGRESS_CHOICES,
  REACTION_CHOICES,
  WORK_MEDIUM_WORDS,
  workWord,
} from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Cover } from "./Cover";
import { Photos } from "./Photos";
import type { StopAnswers } from "./StopCard";
import { Chip, Field, TextLink } from "./ui";
import { LOOKUPS, useLookupMedia, WorkLookup } from "./WorkLookup";

/** A person, place, dish or work on a link. `fresh` marks one that does not exist yet. */
export interface DraftThing {
  id: string;
  kind: ThingKind;
  name: string;
  /** It is made when the entry is saved, and not before. */
  fresh?: { data: Record<string, unknown>; allowSameName: boolean; catalog?: CatalogRef };
}

/** A title picked from a catalog: the one in the log that it already is, or a new one with what the catalog says about it. */
function thingOf(hit: LookupHit, things: ThingDTO[]): DraftThing {
  if (hit.inLog) return hit.inLog;
  const { catalog, title, medium, creators, year, cover } = hit;
  // The film of a book is another thing with the same name. Only for two books of one name does saving have to ask.
  const twins = things.filter((thing) => thing.kind === "work" && norm(thing.name) === norm(title));
  return {
    id: Crypto.randomUUID(),
    kind: "work",
    name: title,
    fresh: {
      data: { medium, ...(creators.length > 0 ? { creators } : {}), ...(year === null ? {} : { year }), ...(cover ? { cover } : {}) },
      allowSameName: twins.length > 0 && twins.every((thing) => thing.data.medium !== medium),
      catalog,
    },
  };
}

export interface DraftLink {
  key: string;
  role: LinkRole;
  detail: LinkDetail;
  thing: DraftThing;
  /** Set for someone new whom Immich recognized. Saving the entry teaches Clio who that face is. */
  immichId?: string;
}

/** An entry while it is being written. Nothing here is saved until Save. */
export interface Draft {
  id: string;
  /** False for an entry that has never been saved. */
  existing: boolean;
  date: string;
  title: string;
  body: string;
  tags: string;
  links: DraftLink[];
  /** The quick notes it is built from. */
  notes: NoteDTO[];
  mediaIds: string[];
  /** The photos in Immich it is built from. */
  photos: PhotoRef[];
  /** The calendar events it is built from. */
  events: EventRef[];
}

/** A blank entry for a day, optionally started from a quick note. */
export function newDraft(date: string, from?: NoteDTO): Draft {
  const words = (from?.text ?? from?.transcript ?? "").trim();
  // A short jotting makes a good title to trim. Anything longer belongs in the text.
  const short = words.length <= 80 && !words.includes("\n");
  return {
    id: Crypto.randomUUID(),
    existing: false,
    date,
    title: short ? words : "",
    body: short ? "" : words,
    tags: "",
    links: [],
    notes: from ? [from] : [],
    mediaIds: [],
    photos: [],
    events: [],
  };
}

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
    date: entry.date,
    title: entry.title ?? "",
    body: entry.body ?? "",
    tags: entry.tags.join(", "),
    links: entry.links.map((link) => ({ key: Crypto.randomUUID(), role: link.role, detail: link.detail, thing: link.thing })),
    notes: entry.sources.notes,
    mediaIds: entry.sources.media.map((file) => file.id),
    photos: entry.sources.photos,
    events: entry.sources.events,
  };
}

/**
 * A suggestion, laid out as an entry being written. It keeps the suggestion's
 * id, so saving it is what accepts the suggestion.
 */
export function draftOfProposal(date: string, proposal: ProposalDTO, dayNotes: NoteDTO[]): Draft {
  return {
    id: proposal.id,
    existing: false,
    date,
    title: proposal.title ?? "",
    body: proposal.body ?? "",
    tags: proposal.tags.join(", "),
    links: proposal.links.map((link) => ({ key: Crypto.randomUUID(), role: link.role, detail: link.detail, thing: link.thing })),
    notes: dayNotes.filter((note) => proposal.noteIds.includes(note.id)),
    mediaIds: [],
    photos: proposal.photos,
    events: proposal.events,
  };
}

/** What gets sent when the entry is saved. */
export function toSave(draft: Draft): EntrySave {
  // A new dish belongs to the place this entry is at.
  const place = draft.links.find((link) => link.role === "at")?.thing;
  const fresh = new Map<string, DraftThing>();
  for (const link of draft.links) if (link.thing.fresh) fresh.set(link.thing.id, link.thing);
  return {
    date: draft.date.trim(),
    title: draft.title.trim() || null,
    body: draft.body.trim() || null,
    status: "confirmed",
    tags: draft.tags
      .split(",")
      .map((tag) => tag.trim().replace(/^#/, ""))
      .filter(Boolean),
    links: draft.links.map((link) => ({ thingId: link.thing.id, role: link.role, detail: link.detail })),
    newThings: [...fresh.values()].map((thing) => ({
      id: thing.id,
      kind: thing.kind,
      name: thing.name,
      data: thing.fresh?.data,
      ...(thing.kind === "dish" && place ? { placeId: place.id } : {}),
      ...(thing.fresh?.allowSameName ? { allowSameName: true } : {}),
      ...(thing.fresh?.catalog ? { catalog: thing.fresh.catalog } : {}),
    })),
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
  if (!isDay(draft.date.trim())) return "The date should look like 2026-12-21.";
  if (!draft.title.trim() && !draft.body.trim() && draft.links.length === 0) {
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

/**
 * The card an entry is written and edited on: its words, who and what it
 * involved, tags, and the quick notes it came from. The same card will later
 * arrive filled in by a suggestion, to accept or change.
 */
export function EntryEditor(props: {
  draft: Draft;
  onChange: (draft: Draft) => void;
  /** Everything already in the log, to pick from. */
  things: ThingDTO[];
  onSaved: (entry: EntryDTO) => void;
  onCancel: () => void;
  onDeleted: () => void;
  /** Told when the part you are typing in opens or grows, so the page can bring it out from behind the keyboard. */
  onGrow?: (part: ComponentRef<typeof View>) => void;
}) {
  const { draft, onChange, things } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const [adding, setAdding] = useState<LinkRole | null>(null);
  const [openLink, setOpenLink] = useState<string | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [sameName, setSameName] = useState<SameNameProblem["sameName"]>([]);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  function refreshLists() {
    for (const key of ["day", "days", "inbox", "log", "things", "thing", "photos", "events", "connections", "lookup"]) {
      void client.invalidateQueries({ queryKey: [key] });
    }
  }

  const save = useMutation({
    mutationFn: () => api.saveEntry(draft.id, toSave(draft)),
    onSuccess: (entry) => {
      refreshLists();
      props.onSaved(entry);
    },
    onError: (error) => {
      if (error instanceof ApiError && error.sameName) setSameName(error.sameName);
    },
  });

  const remove = useMutation({
    mutationFn: async () => {
      try {
        await api.deleteEntry(draft.id);
      } catch (error) {
        // Already gone: an earlier try got through and only its answer was lost.
        if (!(error instanceof ApiError && error.status === 404)) throw error;
      }
    },
    onSuccess: () => {
      refreshLists();
      props.onDeleted();
    },
  });

  const busy = save.isPending || remove.isPending;

  function change(part: Partial<Draft>) {
    setMissing(null);
    onChange({ ...draft, ...part });
  }

  function trySave() {
    const problem = whatIsMissing(draft);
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
    change({ links });
    setSameName(sameName.filter((item) => item.id !== newId));
    save.reset();
  }

  /** "It is this one": what was only a name takes over what the catalog says. */
  function pickFound(newId: string, hit: LookupHit) {
    pickExisting(newId, thingOf(hit, things));
  }

  /** "It is a different one": make it anyway, on purpose. */
  function keepAsNew(newId: string) {
    change({
      links: draft.links.map((link) =>
        link.thing.id === newId && link.thing.fresh
          ? { ...link, thing: { ...link.thing, fresh: { ...link.thing.fresh, allowSameName: true } } }
          : link,
      ),
    });
    setSameName(sameName.filter((item) => item.id !== newId));
    save.reset();
  }

  const place = draft.links.find((link) => link.role === "at")?.thing ?? null;
  const problem = missing ?? (sameName.length > 0 ? null : (save.error?.message ?? remove.error?.message ?? null));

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
          <LinkPicker
            role={adding}
            things={things}
            links={draft.links}
            onPick={(thing) => addLink(adding, thing)}
            onCancel={() => setAdding(null)}
            onGrow={props.onGrow}
            theme={theme}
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
      <Field
        label="Date"
        value={draft.date}
        onChangeText={(date) => change({ date })}
        placeholder="2026-12-21"
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={10}
      />

      {sameName.map((item) => (
        <View key={item.id} style={styles.question}>
          <Text style={styles.questionText}>
            You already have {item.existing.map((match) => `"${match.name}"`).join(" and ")} in your log. Is "{item.name}"{" "}
            {item.existing.length === 1 ? "the same" : "one of them"}?
          </Text>
          <View style={styles.chips}>
            {item.existing.map((match) => (
              <Chip key={match.id} label={`Yes, ${match.name}`} onPress={() => pickExisting(item.id, match)} />
            ))}
            <Chip label={`No, a different ${KIND_WORDS[item.kind]}`} onPress={() => keepAsNew(item.id)} />
          </View>
        </View>
      ))}

      {problem ? <Text style={styles.problem}>{problem}</Text> : null}

      {confirmingDelete ? (
        <View style={styles.question}>
          <Text style={styles.questionText}>
            Delete this entry? The notes it came from go back to your inbox. People and places stay.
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

const norm = (text: string) => text.trim().toLowerCase();

/**
 * Finds someone or something already in the log, or offers to add a new one.
 * A new one is only kept on the card: it joins the log when the entry is saved.
 */
function LinkPicker(props: {
  role: LinkRole;
  things: ThingDTO[];
  links: DraftLink[];
  onPick: (thing: DraftThing) => void;
  onCancel: () => void;
  onGrow: ((part: ComponentRef<typeof View>) => void) | undefined;
  theme: Theme;
}) {
  const { role, links, onGrow } = props;
  const styles = makeStyles(props.theme);
  const box = useRef<ComponentRef<typeof View>>(null);
  const [query, setQuery] = useState("");
  /** For a mention, which can be anything: set once "book, film or show" is picked, to ask which. */
  const [askingMedium, setAskingMedium] = useState(false);
  /** Set once the name is to be looked up, to what it would be. */
  const [looking, setLooking] = useState<WorkMedium | null>(null);
  const canLookUp = useLookupMedia();

  const kinds = ROLE_TARGET_KINDS[role];
  const q = norm(query);
  const place = links.find((link) => link.role === "at")?.thing ?? null;
  const taken = new Set(links.filter((link) => link.role === role).map((link) => link.thing.id));

  // Things added on this card that are not saved yet can be picked again too.
  const known = new Set(props.things.map((thing) => thing.id));
  const pending = new Map<string, DraftThing>();
  for (const link of links) {
    if (link.thing.fresh && !known.has(link.thing.id)) pending.set(link.thing.id, link.thing);
  }
  const candidates: ThingDTO[] = [
    ...props.things,
    ...[...pending.values()].map((thing) => ({ ...thing, aliases: [], data: thing.fresh?.data ?? {}, place: null })),
  ].filter((thing) => kinds.includes(thing.kind) && !taken.has(thing.id));

  const named = (thing: ThingDTO) => norm(thing.name).includes(q) || thing.aliases.some((alias) => norm(alias).includes(q));
  const here = (thing: ThingDTO) => (thing.kind === "dish" && place && thing.place?.id === place.id ? 0 : 1);
  const starts = (thing: ThingDTO) => (q !== "" && norm(thing.name).startsWith(q) ? 0 : 1);
  const matches = candidates
    .filter((thing) => q === "" || named(thing))
    .sort((a, b) => here(a) - here(b) || starts(a) - starts(b) || a.name.localeCompare(b.name));
  const shown = matches.slice(0, 8);

  /** Things of this kind that already go by exactly this name. A dish only counts at the same place. */
  function sameNamed(kind: ThingKind): ThingDTO[] {
    return candidates.filter(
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
      fresh: { data, allowSameName: sameNamed(kind).length > 0 },
    });
  }

  const likely = LIKELY_MEDIA[role] ?? [];
  const media = [...likely, ...WORK_MEDIA.filter((medium) => !likely.includes(medium))];
  const lookUpAs = canLookUp.filter((medium) => likely.length === 0 || likely.includes(medium));
  const onlyKind = kinds.length === 1 ? kinds[0] : undefined;
  const already = onlyKind ? sameNamed(onlyKind) : [];

  function makeRoom() {
    if (box.current) onGrow?.(box.current);
  }
  const makeRoomNow = useEffectEvent(makeRoom);
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => makeRoomNow());
    return () => shown.remove();
  }, []);

  return (
    <View ref={box} style={styles.picker} onLayout={makeRoom}>
      <View style={styles.sourceRow}>
        <Text style={styles.optionLabel}>{PROMPTS[role]}</Text>
        <TextLink label="Cancel" onPress={props.onCancel} />
      </View>
      <TextInput
        style={styles.search}
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          setAskingMedium(false);
          setLooking(null);
        }}
        placeholder="Type a name"
        placeholderTextColor={props.theme.muted}
        accessibilityLabel={PROMPTS[role]}
        autoFocus
        autoCorrect={false}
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
              kinds.length > 1 ? KIND_WORDS[thing.kind] : null,
              thing.place ? `at ${thing.place.name}` : null,
              thing.aliases.length > 0 ? `also ${thing.aliases.join(", ")}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </Pressable>
      ))}
      {matches.length > shown.length ? <Text style={styles.resultNote}>Keep typing to narrow it down.</Text> : null}
      {q !== "" && matches.length === 0 ? <Text style={styles.resultNote}>Nothing in your log by that name yet.</Text> : null}
      {q === "" && candidates.length === 0 ? <Text style={styles.resultNote}>Type a name to add the first one.</Text> : null}

      {q === "" ? null : onlyKind && onlyKind !== "work" ? (
        <Pressable style={styles.result} onPress={() => pickNew(onlyKind)} accessibilityRole="button">
          <Text style={styles.resultNew}>
            {already.length > 0
              ? `Add a different ${KIND_WORDS[onlyKind]} also called "${query.trim()}"`
              : `Add "${query.trim()}" as a new ${KIND_WORDS[onlyKind]}`}
          </Text>
          {onlyKind === "dish" && place ? <Text style={styles.resultNote}>It will belong to {place.name}.</Text> : null}
        </Pressable>
      ) : onlyKind === "work" || askingMedium ? (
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
            {media.map((medium) => (
              <Chip key={medium} label={WORK_MEDIUM_WORDS[medium]} onPress={() => pickNew("work", { medium })} />
            ))}
          </View>
        </View>
      ) : (
        <View style={styles.options}>
          <Text style={styles.optionLabel}>New: "{query.trim()}" is a…</Text>
          <View style={styles.chips}>
            <Chip label="Person" onPress={() => pickNew("person")} />
            <Chip label="Place" onPress={() => pickNew("place")} />
            <Chip label="Dish or drink" onPress={() => pickNew("dish")} />
            <Chip label="Book, film or show" onPress={() => setAskingMedium(true)} />
          </View>
        </View>
      )}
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
    picker: { borderWidth: 1, borderColor: theme.border, borderRadius: 12, padding: space.md, gap: space.sm },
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
    resultNew: { color: theme.accent, fontSize: 16, fontWeight: "600" },
    resultNote: { color: theme.muted, fontSize: 13, lineHeight: 18 },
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
