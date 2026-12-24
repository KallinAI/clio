import type { AboutPhotos, PhotoGroupDTO } from "@forget-me-not/schema";
import { useMutation } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Image } from "expo-image";
import { Link, useRouter } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { queue } from "@/capture/queue";
import { BigButton, SeveralNotes } from "@/capture/ui";
import { clockSpan, countPhotos, formatDay } from "@/lib/format";
import { keepWords, keptWords } from "@/lib/keep";
import { heading, space, type Theme, useTheme } from "@/lib/theme";
import { type useButtonInSight, WIDE_FROM } from "@/lib/useBringUp";
import { useSessionHeaders } from "@/lib/useSessionHeaders";
import { Photos, photoSource, PhotoViewer } from "./Photos";
import { Chip, Field, TextLink } from "./ui";
import { WhoIsThis } from "./WhoIsThis";

/** "Japan 2024, 2 of 5". Null for photos that belong to nothing larger. */
export function setName({ album, part }: PhotoGroupDTO): string | null {
  if (!part) return album;
  return `${album ?? "A trip"}, ${part.at} of ${part.of}`;
}

/**
 * Old photos of one day, with who and where, and a box for what you remember.
 * What you write becomes an entry of that day. Give it the group's id as its key.
 */
export function PhotoGroup(props: {
  group: PhotoGroupDTO;
  userId: string;
  /** Skipping them or leaving them for later is on its way. */
  busy: boolean;
  /** Keeps Save in sight while you type. */
  sight: Pick<ReturnType<typeof useButtonInSight>, "part" | "box">;
  onSaved: () => void;
  onLeave: (state: "skipped" | "later") => void;
}) {
  const { group } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  // On a computer the photos are beside what you write, so that you see both.
  const wide = useWindowDimensions().width >= WIDE_FROM;
  const place = `${props.userId} photos ${group.id}`;
  const [text, setText] = useState(() => keptWords(place));
  // The same one until it is known to be sent, so that pressing Save again after a lost answer makes nothing twice.
  const [id] = useState(() => Crypto.randomUUID());
  /** What you turned on or off yourself, by its key. The rest stays the way it was offered. */
  const [turned, setTurned] = useState<Record<string, boolean>>({});
  const [newPeople, setNewPeople] = useState<string[]>([]);

  const save = useMutation({
    mutationFn: ({ words, photos }: { words: string; photos: AboutPhotos }) => queue.save({ id, text: words, day: group.date, photos, mayBecomeSeveral: true }),
    onSuccess: () => {
      keepWords(place, "");
      props.onSaved();
    },
  });
  const change = (words: string) => {
    if (save.isError) save.reset();
    setText(words);
    keepWords(place, words);
  };

  const isOn = (key: string, offered: boolean) => turned[key] ?? offered;
  const named = group.people.filter((person) => person.person || newPeople.includes(person.immichId));
  // One question at a time. The next comes up when this one is answered.
  const asking = group.people.find((person) => !person.person && !newPeople.includes(person.immichId));
  const there = named.filter(({ immichId }) => isOn(immichId, true)).map(({ immichId }) => immichId);
  const about: AboutPhotos = {
    group: group.id,
    people: there,
    newPeople: newPeople.filter((immichId) => there.includes(immichId)),
    where: group.where.filter(({ key, on }) => isOn(key, on)).map(({ key }) => key),
    tags: group.tag && isOn("tag", group.tag.on) ? [group.tag.name] : [],
  };

  const goesWith = [
    ...group.where.map(({ key, name, on }) => ({ key, label: name, says: `At ${name}`, on: isOn(key, on) })),
    ...named.map(({ immichId, name, person }) => ({ key: immichId, label: person?.name ?? `${name} (new)`, says: `With ${person?.name ?? name}`, on: isOn(immichId, true) })),
    ...(group.tag ? [{ key: "tag", label: `#${group.tag.name}`, says: `With the tag ${group.tag.name}`, on: isOn("tag", group.tag.on) }] : []),
  ];

  const set = setName(group);
  const hasWords = text.trim() !== "";
  const busy = props.busy || save.isPending;
  const send = () => save.mutate({ words: text, photos: about });

  return (
    <View style={styles.card}>
      <View>
        {set ? <Text style={styles.small}>{set}</Text> : null}
        <Text style={styles.heading} accessibilityRole="header">
          {formatDay(group.date)}
        </Text>
        <Text style={styles.small}>
          {clockSpan(group.from, group.to)} · {countPhotos(group.count)}
        </Text>
      </View>
      <View style={wide ? styles.columns : styles.column}>
        <View style={wide ? styles.photos : undefined}>
          <Gallery group={group} theme={theme} />
        </View>
        <View style={wide ? [styles.column, styles.words] : styles.column}>
          {goesWith.length > 0 ? (
            <View style={styles.some}>
              <Text style={styles.label}>Goes with it</Text>
              <View style={styles.chips}>
                {goesWith.map(({ key, label, says, on }) => (
                  <Chip key={key} label={label} selected={on} onPress={() => setTurned({ ...turned, [key]: !on })} accessibilityLabel={says} />
                ))}
              </View>
            </View>
          ) : null}
          {asking ? <WhoIsThis key={asking.immichId} person={asking} onNew={() => setNewPeople([...newPeople, asking.immichId])} /> : null}
          <View {...props.sight.part} style={styles.column}>
            <Field
              label="What do you remember?"
              grow
              minHeight={92}
              value={text}
              onChangeText={change}
              editable={!busy}
              placeholder="We got lost on the way to dinner, and found the best ramen of the whole trip"
              {...props.sight.box}
            />
            <SeveralNotes text={text} />
            {save.error ? <Text style={styles.problem}>{save.error.message}</Text> : null}
            <View style={styles.actions}>
              <BigButton label="Save and next" onPress={send} busy={save.isPending} disabled={props.busy || !hasWords} />
              {/* A browser has no way to record here yet. With words in the box, a recording would leave them behind. */}
              {Platform.OS !== "web" && !hasWords ? (
                <TextLink label="Voice note" onPress={() => router.push({ pathname: "/capture", params: { kind: "voice", day: group.date, photos: JSON.stringify(about) } })} disabled={busy} accessibilityLabel="Record a voice note about these photos" />
              ) : null}
            </View>
          </View>
          <View style={styles.actions}>
            <TextLink label="Later" onPress={() => props.onLeave("later")} disabled={busy} accessibilityLabel={group.part ? "Leave all of these for later" : "Leave these photos for later"} />
            <TextLink label="Skip" onPress={() => props.onLeave("skipped")} disabled={busy} accessibilityLabel="Skip these photos" />
            {hasWords ? null : <TextLink label="Save without words" onPress={send} disabled={busy} />}
          </View>
          {group.logged.length > 0 ? (
            <View style={styles.some}>
              <Text style={styles.label}>In your log on that day already</Text>
              {group.logged.map((entry) => (
                <Link key={entry.id} href={{ pathname: "/day/[date]", params: { date: group.date } }} style={styles.link}>
                  {entry.title} ›
                </Link>
              ))}
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** The photos: one of them large, and the others to pick from. */
function Gallery({ group, theme }: { group: PhotoGroupDTO; theme: Theme }) {
  const styles = makeStyles(theme);
  const headers = useSessionHeaders();
  const [picked, setPicked] = useState(group.lead);
  const [viewing, setViewing] = useState(false);
  return (
    <View>
      <Pressable onPress={() => setViewing(true)} accessibilityRole="imagebutton" accessibilityLabel="Photo. Tap to see it as large as the screen.">
        {headers ? (
          <Image
            source={photoSource(picked, "large", headers)}
            placeholder={photoSource(picked, "small", headers)}
            placeholderContentFit="contain"
            style={styles.large}
            contentFit="contain"
            cachePolicy="disk"
            transition={120}
          />
        ) : (
          <View style={styles.large} />
        )}
      </Pressable>
      {group.photos.length > 1 ? <Photos photos={group.photos} atFirst={7} open={picked} onOpen={setPicked} /> : null}
      <PhotoViewer id={viewing ? picked : null} onClose={() => setViewing(false)} />
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    heading: { ...heading, color: theme.text, lineHeight: 28 },
    small: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    large: { width: "100%", aspectRatio: 4 / 3, borderRadius: 12, backgroundColor: theme.chip },
    columns: { flexDirection: "row", alignItems: "flex-start", gap: space.xl },
    column: { gap: space.md },
    photos: { flex: 3 },
    words: { flex: 2 },
    some: { gap: space.sm },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    actions: { flexDirection: "row", alignItems: "center", gap: space.xl, flexWrap: "wrap" },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
