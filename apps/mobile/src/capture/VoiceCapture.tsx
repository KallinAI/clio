import type { AboutPhotos } from "@forget-me-not/schema";
import { Text, View } from "react-native";
import { space, useTheme } from "@/lib/theme";
import { BigButton } from "./ui";

/** The browser version. Voice notes are recorded on the phone; see VoiceCapture.native.tsx. */
export function VoiceCapture({ onDone }: { day?: string | undefined; photos?: AboutPhotos | undefined; onDone: () => void }) {
  const theme = useTheme();
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: space.xl, gap: space.lg, backgroundColor: theme.background }}>
      <Text style={{ color: theme.text, fontSize: 17, textAlign: "center" }}>Voice notes are recorded in the phone app.</Text>
      <BigButton label="Close" onPress={onDone} quiet />
    </View>
  );
}
