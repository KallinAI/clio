import { CameraView, type CameraType, useCameraPermissions } from "expo-camera";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { space, useTheme } from "@/lib/theme";
import { useWhereAndWhen } from "./hooks";
import { queue } from "./queue";
import type { CapturedFile } from "./types";
import { BigButton, errorMessage, Problem, SavedPanel } from "./ui";

/**
 * The camera is live as soon as the screen opens. One tap on the shutter takes
 * the picture and keeps it; words can be added afterwards.
 */
export function PhotoCapture({ day, onDone }: { day?: string | undefined; onDone: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission, checkPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>("back");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [savedCount, setSavedCount] = useState(1);
  const whereAndWhen = useWhereAndWhen(day);
  const asked = useRef(false);

  // The first time, the phone's own question appears straight away. The screen
  // with the "Allow camera" button is only for someone who has said no before.
  useEffect(() => {
    if (!permission || permission.granted || !permission.canAskAgain || asked.current) return;
    asked.current = true;
    void requestPermission();
  }, [permission, requestPermission]);

  // Coming back from the phone's settings: look again, in case the camera was turned on there.
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void checkPermission();
    });
    return () => listener.remove();
  }, [checkPermission]);

  async function keep(files: CapturedFile[]) {
    const note = await queue.save({ files, ...(await whereAndWhen()) });
    setSavedCount(files.length);
    setSavedId(note.clientId);
  }

  async function shoot() {
    if (busy || !ready) return;
    setBusy(true);
    setProblem(null);
    try {
      const picture = await camera.current?.takePictureAsync({ quality: 0.9 });
      if (!picture) throw new Error("The camera did not return a picture. Please try again.");
      await keep([{ uri: picture.uri, kind: "photo", mimeType: "image/jpeg" }]);
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  async function choose() {
    if (busy) return;
    setProblem(null);
    try {
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsMultipleSelection: true,
        selectionLimit: 10,
        quality: 1,
      });
      if (picked.canceled || picked.assets.length === 0) return;
      setBusy(true);
      await keep(picked.assets.map((asset) => ({ uri: asset.uri, kind: "photo", mimeType: asset.mimeType ?? "image/jpeg", name: asset.fileName ?? null })));
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  if (savedId) {
    return (
      <SavedPanel
        clientId={savedId}
        what={savedCount > 1 ? `${savedCount} photos` : "Photo"}
        onDone={onDone}
        onAnother={() => setSavedId(null)}
        anotherLabel="Take another"
      />
    );
  }

  if (!permission) return <View style={[styles.center, { backgroundColor: theme.background }]} />;

  if (!permission.granted) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <Text style={[styles.explain, { color: theme.text }]}>
          {permission.canAskAgain
            ? "Forget Me Not needs the camera to take photos."
            : "The camera is turned off for Forget Me Not. Turn it on in the phone's settings, under Permissions."}
        </Text>
        {permission.canAskAgain ? (
          <BigButton label="Allow camera" onPress={() => void requestPermission()} />
        ) : (
          <BigButton label="Open settings" onPress={() => void Linking.openSettings()} />
        )}
        <BigButton label="Choose from gallery" onPress={() => void choose()} quiet />
        <Problem message={problem} />
      </View>
    );
  }

  return (
    <View style={styles.cameraScreen}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing={facing} onCameraReady={() => setReady(true)} />
      {problem ? (
        <View style={styles.problemBar}>
          <Text style={styles.problemText}>{problem}</Text>
        </View>
      ) : null}
      <View style={[styles.controls, { paddingBottom: insets.bottom + space.xl }]}>
        <Pressable onPress={() => void choose()} hitSlop={12} accessibilityRole="button" accessibilityLabel="Choose from gallery" style={styles.side}>
          <Text style={styles.sideLabel}>Gallery</Text>
        </Pressable>
        <Pressable
          onPress={() => void shoot()}
          disabled={busy || !ready}
          accessibilityRole="button"
          accessibilityLabel="Take photo"
          style={({ pressed }) => [styles.shutter, { opacity: busy || !ready ? 0.5 : pressed ? 0.8 : 1 }]}
        >
          {busy ? <ActivityIndicator color="#000000" /> : <View style={styles.shutterInner} />}
        </Pressable>
        <Pressable
          onPress={() => setFacing((current) => (current === "back" ? "front" : "back"))}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Switch camera"
          style={styles.side}
        >
          <Text style={styles.sideLabel}>Flip</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: "center", padding: space.xl, gap: space.lg },
  explain: { fontSize: 17, lineHeight: 24, textAlign: "center" },
  cameraScreen: { flex: 1, backgroundColor: "#000000" },
  controls: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    paddingTop: space.xl,
    backgroundColor: "rgba(0,0,0,0.35)",
  },
  side: { width: 88, alignItems: "center", paddingVertical: space.md },
  sideLabel: { color: "#FFFFFF", fontSize: 16, fontWeight: "600" },
  shutter: {
    width: 78,
    height: 78,
    borderRadius: 39,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  shutterInner: { width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: "#000000" },
  problemBar: { position: "absolute", top: space.xl, left: space.lg, right: space.lg, backgroundColor: "rgba(0,0,0,0.7)", borderRadius: 12, padding: space.md },
  problemText: { color: "#FFFFFF", fontSize: 15, lineHeight: 21, textAlign: "center" },
});
