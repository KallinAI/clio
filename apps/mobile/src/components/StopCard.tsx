import type { StopDTO, StopPersonDTO, ThingSummary } from "@clio/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { formatClock, listed, plural } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Photos } from "./Photos";
import { Chip, TextLink } from "./ui";

/** What you said about a stop before making an entry of it. */
export interface StopAnswers {
  place: ThingSummary | null;
  /** People Immich recognized whom you called someone new. */
  newPeople: { immichId: string; name: string }[];
}

/**
 * A stop: photos taken at one place around one time, with what the log already
 * knows about it. It is only a suggestion until you make an entry of it.
 */
export function StopCard(props: {
  stop: StopDTO;
  /** Null when no entry is being written. Otherwise whether these photos are part of it. */
  inDraft: boolean | null;
  onMake: (answers: StopAnswers) => void;
  onToggle: () => void;
}) {
  const { stop, inDraft } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  /** Which of several places right there it was. "other" is none of them. */
  const [picked, setPicked] = useState<string | null>(null);
  const [newPeople, setNewPeople] = useState<string[]>([]);

  const answer = useMutation({
    mutationFn: (said: { immichId: string; personId?: string }) =>
      api.setPhotoPerson(said.immichId, said.personId ? { personId: said.personId } : { leaveOut: true }),
    onSuccess: () => {
      for (const key of ["photos", "connections"]) void client.invalidateQueries({ queryKey: [key] });
    },
  });

  const place = stop.places.length === 1 ? (stop.places[0] ?? null) : (stop.places.find((other) => other.id === picked) ?? null);
  const askPlace = stop.places.length > 1 && picked === null;
  const fresh = stop.people.filter((person) => !person.person && newPeople.includes(person.immichId));
  const unknown = stop.people.filter((person) => !person.person && !newPeople.includes(person.immichId));
  // One question at a time. The next comes up when this one is answered.
  const asking = askPlace ? null : (unknown[0] ?? null);
  const names = [...stop.people.flatMap((other) => (other.person ? [other.person.name] : [])), ...fresh.map((other) => `${other.name} (new)`)];

  const videos = stop.photos.filter((photo) => photo.kind === "video").length;
  const count = [
    stop.photos.length > videos ? plural(stop.photos.length - videos, "photo", "photos") : null,
    videos > 0 ? plural(videos, "video", "videos") : null,
  ].filter((part) => part !== null);
  const from = formatClock(stop.from);
  const to = formatClock(stop.to);
  const where = place ? `Near ${place.name}` : stop.area ? `In ${stop.area}` : null;

  return (
    <View style={[styles.card, inDraft && styles.cardPicked]}>
      <View style={styles.row}>
        <Text style={styles.time}>{from === to ? from : `${from} to ${to}`}</Text>
        <Text style={styles.time}>{count.join(", ")}</Text>
      </View>
      {where ? <Text style={styles.where}>{where}</Text> : null}
      {names.length > 0 ? <Text style={styles.text}>With {listed(names)}</Text> : null}
      <Photos photos={stop.photos} />

      {askPlace ? (
        <View style={styles.question}>
          <Text style={styles.questionText}>Which place was this?</Text>
          <View style={styles.chips}>
            {stop.places.map((other) => (
              <Chip key={other.id} label={other.name} onPress={() => setPicked(other.id)} />
            ))}
            <Chip label="Somewhere else" onPress={() => setPicked("other")} />
          </View>
        </View>
      ) : null}
      {asking ? (
        <WhoIsThis
          person={asking}
          busy={answer.isPending}
          problem={answer.error?.message ?? null}
          onPick={(personId) => answer.mutate({ immichId: asking.immichId, personId })}
          onNew={() => setNewPeople([...newPeople, asking.immichId])}
          onLeaveOut={() => answer.mutate({ immichId: asking.immichId })}
          theme={theme}
        />
      ) : null}

      {stop.usedIn.length > 0 ? (
        <Text style={styles.small}>Used in: {stop.usedIn.map((entry) => entry.title ?? "an entry").join(", ")}</Text>
      ) : null}
      <View style={styles.actions}>
        {inDraft === null ? (
          <TextLink
            label={stop.usedIn.length > 0 ? "Make another entry" : "Make an entry"}
            onPress={() => props.onMake({ place, newPeople: fresh.map(({ immichId, name }) => ({ immichId, name })) })}
            accessibilityLabel={`Make an entry from the photos of ${from}`}
          />
        ) : (
          <TextLink label={inDraft ? "Take out of the entry" : "Add to the entry"} onPress={props.onToggle} />
        )}
      </View>
    </View>
  );
}

/** Asked once for everyone Immich recognizes. After that their photos bring them up by themselves. */
function WhoIsThis(props: {
  person: StopPersonDTO;
  busy: boolean;
  problem: string | null;
  onPick: (personId: string) => void;
  onNew: () => void;
  onLeaveOut: () => void;
  theme: Theme;
}) {
  const { person } = props;
  const styles = makeStyles(props.theme);
  const act = (then: () => void) => () => {
    if (!props.busy) then();
  };
  return (
    <View style={[styles.question, props.busy && styles.dim]}>
      <Text style={styles.questionText}>Immich recognizes {person.name} here. Who is that in your log?</Text>
      <View style={styles.chips}>
        {person.candidates.map((candidate) => (
          <Chip key={candidate.id} label={candidate.name} onPress={act(() => props.onPick(candidate.id))} />
        ))}
        <Chip label="Someone new" onPress={act(props.onNew)} accessibilityLabel={`${person.name} is someone new`} />
        <Chip label="Leave out" onPress={act(props.onLeaveOut)} accessibilityLabel={`Never suggest ${person.name}`} />
      </View>
      {props.problem ? <Text style={styles.problem}>{props.problem}</Text> : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: space.lg,
      gap: space.xs,
    },
    cardPicked: { borderColor: theme.accent, borderWidth: 1.5 },
    dim: { opacity: 0.6 },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md },
    time: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    where: { color: theme.text, fontSize: 16, fontWeight: "600", lineHeight: 23 },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    small: { color: theme.muted, fontSize: 13, lineHeight: 18, marginTop: space.xs },
    question: { backgroundColor: theme.background, borderRadius: 12, padding: space.md, gap: space.sm, marginTop: space.sm },
    questionText: { color: theme.text, fontSize: 15, lineHeight: 21 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    problem: { color: theme.danger, fontSize: 14, lineHeight: 20 },
    actions: { flexDirection: "row", alignItems: "center", gap: space.xl, marginTop: space.sm, flexWrap: "wrap" },
  });
}
