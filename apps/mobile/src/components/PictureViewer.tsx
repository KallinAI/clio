import { Image } from "expo-image";
import { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { space } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { Icon } from "./Icon";

/** Where a file can be loaded from: the phone's own copy, or the server with the login attached. */
export interface FileSource {
  uri: string;
  headers?: Record<string, string>;
}

/** One picture as large as the screen, with a small one in its place until it is there. Tap anywhere to close. */
export function PictureViewer({ source, small, onClose }: { source: FileSource | null; small?: FileSource; onClose: () => void }) {
  return (
    <Modal visible={source !== null} transparent animationType="fade" onRequestClose={onClose}>
      {source ? <Large key={source.uri} source={source} small={small} onClose={onClose} /> : null}
    </Modal>
  );
}

/** No screen of a phone is so many times as high as it is wide. */
const LONG = 2.5;
/** As wide as somebody needs it to read what is on it. */
const TO_READ = 480;

/** A screenshot of a whole chat is much longer than the screen. As a whole nobody could read it, so it is as wide as a page and scrolls. */
function Large({ source, small, onClose }: { source: FileSource; small?: FileSource; onClose: () => void }) {
  const { width } = useWindowDimensions();
  const { top } = useSafeAreaInsets();
  const end = useEndOfPage(0);
  /** How many times as high as it is wide, once it is loaded. */
  const [height, setHeight] = useState(0);
  /** Immich does not answer, or it was deleted there since. The small one may still be at hand. */
  const [isMissing, setIsMissing] = useState(false);
  const isLong = height > LONG;
  const across = Math.min(width, TO_READ);
  return (
    <View style={styles.viewer}>
      <ScrollView style={styles.fill} contentContainerStyle={isLong ? [end, { paddingTop: top }] : styles.whole}>
        <Pressable style={isLong ? styles.long : styles.whole} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close photo">
          <Image
            source={source}
            placeholder={small}
            placeholderContentFit="contain"
            style={isLong ? { width: across, height: across * height } : styles.full}
            contentFit="contain"
            cachePolicy="disk"
            onLoad={({ source: its }) => setHeight(its.height / its.width)}
            onError={() => setIsMissing(true)}
          />
        </Pressable>
      </ScrollView>
      {isMissing ? (
        <View style={[styles.missing, end]} pointerEvents="none">
          <Text style={styles.missingText} accessibilityRole="alert">
            This picture cannot be loaded in full right now.
          </Text>
        </View>
      ) : null}
      {/* Only to be seen: a tap on it lands on the picture, like one anywhere else. */}
      <View style={[styles.close, { top: top + space.md }]} pointerEvents="none" aria-hidden>
        <Icon name="close" color="#fff" size={22} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  viewer: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)" },
  fill: { flex: 1 },
  whole: { flexGrow: 1 },
  long: { alignItems: "center" },
  full: { flex: 1, width: "100%" },
  close: { position: "absolute", right: space.md, width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.55)" },
  missing: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center", paddingHorizontal: space.lg },
  missingText: { color: "#fff", fontSize: 16, lineHeight: 22, textAlign: "center", backgroundColor: "rgba(0,0,0,0.7)", borderRadius: 12, overflow: "hidden", padding: space.md },
});
