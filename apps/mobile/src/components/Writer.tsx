import * as Crypto from "expo-crypto";
import { Link } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { currentLocation } from "@/capture/location";
import { queue } from "@/capture/queue";
import { errorMessage, Problem, SeveralNotes } from "@/capture/ui";
import { captureLabel } from "@/lib/capture";
import { plural } from "@/lib/format";
import { keptWords, keepWords } from "@/lib/keep";
import { heading, prose, space, type Theme, useTheme } from "@/lib/theme";
import { Icon } from "./Icon";

/** Both sizes of the editor share one draft, including when the keyboard closes or the window changes size. */
export function Writer({ userId, box }: { userId: string; box: { onFocus: () => void; onBlur: () => void } }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const key = `${userId} journal`;
  const [text, setText] = useState(() => keptWords(key));
  const [id, setId] = useState(() => Crypto.randomUUID());
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [focused, setFocused] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const selection = useRef<{ start: number; end: number } | undefined>(undefined);
  const location = useRef<ReturnType<typeof currentLocation> | null>(null);
  const [restore, setRestore] = useState<{ start: number; end: number }>();
  const words = text.match(/\S+/g)?.length ?? 0;
  const disabled = busy || !words;

  function resize() {
    box.onBlur();
    setFocused(false);
    setRestore(selection.current);
    setExpanded(!expanded);
  }

  function change(value: string) {
    setProblem(null);
    setSaved(false);
    setText(value);
    keepWords(key, value);
  }

  async function save() {
    if (disabled) return;
    setBusy(true);
    try {
      const where = await Promise.race([location.current ?? currentLocation(), new Promise<null>(resolve => setTimeout(() => resolve(null), 400))]);
      await queue.save({ id, text, location: where, mayBecomeSeveral: true });
      location.current = null;
      setRestore(undefined);
      selection.current = undefined;
      change("");
      setId(Crypto.randomUUID());
      setSaved(true);
      setFocused(false);
      setExpanded(false);
      Keyboard.dismiss();
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  const editor = (
    <View style={expanded ? styles.wide : [styles.sheet, focused && { borderColor: theme.accent }]}>
      <View style={styles.top}>
        <Icon name="note" color={theme.warm} size={21} />
        <Text style={styles.title}>New entry</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expanded ? "Return to journal" : "Expand writing area"}
          onPress={resize}
          hitSlop={6}
          style={styles.expand}
        >
          <Icon name={expanded ? "collapse" : "expand"} color={theme.muted} size={18} />
          {expanded ? <Text style={styles.muted}>Minimize</Text> : null}
        </Pressable>
      </View>
      <TextInput
        ref={input}
        accessibilityLabel="Journal entry"
        placeholder="What would you like to remember?"
        placeholderTextColor={theme.muted}
        multiline
        autoFocus={expanded && Platform.OS !== "android"}
        editable={!busy}
        value={text}
        onFocus={() => {
          if (!expanded) box.onFocus();
          setFocused(true);
          location.current = currentLocation();
        }}
        onBlur={() => { box.onBlur(); setFocused(false); }}
        selection={restore}
        onSelectionChange={event => {
          selection.current = event.nativeEvent.selection;
          if (restore) setRestore(undefined);
        }}
        onChangeText={change}
        textAlignVertical="top"
        style={[styles.editor, expanded ? styles.full : styles.preview]}
      />
      <SeveralNotes text={text} />
      <Problem message={problem} />
      <View style={styles.bottom}>
        {Platform.OS !== "web" && !expanded ? (["photo", "voice"] as const).map(kind => (
          <Link key={kind} href={{ pathname: "/capture", params: { kind } }} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={captureLabel(kind)} style={styles.media}>
              <Icon name={kind} color={theme.muted} />
            </Pressable>
          </Link>
        )) : null}
        <Text style={styles.count} accessibilityLiveRegion="polite">
          {saved ? "Saved" : words === 0 && Platform.OS !== "web" ? "" : plural(words, "word", "words")}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Save entry"
          aria-disabled={disabled}
          disabled={disabled}
          onPress={save}
          style={({ pressed }) => [styles.save, (pressed || disabled) && styles.inactive]}
        >
          {busy ? <ActivityIndicator color={theme.onAccent} /> : <Icon name="check" size={17} color={theme.onAccent} />}
          <Text style={styles.label}>Save entry</Text>
        </Pressable>
      </View>
    </View>
  );

  if (!expanded) return editor;
  return (
    <Modal
      visible
      onRequestClose={resize}
      presentationStyle="fullScreen"
      onShow={() => {
        // Android needs the dialog window before it can open the keyboard.
        if (Platform.OS === "android") input.current?.focus();
      }}
    >
      <StatusBar style={theme.dark ? "light" : "dark"} />
      <SafeAreaProvider>
        <SafeAreaView style={styles.room}>
          <KeyboardAvoidingView behavior="padding" style={styles.room}>
            {editor}
          </KeyboardAvoidingView>
        </SafeAreaView>
      </SafeAreaProvider>
    </Modal>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    room: { flex: 1, backgroundColor: theme.surface },
    wide: { flex: 1, width: "100%", maxWidth: 760, alignSelf: "center", padding: space.xl, gap: space.lg },
    sheet: { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border, borderRadius: 15, paddingHorizontal: 19, paddingVertical: 14, gap: space.sm },
    top: { flexDirection: "row", alignItems: "center", gap: 10 },
    title: { ...heading, flex: 1, color: theme.text },
    muted: { fontSize: 14, color: theme.muted },
    expand: { minHeight: 34, minWidth: 32, flexDirection: "row", gap: space.sm, alignItems: "center", justifyContent: "flex-end" },
    editor: { color: theme.text, fontFamily: prose, fontSize: 18, lineHeight: 28, padding: 0, paddingVertical: space.xs, ...(Platform.OS === "web" ? { outlineStyle: "none" } as object : {}) },
    preview: { height: 148 },
    full: { flex: 1, lineHeight: 32, fontSize: 20 },
    bottom: { borderTopWidth: 1, borderColor: theme.border, paddingTop: space.md, flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
    media: { width: 36, height: 40, justifyContent: "center" },
    count: { flex: 1, color: theme.muted, fontSize: 13, fontVariant: ["tabular-nums"] },
    save: { flexDirection: "row", gap: space.sm, alignItems: "center", justifyContent: "center", backgroundColor: theme.accent, borderRadius: 10, minHeight: 42, paddingHorizontal: space.lg },
    inactive: { opacity: 0.7 },
    label: { color: theme.onAccent, fontSize: 15, fontWeight: "600" },
  });
}
