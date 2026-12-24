import type { SameNameProblem, ThingSummary } from "@forget-me-not/schema";
import { StyleSheet, Text, View } from "react-native";
import { KIND_WORDS } from "@/lib/format";
import { space, useTheme } from "@/lib/theme";
import { Chip } from "./ui";

/** A new name that is in the log already: is it the same one, or another? Nothing is made until that is said. */
export function SameName(props: { item: SameNameProblem["sameName"][number]; onExisting: (match: ThingSummary) => void; onNew: () => void }) {
  const theme = useTheme();
  const { name, kind, existing } = props.item;
  return (
    <View style={[styles.question, { backgroundColor: theme.background, borderColor: theme.border }]}>
      <Text style={[styles.text, { color: theme.text }]}>
        You already have {existing.map((match) => `"${match.name}"`).join(" and ")} in your log. Is "{name}" {existing.length === 1 ? "the same" : "one of them"}?
      </Text>
      <View style={styles.chips}>
        {existing.map((match) => (
          <Chip key={match.id} label={`Yes, ${match.name}`} onPress={() => props.onExisting(match)} />
        ))}
        <Chip label={`No, a different ${KIND_WORDS[kind]}`} onPress={props.onNew} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  question: { borderWidth: 1, borderRadius: 12, padding: space.md, gap: space.sm },
  text: { fontSize: 15, lineHeight: 21 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
