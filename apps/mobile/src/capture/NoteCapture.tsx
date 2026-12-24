import * as Crypto from "expo-crypto";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useState } from "react";
import { KeyboardAvoidingView, StyleSheet, Text, TextInput, View } from "react-native";
import { MAX_WIDTH, prose, space, useTheme } from "@/lib/theme";
import { useBarBelow } from "@/lib/useBarBelow";
import { useWhereAndWhen } from "./hooks";
import { queue } from "./queue";
import { BigButton, errorMessage, Problem, SeveralNotes } from "./ui";

/** Type, tap Save. From the widget that is two taps. */
export function NoteCapture({ day, onDone }: { day?: string | undefined; onDone: () => void }) {
  const theme = useTheme();
  const [id] = useState(() => Crypto.randomUUID());
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const whereAndWhen = useWhereAndWhen(day);
  const headerHeight = useHeaderHeight();
  const below = useBarBelow();

  async function save() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await queue.save({ id, text, ...(await whereAndWhen()), mayBecomeSeveral: true });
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
      <View style={[styles.footer, { paddingBottom: below + space.lg }]}>
        <SeveralNotes text={text} />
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
  input: { flex: 1, width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.xl, fontFamily: prose, fontSize: 19, lineHeight: 30 },
  footer: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.md },
  saved: { fontSize: 17, fontWeight: "700", textAlign: "center", paddingVertical: space.md },
});
