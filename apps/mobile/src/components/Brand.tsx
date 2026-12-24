import { Image } from "expo-image";
import { useContext } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { display, ReadingLight, space, walnut } from "@/lib/theme";
import { Icon } from "./Icon";

export const library = require("@/assets/images/library.jpg");

/** The flower and the name. `narrow` has the name in two lines, next to a larger flower. */
export function Brand({ size = 27, narrow = false }: { size?: number; narrow?: boolean }) {
  const flower = size * (narrow ? 2 : 1.35);
  return (
    <View style={styles.brand}>
      <Image source={require("@/assets/images/flower.png")} style={{ width: flower, height: flower }} />
      <Text style={[styles.name, { fontSize: size, lineHeight: size * 1.1, letterSpacing: size * -0.03 }]}>{narrow ? "Forget\nMe Not" : "Forget Me Not"}</Text>
    </View>
  );
}

export function LightSwitch({ label = false }: { label?: boolean }) {
  const { theme, toggle, busy, problem } = useContext(ReadingLight);
  const name = theme.dark ? "Light mode" : "Dark mode";
  return (
    <View>
      <Pressable
        onPress={toggle}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={name}
        hitSlop={6}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <Icon name={theme.dark ? "sun" : "moon"} color={walnut.brass} size={19} />
        {label ? <Text style={styles.label}>{name}</Text> : null}
      </Pressable>
      {problem ? <Text style={styles.label}>{problem}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  brand: { flexDirection: "row", gap: space.sm, alignItems: "center" },
  name: { color: walnut.ink, fontFamily: display, flexShrink: 1 },
  button: { minWidth: 40, minHeight: 40, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: space.md },
  pressed: { opacity: 0.65 },
  label: { fontSize: 14, color: walnut.quiet },
});
