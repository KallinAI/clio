import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, type TextInputProps, View } from "react-native";
import { space, type Theme, useTheme } from "@/lib/theme";

/** A short action written as words, like "Edit" or "Dismiss". */
export function TextLink(props: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  danger?: boolean;
  accessibilityLabel?: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      aria-disabled={Boolean(props.disabled)}
    >
      <Text
        style={{
          color: props.danger ? theme.danger : theme.accent,
          fontSize: 15,
          fontWeight: "600",
          opacity: props.disabled ? 0.4 : 1,
        }}
      >
        {props.label}
      </Text>
    </Pressable>
  );
}

/** Has a screen reader say whether a button is the one picked. A browser and a phone have different words for that. */
const isPicked = (is: boolean) => (Platform.OS === "web" ? { "aria-pressed": is } : { "aria-selected": is });

/** A rounded choice. Filled in when it is the one picked. */
export function Chip(props: { label: string; selected?: boolean; onPress: () => void; accessibilityLabel?: string }) {
  const theme = useTheme();
  return (
    <Pressable
      onPress={props.onPress}
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel ?? props.label}
      {...isPicked(Boolean(props.selected))}
      style={({ pressed }) => ({
        backgroundColor: props.selected ? theme.accent : theme.surface,
        borderColor: props.selected ? theme.accent : theme.border,
        borderWidth: 1,
        borderRadius: 10,
        maxWidth: "100%",
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text style={{ color: props.selected ? theme.onAccent : theme.text, fontSize: 14, fontWeight: props.selected ? "600" : "400" }}>
        {props.label}
      </Text>
    </Pressable>
  );
}

/**
 * A text box with its label. With `grow` it gets taller as you type, so a long
 * entry is never read through a small window. In a browser it is an ordinary
 * text box, so the browser's own spellcheck and dictation work in it.
 */
export function Field({ label, grow, minHeight = 96, style, ...input }: TextInputProps & { label: string; grow?: boolean; minHeight?: number }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [contentHeight, setContentHeight] = useState(0);
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={theme.muted}
        {...input}
        onFocus={event => { setFocused(true); input.onFocus?.(event); }}
        onBlur={event => { setFocused(false); input.onBlur?.(event); }}
        multiline={grow || input.multiline}
        // A phone's text box grows by itself. A browser's does not, so it is sized to what is in it.
        onContentSizeChange={
          grow && Platform.OS === "web" ? (event) => setContentHeight(event.nativeEvent.contentSize.height) : undefined
        }
        style={[
          styles.input,
          focused && { borderColor: theme.accent },
          grow ? { minHeight, textAlignVertical: "top" } : null,
          // It never measures less than it is tall, so once it is emptied that says nothing.
          grow && Platform.OS === "web" ? { height: input.value === "" ? minHeight : Math.max(minHeight, contentHeight + 2) } : null,
          style,
        ]}
      />
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    field: { gap: 7 },
    label: { color: theme.muted, fontSize: 14, lineHeight: 19, fontWeight: "600" },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      ...(Platform.OS === "web" ? { outlineStyle: "none" } as object : {}),
      color: theme.text,
      borderRadius: 10,
      paddingHorizontal: space.md,
      paddingVertical: space.sm + 2,
      fontSize: 16,
      lineHeight: 23,
    },
  });
}
