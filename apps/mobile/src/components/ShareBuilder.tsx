import { aboutOf, namedIn, namesOn, pageOf, type ShareableEntry, type ShareChoices, type ShareDTO, type ShareLookDTO, type SharePhoto, wordsOf } from "@clio/schema";
import { useMutation } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { api } from "@/lib/api";
import { keepPageDraft } from "@/lib/drafts";
import { formatDate, formatDay, listed, plural } from "@/lib/format";
import { HOW_LONG, type PageDraft, sharedPhotoSource } from "@/lib/shares";
import { space, type Theme, useTheme } from "@/lib/theme";
import { type MakeRoom, useRoomToType } from "@/lib/useBringUp";
import { useSessionHeaders } from "@/lib/useSessionHeaders";
import { SharedPreview } from "./SharedPreview";
import { Chip, Field, TextLink } from "./ui";

type Chosen = ShareChoices["entries"][number];

/** How many entries to show before "Show the others". */
const AT_FIRST = 40;
/** How many photos of one entry to show before "+12". */
const PHOTOS_AT_FIRST = 11;

/** What goes on a page to share: every entry with what it says there and its photos, for you to take out or to write about. */
export function ShareBuilder(props: {
  look: ShareLookDTO;
  first: PageDraft;
  /** What this is kept as while it is not shared. */
  keptAs: string;
  userId: string;
  /** Whether a page is up already that this one takes the place of. */
  isUp: boolean;
  onGrow: MakeRoom;
  onToTop: () => void;
  onShared: (share: ShareDTO) => void;
  onCancel: () => void;
}) {
  const { look, isUp, onGrow } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [draft, setDraftHere] = useState(props.first);
  const [looking, setLooking] = useState(false);
  const [all, setAll] = useState(false);
  const { choices } = draft;

  function setDraft(next: PageDraft) {
    keepPageDraft(props.userId, props.keptAs, next);
    setDraftHere(next);
  }
  const choose = (part: Partial<ShareChoices>) => setDraft({ ...draft, choices: { ...choices, ...part } });
  const change = (id: string, part: Partial<Chosen>) => choose({ entries: choices.entries.map((chosen) => (chosen.id === id ? { ...chosen, ...part } : chosen)) });
  function leaveOut(chosen: Chosen) {
    setDraft({ ...draft, choices: { ...choices, entries: choices.entries.filter(({ id }) => id !== chosen.id) }, aside: [...draft.aside, chosen] });
  }
  function putOn({ id, photos }: ShareableEntry) {
    const back = draft.aside.find((chosen) => chosen.id === id) ?? { id, text: "", photos: photos.map((photo) => photo.id) };
    setDraft({ ...draft, choices: { ...choices, entries: [...choices.entries, back] }, aside: draft.aside.filter((chosen) => chosen.id !== id) });
  }

  const share = useMutation({
    mutationFn: () => api.putShare(draft.id, { of: look.of, choices }),
    onSuccess: (made) => {
      keepPageDraft(props.userId, props.keptAs, null);
      props.onShared(made);
    },
  });

  const page = pageOf(choices, look.entries);
  const photos = page.days.reduce((count, { parts }) => count + parts.reduce((sum, part) => sum + part.photos.length, 0), 0);
  const names = namesOn(choices, look);
  const wordless = look.entries.filter((entry) => wordsOf(entry) !== "" && choices.entries.some(({ id, text }) => id === entry.id && text.trim() === ""));
  const shown = all || look.entries.length <= AT_FIRST + 5 ? look.entries : look.entries.slice(0, AT_FIRST);
  const problem = share.error?.message;

  const send = (
    <View style={styles.section}>
      <Text style={styles.muted}>
        {page.days.length === 0 ? "There is nothing on it yet." : `${choices.title.trim() === "" ? "It needs a title. " : ""}On it: ${plural(choices.entries.length, "entry", "entries")}${photos > 0 ? `, ${plural(photos, "photo", "photos")}` : ""}.`}{" "}
        {names.length > 0 ? `It names ${listed(names)}.` : "It names nobody you have in your log."}
      </Text>
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      <BigButton label={isUp ? "Put this up instead" : "Share it"} onPress={() => share.mutate()} busy={share.isPending} disabled={choices.title.trim() === "" || page.days.length === 0} />
      <View style={styles.links}>
        <TextLink
          label={looking ? "Back to choosing" : "See how it looks"}
          onPress={() => {
            setLooking(!looking);
            props.onToTop();
          }}
          disabled={page.days.length === 0 && !looking}
        />
        <TextLink
          label="Cancel"
          onPress={() => {
            keepPageDraft(props.userId, props.keptAs, null);
            props.onCancel();
          }}
          disabled={share.isPending}
        />
      </View>
    </View>
  );

  if (looking) {
    return (
      <>
        <Text style={styles.muted}>This is all that will be on it. Tap a photo to see it larger.</Text>
        <SharedPreview page={page} />
        {send}
      </>
    );
  }
  return (
    <>
      <Text style={styles.body}>Anyone with the link can open it, without a login. It has only what you see here, and it stays the way it is when your log changes.</Text>
      <Field label="Title" value={choices.title} onChangeText={(title) => choose({ title })} maxLength={120} />
      <Field label="A few words at the top, if you like" value={choices.intro} onChangeText={(intro) => choose({ intro })} maxLength={5000} grow minHeight={64} />

      {look.entries.some(({ where, who }) => where !== null || who.length > 0) ? (
        <View style={styles.section}>
          <Text style={styles.label}>What it says by itself</Text>
          <View style={styles.chips}>
            <Chip label="Where it was" selected={choices.where} onPress={() => choose({ where: !choices.where })} />
            <Chip label="Who was there" selected={choices.who} onPress={() => choose({ who: !choices.who })} />
          </View>
          {choices.where && !choices.who && look.entries.some(({ where, whereUnnamed }) => where !== whereUnnamed) ? <Text style={styles.note}>Of a place that is somebody’s, it says only the town.</Text> : null}
        </View>
      ) : null}

      <View style={styles.section}>
        <Text style={styles.heading}>On the page</Text>
        {look.more ? <Text style={styles.muted}>More than fit on one page have this. These are the last {look.entries.length}.</Text> : null}
        {wordless.length > 0 ? (
          <View style={styles.links}>
            <Text style={styles.muted}>Your own words are not on it until you put them there.</Text>
            {wordless.length > 1 ? (
              <TextLink
                label="Use my words for all"
                onPress={() => choose({ entries: choices.entries.map((chosen) => ({ ...chosen, text: chosen.text.trim() || wordsOf(wordless.find(({ id }) => id === chosen.id) ?? { title: null, body: null }) })) })}
              />
            ) : null}
          </View>
        ) : null}
        {shown.map((entry, at) => {
          const chosen = choices.entries.find(({ id }) => id === entry.id);
          const { where, who } = aboutOf(entry, choices);
          return (
            <View key={entry.id} style={styles.section}>
              {entry.date !== shown[at - 1]?.date ? <Text style={styles.day}>{entry.date.length === 10 ? formatDay(entry.date) : formatDate(entry.date)}</Text> : null}
              {chosen ? (
                <Part
                  entry={entry}
                  chosen={chosen}
                  about={[where, who].filter((part) => part !== null).join(" · ")}
                  names={look.names}
                  theme={theme}
                  onChange={(part) => change(entry.id, part)}
                  onLeaveOut={() => leaveOut(chosen)}
                  onGrow={onGrow}
                />
              ) : (
                <View style={styles.out}>
                  <Text style={[styles.muted, styles.grow]} numberOfLines={1}>
                    {firstWords(entry)}
                  </Text>
                  <TextLink label="Put it on" onPress={() => putOn(entry)} accessibilityLabel={`Put “${firstWords(entry)}” on the page`} />
                </View>
              )}
            </View>
          );
        })}
        {shown.length < look.entries.length ? <TextLink label={`Show the other ${look.entries.length - shown.length}`} onPress={() => setAll(true)} /> : null}
      </View>

      <View style={styles.section}>
        <Text style={styles.label}>How long it stays up</Text>
        <View style={styles.chips}>
          {HOW_LONG.map(({ days, label }) => (
            <Chip key={label} label={label} selected={choices.days === days} onPress={() => choose({ days })} />
          ))}
        </View>
      </View>
      <View style={styles.section}>
        <Text style={styles.label}>What the link shows where you send it</Text>
        <View style={styles.chips}>
          <Chip label="Only that something was shared" selected={!choices.inLink} onPress={() => choose({ inLink: false })} />
          <Chip label={photos > 0 ? "The title and the first photo" : "The title"} selected={choices.inLink} onPress={() => choose({ inLink: true })} />
        </View>
      </View>
      {send}
    </>
  );
}

/** What an entry goes by here: how it starts in your log. */
const firstWords = ({ title, body, where }: ShareableEntry) => title ?? body ?? where ?? "An entry without words";

/** One entry that is on the page. */
function Part(props: { entry: ShareableEntry; chosen: Chosen; about: string; names: readonly string[]; theme: Theme; onChange: (part: Partial<Chosen>) => void; onLeaveOut: () => void; onGrow: MakeRoom }) {
  const { entry, chosen, about, theme, onChange } = props;
  const styles = makeStyles(theme);
  const typing = useRoomToType(props.onGrow);
  const [all, setAll] = useState(false);
  const words = wordsOf(entry);
  const named = namedIn(chosen.text, props.names);
  const isIn = (id: string) => chosen.photos.includes(id);
  const toggle = (id: string) => onChange({ photos: isIn(id) ? chosen.photos.filter((one) => one !== id) : [...chosen.photos, id] });
  // Never a strip that ends in "1 more": that one fits where the words would be.
  const shown = all || entry.photos.length <= PHOTOS_AT_FIRST + 1 ? entry.photos : entry.photos.slice(0, PHOTOS_AT_FIRST);
  const hidden = entry.photos.length - shown.length;
  const isNothing = !about && chosen.text.trim() === "" && chosen.photos.length === 0;

  return (
    <View ref={typing.part} style={styles.card}>
      <View style={styles.row}>
        <Text style={[styles.note, styles.grow]} numberOfLines={2}>
          In your log: {firstWords(entry)}
        </Text>
        <TextLink label="Leave out" onPress={props.onLeaveOut} accessibilityLabel={`Leave out “${firstWords(entry)}”`} />
      </View>
      {about ? <Text style={styles.about}>{about}</Text> : null}
      <Field label="What it says there" value={chosen.text} onChangeText={(text) => onChange({ text })} placeholder="Nothing yet" maxLength={20_000} accessibilityLabel={`What it says about “${firstWords(entry)}”`} grow minHeight={46} {...typing.box} />
      {words !== "" && chosen.text.trim() === "" ? <TextLink label="Use my words" onPress={() => onChange({ text: words })} accessibilityLabel={`Use my words for “${firstWords(entry)}”`} /> : null}
      {named.length > 0 ? <Text style={styles.note}>That names {listed(named)}.</Text> : null}
      {entry.photos.length > 0 ? (
        <>
          <View style={styles.photos}>
            {shown.map((photo, at) => (
              <PhotoToggle key={photo.id} photo={photo} label={`Photo ${at + 1} of ${entry.photos.length}`} isIn={isIn(photo.id)} onToggle={() => toggle(photo.id)} theme={theme} />
            ))}
            {hidden > 0 ? (
              <Pressable onPress={() => setAll(true)} style={styles.more} accessibilityRole="button" accessibilityLabel={`Show ${plural(hidden, "more photo", "more photos")}`}>
                <Text style={styles.moreText}>+{hidden}</Text>
              </Pressable>
            ) : null}
          </View>
          <View style={styles.links}>
            <Text style={styles.note}>{chosen.photos.length === entry.photos.length ? "Tap a photo to leave it out." : `${chosen.photos.length} of ${plural(entry.photos.length, "photo", "photos")} on the page.`}</Text>
            {entry.photos.length > 2 ? (
              <TextLink
                label={chosen.photos.length > 0 ? "None of them" : "All of them"}
                onPress={() => onChange({ photos: chosen.photos.length > 0 ? [] : entry.photos.map(({ id }) => id) })}
                accessibilityLabel={`${chosen.photos.length > 0 ? "None" : "All"} of the photos of “${firstWords(entry)}”`}
              />
            ) : null}
          </View>
        </>
      ) : null}
      {isNothing ? <Text style={styles.note}>There is nothing of this one on the page yet.</Text> : null}
    </View>
  );
}

function PhotoToggle({ photo, label, isIn, onToggle, theme }: { photo: SharePhoto; label: string; isIn: boolean; onToggle: () => void; theme: Theme }) {
  const styles = makeStyles(theme);
  const headers = useSessionHeaders();
  return (
    <Pressable onPress={onToggle} accessibilityRole="checkbox" accessibilityLabel={label} aria-checked={isIn}>
      {headers ? <Image source={sharedPhotoSource(photo, "small", headers)} style={isIn ? styles.photo : styles.photoOut} contentFit="cover" cachePolicy="disk" recyclingKey={photo.id} /> : <View style={styles.photo} />}
      {isIn ? (
        <View style={styles.tick}>
          <Text style={styles.tickText}>✓</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function makeStyles(theme: Theme) {
  const photo = { width: 84, height: 84, borderRadius: 12, backgroundColor: theme.chip } as const;
  return StyleSheet.create({
    section: { gap: space.sm },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    note: { color: theme.muted, fontSize: 13, lineHeight: 18 },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    day: { color: theme.text, fontSize: 16, fontWeight: "700", marginTop: space.sm },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.lg, rowGap: space.sm },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.sm },
    row: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.md },
    out: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, borderColor: theme.border, borderWidth: 1, borderStyle: "dashed", borderRadius: 16, paddingHorizontal: space.lg, paddingVertical: space.md },
    grow: { flex: 1 },
    about: { color: theme.accent, fontSize: 15, lineHeight: 21 },
    photos: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.xs },
    photo,
    photoOut: { ...photo, opacity: 0.3 },
    more: { ...photo, alignItems: "center", justifyContent: "center" },
    moreText: { color: theme.accent, fontSize: 17, fontWeight: "700" },
    tick: { position: "absolute", top: 5, right: 5, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: theme.accent },
    tickText: { color: theme.onAccent, fontSize: 13, lineHeight: 17, fontWeight: "700" },
  });
}
