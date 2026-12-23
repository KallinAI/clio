import { Text, View } from "react-native";
import { space, useTheme } from "@/lib/theme";
import { BigButton } from "./ui";

/** The browser version. Photos are taken on the phone; see PhotoCapture.native.tsx. */
export function PhotoCapture({ onDone }: { day?: string | undefined; onDone: () => void }) {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: space.xl, gap: space.lg, backgroundColor: theme.background }}>
      <Text style={{ color: theme.text, fontSize: 17, textAlign: "center" }}>Photos are taken in the phone app.</Text>
      <BigButton label="Close" onPress={onDone} quiet />
    </View>
  );
}
