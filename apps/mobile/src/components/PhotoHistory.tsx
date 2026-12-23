import type { FoundInPhotos, PhotoChoices, PhotoHistoryDTO, SeenOnDays } from "@clio/schema";
import { Link } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { formatDate, listed, plural } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, TextLink } from "./ui";

/** How many of each to show before "Show all". */
const FIRST = 24;

/** What you turned on or off yourself, by its key. The rest stays the way it was offered. */
export type Turned = Record<string, boolean>;

interface Offer {
  key: string;
  id: string;
  name: string;
  seen: SeenOnDays;
}

function offersOf(found: FoundInPhotos): Record<"people" | "towns" | "places", Offer[]> {
  return {
    people: found.people.map((seen) => ({ key: `person ${seen.immichId}`, id: seen.immichId, name: seen.name, seen })),
    towns: found.towns.map((seen) => ({ key: `town ${seen.key}`, id: seen.key, name: seen.name, seen })),
    places: found.places.map((seen) => ({ key: `place ${seen.place.id}`, id: seen.place.id, name: seen.place.name, seen })),
  };
}

/** Whoever is there on too many days is not picked until you do. */
const isOn = ({ key, seen }: Offer, turned: Turned) => turned[key] ?? !seen.often;

/** What is picked. Null when that is nothing. */
export function choicesOf(found: FoundInPhotos, turned: Turned): PhotoChoices | null {
  const { people, towns, places } = offersOf(found);
  const on = (offers: Offer[]) => offers.filter((offer) => isOn(offer, turned)).map(({ id }) => id);
  const choices = { from: found.from, people: on(people), towns: on(towns), places: on(places) };
  return choices.people.length + choices.towns.length + choices.places.length > 0 ? choices : null;
}

/** The way in, among the others on the page. */
export function PhotosCard({ isConnected, onStart }: { isConnected: boolean; onStart: () => void }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Your photos in Immich</Text>
      <Text style={styles.text}>
        Who you were with and where, from the photos you took over the years: the people Immich recognizes, trips away from home, and the places in your log. You pick who and what counts.
      </Text>
      {isConnected ? (
        <>
          <BigButton label="Look through my photos" onPress={onStart} />
          <Link href="/photos" style={styles.link}>
            Or write a few words about them, a day at a time ›
          </Link>
        </>
      ) : (
        <Link href="/connections" style={styles.link}>
          Connect Immich first ›
        </Link>
      )}
    </View>
  );
}

/** How far reading them is, and then what was found in them, to pick from. */
export function PhotoHistory(props: {
  history: PhotoHistoryDTO | undefined;
  /** Set when asking for it did not work. */
  problem: string | null;
  turned: Turned;
  onTurn: (change: Turned) => void;
  onFrom: (year: number) => void;
  onRead: (again: boolean) => void;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const { history, turned } = props;
  const problem = props.problem ?? history?.problem ?? null;

  if (problem) {
    return (
      <View style={styles.card}>
        <Text style={styles.problem}>{problem}</Text>
        <TextLink label="Try again" onPress={() => props.onRead(false)} />
      </View>
    );
  }
  if (history?.state === "off" || history?.state === "unconnected") {
    return (
      <View style={styles.card}>
        <Text style={styles.text}>Immich is not connected any more.</Text>
        <Link href="/connections" style={styles.link}>
          Your connections ›
        </Link>
      </View>
    );
  }
  if (history?.state === "idle") {
    return (
      <View style={styles.card}>
        <Text style={styles.text}>It has been a while since your photos were looked through, and what was found is not kept.</Text>
        <BigButton label="Look through them again" onPress={() => props.onRead(false)} />
      </View>
    );
  }
  if (!history?.found) {
    return (
      <View style={styles.card} accessibilityLiveRegion="polite">
        <View style={styles.row}>
          <ActivityIndicator color={theme.muted} />
          <Text style={[styles.text, styles.grow]}>{history?.read ? `Looking through your photos: ${history.read.toLocaleString()} so far.` : "Looking through your photos."}</Text>
        </View>
        <Text style={styles.muted}>With tens of thousands of them this takes a few minutes. You can leave this page and come back.</Text>
      </View>
    );
  }

  const { found } = history;
  const { people, towns, places } = offersOf(found);
  const lastYear = found.years.at(-1) ?? found.from;
  const homes = found.homes.map(({ name, from, to }) => `${name} (${from === to ? from : `${from} to ${to}`})`);
  return (
    <>
      <View style={styles.card}>
        <Text style={styles.heading}>{found.photos === 0 ? "No photos to go by" : `${plural(found.photos, "photo", "photos")}, ${found.from === lastYear ? `from ${found.from}` : `${found.from} to ${lastYear}`}`}</Text>
        {found.logSince ? <Text style={styles.text}>Your log begins on {formatDate(found.logSince)}. Photos from then on are on the page of their day, so these are the ones from before.</Text> : null}
        <Text style={styles.muted}>Only what a camera of yours took and that says who or where. Pictures from messages, screenshots and photos others share with you are left out.</Text>
        {homes.length > 0 ? <Text style={styles.muted}>You lived in {listed(homes)}, by the look of it. Days in and around there do not count as being somewhere.</Text> : null}
        {found.years.length > 1 ? (
          <View style={styles.some}>
            <Text style={styles.label}>Start with</Text>
            <View style={styles.chips}>
              {found.years.map((year) => (
                <Chip key={year} label={String(year)} selected={year === found.from} onPress={() => props.onFrom(year)} accessibilityLabel={`Start with ${year}`} />
              ))}
            </View>
            {(found.years[0] ?? found.from) < found.from ? <Text style={styles.muted}>No photo from before {found.from} says where it was taken. Those are often scans, so they are left out to begin with.</Text> : null}
          </View>
        ) : null}
        <View style={styles.actions}>
          <TextLink label="Read them again" onPress={() => props.onRead(true)} accessibilityLabel="Read my photos again" />
        </View>
      </View>
      {people.length + towns.length + places.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.heading}>Nothing new in them</Text>
          <Text style={styles.text}>They show nobody and nowhere that your log does not know about. Give more faces a name in Immich, and look again.</Text>
        </View>
      ) : null}
      <Offers title="Who you were with" about="People you gave a name in Immich." offers={people} turned={turned} onTurn={props.onTurn} theme={theme} />
      <Offers title="Where you were away" about="Towns away from home, a day at a time." offers={towns} turned={turned} onTurn={props.onTurn} theme={theme} />
      <Offers title="Places in your log" about="Photos taken right at a place you have already." offers={places} turned={turned} onTurn={props.onTurn} theme={theme} />
    </>
  );
}

function Offers({ title, about, offers, turned, onTurn, theme }: { title: string; about: string; offers: Offer[]; turned: Turned; onTurn: (change: Turned) => void; theme: Theme }) {
  const styles = makeStyles(theme);
  const [open, setOpen] = useState(false);
  if (offers.length === 0) return null;
  const all = (on: boolean) => onTurn(Object.fromEntries(offers.map(({ key }) => [key, on])));
  const often = offers.filter(({ seen }) => seen.often);
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={[styles.heading, styles.grow]}>{title}</Text>
        {offers.length > 1 ? (
          <>
            <TextLink label="All" onPress={() => all(true)} accessibilityLabel={`${title}: pick all`} />
            <TextLink label="None" onPress={() => all(false)} accessibilityLabel={`${title}: pick none`} />
          </>
        ) : null}
      </View>
      <Text style={styles.muted}>{about}</Text>
      <View style={styles.chips}>
        {(open ? offers : offers.slice(0, FIRST)).map((offer) => (
          <Chip
            key={offer.key}
            label={`${offer.name} · ${plural(offer.seen.days, "day", "days")}`}
            selected={isOn(offer, turned)}
            onPress={() => onTurn({ [offer.key]: !isOn(offer, turned) })}
            accessibilityLabel={`${offer.name}, ${plural(offer.seen.days, "day", "days")}, ${spanOf(offer.seen)}`}
          />
        ))}
      </View>
      {!open && offers.length > FIRST ? <TextLink label={`Show all ${offers.length}`} onPress={() => setOpen(true)} accessibilityLabel={`${title}: show all ${offers.length}`} /> : null}
      {often.length > 0 ? (
        <Text style={styles.muted}>
          {listed(often.slice(0, 3).map(({ name }) => name))}
          {often.length > 3 ? ` and ${often.length - 3} more` : ""} {often.length === 1 ? "is" : "are"} there on more than 100 days, and each day would be an entry. Tap to have them anyway.
        </Text>
      ) : null}
    </View>
  );
}

const spanOf = ({ first, last }: SeenOnDays) => (first === last ? `on ${formatDate(first)}` : `from ${formatDate(first)} to ${formatDate(last)}`);

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    some: { gap: space.sm },
    row: { flexDirection: "row", alignItems: "center", gap: space.lg },
    actions: { flexDirection: "row", gap: space.xl, flexWrap: "wrap" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    grow: { flex: 1 },
  });
}
