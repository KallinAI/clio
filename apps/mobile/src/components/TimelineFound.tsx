import type { FoundInTimeline, SeenSpot, TimelineChoices } from "@forget-me-not/schema";
import { Link } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { listed, plural } from "@/lib/format";
import { mapLink, usuallyThere } from "@/lib/timeline";
import { heading, space, type Theme, useTheme } from "@/lib/theme";
import { type Offer, Offers, pickedOf, spanOf, StartWith, type Turned } from "./Offers";
import { Chip, Field, TextLink } from "./ui";

/** How many places to ask about before "Show more", and how many more that is. */
const FIRST = 12;

/** What you call the places the file has no name for, by their id in it. */
export type SpotNames = Record<string, string>;

const nameOf = (names: SpotNames, id: string) => names[id]?.trim() ?? "";

function offersOf(found: FoundInTimeline): Record<"towns" | "places" | "named", Offer[]> {
  const times = new Map<string | null, number>();
  for (const { name } of found.named) times.set(name, (times.get(name) ?? 0) + 1);
  return {
    towns: found.towns.map((seen) => ({ key: `town ${seen.key}`, id: seen.key, name: seen.name, seen })),
    places: found.places.map((seen) => ({ key: `place ${seen.place.id}`, id: seen.place.id, name: seen.place.name, seen })),
    // Every shop and gas station is among them, so none counts until you say so.
    named: found.named.map((seen) => {
      // One of many with that name, so it says which.
      const street = (times.get(seen.name) ?? 0) > 1 ? (seen.address?.split(",")[0] ?? seen.town) : null;
      return { key: `spot ${seen.id}`, id: seen.id, name: [seen.name, street].filter(Boolean).join(", "), seen, off: true };
    }),
  };
}

/** What is picked and named. Null when that is nothing. */
export function timelineChoicesOf(found: FoundInTimeline, turned: Turned, names: SpotNames): TimelineChoices | null {
  const offers = offersOf(found);
  const named = new Set(pickedOf(offers.named, turned));
  const choices = {
    from: found.from,
    towns: pickedOf(offers.towns, turned),
    places: pickedOf(offers.places, turned),
    spots: [...found.named.filter(({ id }) => named.has(id)).map(({ id, name }) => ({ id, name: name ?? "" })), ...found.unnamed.map(({ id }) => ({ id, name: nameOf(names, id) }))].filter(({ name }) => name !== ""),
  };
  return choices.towns.length + choices.places.length + choices.spots.length > 0 ? choices : null;
}

/** The way in, among the others on the page. */
export function TimelineCard({ onPick, isReading }: { onPick: () => void; isReading: boolean }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Google Timeline</Text>
      <Text style={styles.text}>Where you were over the years, if your phone kept track of it: trips, the places in your log, and others you kept going back to. You pick what counts.</Text>
      <View style={styles.steps}>
        <Text style={styles.text}>
          1. On an Android phone, open Settings, Location, Location services, Timeline, and press Export Timeline data. On an iPhone it is in Google Maps, under your picture: Settings, Personal content, Export Timeline data.
        </Text>
        <Text style={styles.text}>2. Send that file to this computer, or open Forget Me Not in the phone's own browser.</Text>
        <Text style={styles.text}>3. Pick it here. An older download from Google works too, all its zip files at once.</Text>
      </View>
      <BigButton label="Pick the Timeline file" onPress={onPick} busy={isReading} />
      <Text style={styles.muted}>The file is read on this page. Only the places you stayed at and when go to your own server, which keeps none of it but what you import.</Text>
    </View>
  );
}

/** What a Timeline says about your days, to pick from, and the places to give a name. */
export function TimelineFound(props: {
  found: FoundInTimeline | undefined;
  /** Set when asking for it did not work. */
  problem: string | null;
  onAgain: () => void;
  turned: Turned;
  onTurn: (change: Turned) => void;
  onFrom: (year: number) => void;
  names: SpotNames;
  onName: (id: string, name: string) => void;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [shown, setShown] = useState(FIRST);
  const { found, turned } = props;

  if (props.problem) {
    return (
      <View style={styles.card}>
        <Text style={styles.problem}>{props.problem}</Text>
        <TextLink label="Try again" onPress={props.onAgain} />
      </View>
    );
  }
  if (!found) return <ActivityIndicator color={theme.muted} accessibilityLabel="Working out where you were" />;

  const { towns, places, named } = offersOf(found);
  const lastYear = found.years.at(-1) ?? found.from;
  const homes = found.homes.map(({ name, from, to }) => `${name} (${from === to ? from : `${from} to ${to}`})`);
  const isEmpty = towns.length + places.length + named.length + found.unnamed.length === 0;
  const either = found.unnamed.filter(({ maybe }) => maybe.length > 0);
  const unnamed = found.unnamed.filter(({ maybe }) => maybe.length === 0);
  const askAbout = (spot: SeenSpot) => <Unnamed key={spot.id} spot={spot} name={nameOf(props.names, spot.id)} onName={(name) => props.onName(spot.id, name)} theme={theme} />;
  return (
    <>
      <View style={styles.card}>
        <Text style={styles.heading}>{`${plural(found.visits, "visit", "visits")}, ${found.from === lastYear ? `from ${found.from}` : `${found.from} to ${lastYear}`}`}</Text>
        {homes.length > 0 ? <Text style={styles.muted}>You lived in {listed(homes)}, by the look of it. Days in and around there do not count as being somewhere, and neither do home and work.</Text> : null}
        <StartWith years={found.years} from={found.from} onFrom={props.onFrom} />
      </View>
      {isEmpty ? (
        <View style={styles.card}>
          <Text style={styles.heading}>Nothing new in it</Text>
          <Text style={styles.text}>It says nothing about where you were that your log does not know.</Text>
        </View>
      ) : null}
      <Offers title="Where you were away" about="Towns away from home, a day at a time." offers={towns} turned={turned} onTurn={props.onTurn} />
      <Offers title="Places in your log" about="Days you were at a place you have already." offers={places} turned={turned} onTurn={props.onTurn} />
      <Offers title="Places it has a name for" about="Every shop is among them, so tap the ones that count." offers={named} turned={turned} onTurn={props.onTurn} />
      {either.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.heading}>Which of yours was it?</Text>
          <Text style={styles.muted}>The file does not say, and there is more than one place right there. Pick the one it was, and each day there becomes an entry. The others stay out.</Text>
          {either.map(askAbout)}
        </View>
      ) : null}
      {unnamed.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.heading}>Places you kept going back to</Text>
          <Text style={styles.muted}>The file does not say what they are. Give the ones that count a name, and each day there becomes an entry. The others stay out.</Text>
          {unnamed.slice(0, shown).map(askAbout)}
          {unnamed.length > shown ? <TextLink label={`Show more, ${unnamed.length - shown} are left`} onPress={() => setShown(shown + FIRST)} accessibilityLabel="Show more places without a name" /> : null}
        </View>
      ) : null}
    </>
  );
}

function Unnamed({ spot, name, onName, theme }: { spot: SeenSpot; name: string; onName: (name: string) => void; theme: Theme }) {
  const styles = makeStyles(theme);
  /** What is being typed. It counts once you leave the box. */
  const [typed, setTyped] = useState<string | null>(null);
  const days = plural(spot.days, "day", "days");
  function save() {
    if (typed !== null) onName(typed.trim());
    setTyped(null);
  }
  return (
    <View style={styles.spot}>
      <Text style={styles.name}>{[days, spot.town].filter(Boolean).join(" · ")}</Text>
      <Text style={styles.muted}>
        {usuallyThere(spot.usually)}, {spanOf(spot)}.
      </Text>
      <Link href={mapLink(spot) as never} target="_blank" style={styles.link} accessibilityLabel={`See on Google Maps where you were for ${days}`}>
        See it on Google Maps ›
      </Link>
      {spot.maybe.length > 0 ? (
        <View style={styles.chips}>
          {spot.maybe.map((one) => (
            <Chip
              key={one}
              label={one}
              selected={name === one}
              onPress={() => {
                setTyped(null);
                onName(name === one ? "" : one);
              }}
              accessibilityLabel={`${one}, where you were for ${days}`}
            />
          ))}
        </View>
      ) : null}
      <Field
        label={spot.maybe.length > 0 ? "Or something else" : "What is it?"}
        accessibilityLabel={`What is it, where you were for ${days}${spot.town ? ` in ${spot.town}` : ""}?`}
        value={typed ?? name}
        onChangeText={setTyped}
        onBlur={save}
        onSubmitEditing={save}
        placeholder="Mom's house, or the gym"
        maxLength={300}
      />
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    spot: { borderTopColor: theme.border, borderTopWidth: 1, paddingTop: space.md, gap: space.sm },
    heading: { ...heading, color: theme.text },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    steps: { gap: space.sm },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  });
}
