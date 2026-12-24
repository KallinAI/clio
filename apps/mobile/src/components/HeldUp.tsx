import { StyleSheet, Text, View } from "react-native";
import { plural } from "@/lib/format";
import { useHeldUp } from "@/lib/reading";
import { space, type Theme, useTheme } from "@/lib/theme";

/** How many of your notes the assistant cannot fill in just now, why, and what to do about it. Nothing while it reads them as they come. */
export function HeldUp() {
  const styles = makeStyles(useTheme());
  const held = useHeldUp();
  if (!held) return null;
  const isOne = held.waiting === 1;
  return (
    <View style={styles.card} aria-live="polite">
      <Text style={styles.title}>{plural(held.waiting, "note is", "notes are")} waiting to be filled in</Text>
      <Text style={styles.text}>
        {held.problem} Once that works again, the rest goes by itself. Until then {isOne ? "it is" : "they are"} in your log the way you wrote {isOne ? "it" : "them"}.
      </Text>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { gap: space.xs, backgroundColor: theme.chip, borderRadius: 14, padding: space.md },
    title: { color: theme.text, fontSize: 15, lineHeight: 21, fontWeight: "600" },
    text: { color: theme.text, fontSize: 14, lineHeight: 20 },
  });
}
