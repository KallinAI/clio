import { daysInWords, type TripDTO } from "@forget-me-not/schema";
import { Link } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { formatDay, plural } from "@/lib/format";
import { typedTags } from "@/lib/tags";
import { heading, space, type Theme, useTheme } from "@/lib/theme";
import { type AnsweredTrip, belongingTo, type TripChoice } from "@/lib/trips";
import type { useButtonInSight } from "@/lib/useBringUp";
import { Photos } from "./Photos";
import { PickLine } from "./PickEntries";
import { Field, TextLink } from "./ui";

/** A trip that was found: when and where, and a tag to put on what belongs to it. Everything of those days does, until you say otherwise. */
export function TripCard(props: {
  trip: TripDTO;
  choice: TripChoice;
  busy: boolean;
  problem: string | null;
  /** While it is given another name, one at a time: keeps the button under the box above the keyboard. */
  naming: Pick<ReturnType<typeof useButtonInSight>, "part" | "box"> | null;
  onName: () => void;
  onChange: (choice: TripChoice) => void;
  onPut: (tag: string) => void;
  onNone: () => void;
}) {
  const { trip, choice, busy, naming } = props;
  const styles = makeStyles(useTheme());
  const [looking, setLooking] = useState(false);
  const days = daysInWords(trip);
  const names = typedTags(choice.name);
  const tag = names.length === 1 ? names[0] : undefined;
  const count = belongingTo(trip, choice).length;
  const turn = (id: string) => props.onChange({ ...choice, without: choice.without.includes(id) ? choice.without.filter((other) => other !== id) : [...choice.without, id] });

  return (
    <View style={styles.card}>
      {trip.photos.length > 0 ? <Photos photos={trip.photos} /> : null}
      <View>
        <Text style={styles.heading} accessibilityRole="header">
          {trip.name}
        </Text>
        <Text style={styles.muted}>{[days, ...(trip.towns.length > 1 ? [trip.towns.join(", ")] : [])].join(" · ")}</Text>
      </View>
      {looking ? (
        <View style={styles.lines}>
          {trip.entries.map(({ id, date, says }, index) => (
            <PickLine key={id} name={says || "An entry without words"} rest={[formatDay(date, "no-year")]} isIn={!choice.without.includes(id)} divided={index > 0} onPress={() => turn(id)} />
          ))}
        </View>
      ) : null}
      <View style={styles.naming} {...naming?.part}>
        {naming ? (
          <Field label="What to call it" value={choice.name} onChangeText={(name) => props.onChange({ ...choice, name })} autoFocus autoCorrect={false} returnKeyType="done" maxLength={60} editable={!busy} {...naming.box} />
        ) : null}
        {names.length > 1 ? <Text style={styles.muted}>One name, without a comma.</Text> : null}
        <BigButton
          label={tag ? `Put #${tag} on ${plural(count, "entry", "entries")}` : "Put a tag on them"}
          onPress={() => (tag ? props.onPut(tag) : undefined)}
          busy={busy}
          disabled={!tag || count === 0}
        />
      </View>
      <View style={styles.links}>
        {naming ? null : <TextLink label="Another name" onPress={props.onName} disabled={busy} accessibilityLabel={`Call ${trip.name} something else`} />}
        <TextLink label={looking ? "Hide them" : "Show them"} onPress={() => setLooking(!looking)} accessibilityLabel={`${looking ? "Hide" : "Show"} what belongs to ${trip.name}`} />
        <TextLink label="Not a trip" onPress={props.onNone} disabled={busy} accessibilityLabel={`${trip.name} was not a trip`} />
      </View>
      {props.problem ? <Text style={styles.problem}>{props.problem}</Text> : null}
    </View>
  );
}

/** What you said about one, in its place: the way to its tag, and back. */
export function AnsweredTripCard({ answered, busy, problem, onUndo }: { answered: AnsweredTrip; busy: boolean; problem: string | null; onUndo: () => void }) {
  const { trip, tag, count } = answered;
  const styles = makeStyles(useTheme());
  return (
    <View style={styles.answered} aria-live="polite">
      <Text style={styles.text}>{tag === null ? `${daysInWords(trip)}: not a trip.` : `#${tag} is on ${plural(count, "entry", "entries")} now.`}</Text>
      <View style={styles.links}>
        {tag === null ? null : (
          <Link href={{ pathname: "/tag/[name]", params: { name: tag } }} style={styles.link} accessibilityLabel={`Open the tag ${tag}`}>
            Open it ›
          </Link>
        )}
        <TextLink label="Undo" onPress={onUndo} disabled={busy} accessibilityLabel={tag === null ? `${trip.name} was a trip after all` : `Take the tag ${tag} off again`} />
      </View>
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    answered: { backgroundColor: theme.chip, borderRadius: 14, paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.xs },
    naming: { gap: space.md },
    lines: { borderColor: theme.border, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
    heading: { ...heading, color: theme.text },
    links: { flexDirection: "row", flexWrap: "wrap", columnGap: space.xl, rowGap: space.sm },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
