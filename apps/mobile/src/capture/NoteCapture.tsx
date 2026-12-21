import { useHeaderHeight } from "expo-router/react-navigation";
import { useState } from "react";
import { KeyboardAvoidingView, StyleSheet, Text, TextInput, View } from "react-native";
import { space, useTheme } from "@/lib/theme";
import { useLocationForCapture } from "./hooks";
import { queue } from "./queue";
import { BigButton, errorMessage, Problem } from "./ui";

/** Type, tap Save. From the widget that is two taps. */
export function NoteCapture({ onDone }: { onDone: () => void }) {
  const theme = useTheme();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const location = useLocationForCapture();
  const headerHeight = useHeaderHeight();

  async function save() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await queue.save({ text, location: await location() });
      setSaved(true);
      setTimeout(onDone, 500);
    } catch (error) {
      setProblem(errorMessage(error));
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      // Keeps Save just above the keyboard, within reach of a thumb.
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
      style={[styles.screen, { backgroundColor: theme.background }]}
    >
      <TextInput
        style={[styles.input, { color: theme.text }]}
        value={text}
        onChangeText={setText}
        placeholder="What happened?"
        placeholderTextColor={theme.muted}
        autoFocus
        multiline
        editable={!saved}
        textAlignVertical="top"
      />
      <View style={styles.footer}>
        <Problem message={problem} />
        {saved ? (
          <Text style={[styles.saved, { color: theme.accent }]}>Saved</Text>
        ) : (
          <BigButton label="Save" onPress={save} disabled={!text.trim()} busy={busy} />
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  input: { flex: 1, padding: space.lg, fontSize: 19, lineHeight: 27 },
  footer: { padding: space.lg, gap: space.md },
  saved: { fontSize: 17, fontWeight: "700", textAlign: "center", paddingVertical: space.md },
});
