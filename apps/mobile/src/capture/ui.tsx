import { notesNeeded } from "@forget-me-not/schema";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { space, type Theme, useTheme } from "@/lib/theme";
import { queue } from "./queue";

export function BigButton(props: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  quiet?: boolean;
  /** What a screen reader says, when the label alone does not tell it from its neighbours. */
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  const inactive = props.disabled || props.busy;
  return (
    <Pressable
      onPress={props.onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      aria-disabled={Boolean(inactive)}
      aria-busy={Boolean(props.busy)}
      style={({ pressed }) => ({
        backgroundColor: props.quiet ? theme.tint : theme.accent,
        borderRadius: 10,
        minHeight: 44,
        justifyContent: "center",
        paddingVertical: space.md,
        paddingHorizontal: space.xl,
        alignItems: "center",
        opacity: inactive ? 0.5 : pressed ? 0.85 : 1,
      })}
    >
      {props.busy ? (
        <ActivityIndicator color={props.quiet ? theme.accent : theme.onAccent} />
      ) : (
        <Text style={{ color: props.quiet ? theme.accent : theme.onAccent, fontSize: 16, textAlign: "center", fontWeight: "600" }}>
          {props.label}
        </Text>
      )}
    </Pressable>
  );
}

export function Problem({ message }: { message: string | null }) {
  const theme = useTheme();
  if (!message) return null;
  return <Text style={{ color: theme.danger, fontSize: 15, lineHeight: 21, textAlign: "center" }}>{message}</Text>;
}

/** Says beforehand that something is too much for one note. Whatever shows this saves with `mayBecomeSeveral`. */
export function SeveralNotes({ text, files = 0 }: { text: string; files?: number }) {
  const theme = useTheme();
  const count = notesNeeded(text, files);
  if (count === 1) return null;
  return (
    <Text accessibilityLiveRegion="polite" style={{ color: theme.muted, fontSize: 14, lineHeight: 20 }}>
      This is more than one note can hold, so it becomes {count}. Nothing is left out.
    </Text>
  );
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

/**
 * Shown once a photo or recording is safely kept. Adding words is optional:
 * the capture is already saved before this appears.
 */
export function SavedPanel(props: { clientId: string; what: string; onDone: () => void; onAnother?: () => void; anotherLabel?: string }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function finish(then: () => void) {
    if (words.trim()) {
      setBusy(true);
      setProblem(null);
      try {
        await queue.setText(props.clientId, words);
      } catch (error) {
        // The words are still in the box. Leaving now would lose them without a word.
        setProblem(errorMessage(error));
        return;
      } finally {
        setBusy(false);
      }
    }
    then();
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.saved}>{props.what} saved</Text>
      <TextInput
        style={styles.words}
        value={words}
        onChangeText={setWords}
        placeholder="Add a few words (optional)"
        placeholderTextColor={theme.muted}
        multiline
      />
      <SeveralNotes text={words} />
      <Problem message={problem} />
      <BigButton label="Done" onPress={() => finish(props.onDone)} busy={busy} />
      {props.onAnother ? (
        <BigButton label={props.anotherLabel ?? "Another"} onPress={() => finish(props.onAnother ?? props.onDone)} quiet />
      ) : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    panel: { flex: 1, justifyContent: "center", padding: space.xl, gap: space.lg, backgroundColor: theme.background },
    saved: { color: theme.text, fontSize: 28, fontWeight: "700", textAlign: "center" },
    words: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      color: theme.text,
      borderRadius: 14,
      padding: space.lg,
      fontSize: 17,
      minHeight: 96,
      textAlignVertical: "top",
    },
  });
}
