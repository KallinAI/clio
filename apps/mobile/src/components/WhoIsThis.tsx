import type { PhotoPersonChange, StopPersonDTO } from "@forget-me-not/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip } from "./ui";

/**
 * Asked once for everyone Immich recognizes. After that their photos bring them
 * up by themselves. Give it the person's id as its key, so that each question
 * starts anew. "Someone new" is only noted by the page, and saved with the entry.
 */
export function WhoIsThis({ person, onNew }: { person: StopPersonDTO; onNew: () => void }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const answer = useMutation({
    mutationFn: (who: PhotoPersonChange) => api.setPhotoPerson(person.immichId, who),
    // Until the photos come with the answer, the question is still there and must not be answered twice.
    onSuccess: () => {
      // An entry may be asking the same.
      for (const key of ["connections", "day", "questions"]) void client.invalidateQueries({ queryKey: [key] });
      return client.invalidateQueries({ queryKey: ["photos"] });
    },
  });
  const act = (then: () => void) => () => {
    if (!answer.isPending) then();
  };
  return (
    <View style={[styles.question, answer.isPending && styles.dim]}>
      <Text style={styles.text}>Immich recognizes {person.name} here. Who is that in your log?</Text>
      <View style={styles.chips}>
        {person.candidates.map((candidate) => (
          <Chip key={candidate.id} label={candidate.name} onPress={act(() => answer.mutate({ personId: candidate.id }))} />
        ))}
        <Chip label="Someone new" onPress={act(onNew)} accessibilityLabel={`${person.name} is someone new`} />
        <Chip label="Leave out" onPress={act(() => answer.mutate({ leaveOut: true }))} accessibilityLabel={`Never suggest ${person.name}`} />
      </View>
      {answer.error ? <Text style={styles.problem}>{answer.error.message}</Text> : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    question: { backgroundColor: theme.background, borderRadius: 12, padding: space.md, gap: space.sm },
    dim: { opacity: 0.6 },
    text: { color: theme.text, fontSize: 15, lineHeight: 21 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    problem: { color: theme.danger, fontSize: 14, lineHeight: 20 },
  });
}
