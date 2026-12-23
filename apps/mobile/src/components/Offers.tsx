import type { SeenOnDays } from "@clio/schema";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { formatDate, listed, plural } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, TextLink } from "./ui";

/** What years of photos or a Timeline say about your days, to pick from. */

/** How many of each to show before "Show all". */
const FIRST = 24;

/** What you turned on or off yourself, by its key. The rest stays the way it was offered. */
export type Turned = Record<string, boolean>;

export interface Offer {
  key: string;
  id: string;
  name: string;
  seen: SeenOnDays;
  /** Not picked until you do. */
  off?: boolean;
}

/** Whoever is there on too many days is not picked until you do either. */
const isOn = ({ key, seen, off = false }: Offer, turned: Turned) => turned[key] ?? !(off || seen.often);

export const pickedOf = (offers: readonly Offer[], turned: Turned) => offers.filter((offer) => isOn(offer, turned)).map(({ id }) => id);

/** Chips to turn on and off, one for each. */
export function Offers({ title, about, offers, turned, onTurn }: { title: string; about: string; offers: Offer[]; turned: Turned; onTurn: (change: Turned) => void }) {
  const theme = useTheme();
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

/** The first year to take. */
export function StartWith({ years, from, onFrom, about = null }: { years: readonly number[]; from: number; onFrom: (year: number) => void; about?: string | null }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  if (years.length < 2) return null;
  return (
    <View style={styles.some}>
      <Text style={styles.label}>Start with</Text>
      <View style={styles.chips}>
        {years.map((year) => (
          <Chip key={year} label={String(year)} selected={year === from} onPress={() => onFrom(year)} accessibilityLabel={`Start with ${year}`} />
        ))}
      </View>
      {about ? <Text style={styles.muted}>{about}</Text> : null}
    </View>
  );
}

export const spanOf = ({ first, last }: SeenOnDays) => (first === last ? `on ${formatDate(first)}` : `from ${formatDate(first)} to ${formatDate(last)}`);

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    some: { gap: space.sm },
    row: { flexDirection: "row", alignItems: "center", gap: space.lg },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    grow: { flex: 1 },
  });
}
