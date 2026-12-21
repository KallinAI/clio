import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { space, type Theme, useTheme } from "@/lib/theme";

/** Where a file can be loaded from: the phone's own copy, or the server with the login attached. */
export interface FileSource {
  uri: string;
  headers?: Record<string, string>;
}

export interface NoteFile {
  key: string;
  kind: "photo" | "video" | "audio";
  durationMs: number | null;
  /** Null while the file is on neither the phone nor the server in a form that can be shown. */
  source: FileSource | null;
}

function clock(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** The photos and recordings attached to one note. */
export function NoteFiles({ files }: { files: NoteFile[] }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [viewing, setViewing] = useState<FileSource | null>(null);
  const photos = files.filter((file) => file.kind === "photo");
  const others = files.filter((file) => file.kind !== "photo");

  return (
    <>
      {photos.length > 0 ? (
        <View style={styles.photos}>
          {photos.map((photo) =>
            photo.source ? (
              <Pressable
                key={photo.key}
                onPress={() => setViewing(photo.source)}
                accessibilityRole="imagebutton"
                accessibilityLabel="Photo. Tap to see it larger."
              >
                <Image
                  source={photo.source}
                  style={styles.thumb}
                  contentFit="cover"
                  cachePolicy="disk"
                  recyclingKey={photo.key}
                  transition={120}
                />
              </Pressable>
            ) : (
              <View key={photo.key} style={[styles.thumb, styles.thumbEmpty]}>
                <Text style={styles.thumbText}>Photo</Text>
              </View>
            ),
          )}
        </View>
      ) : null}

      {others.length > 0 ? (
        <View style={styles.chips}>
          {others.map((file) =>
            file.kind === "audio" ? (
              <Voice key={file.key} file={file} theme={theme} />
            ) : (
              <Text key={file.key} style={styles.chip}>
                Video
              </Text>
            ),
          )}
        </View>
      ) : null}

      <Modal visible={viewing !== null} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
        <Pressable
          style={styles.viewer}
          onPress={() => setViewing(null)}
          accessibilityRole="button"
          accessibilityLabel="Close photo"
        >
          {viewing ? <Image source={viewing} style={styles.full} contentFit="contain" cachePolicy="disk" /> : null}
        </Pressable>
      </Modal>
    </>
  );
}

function Voice({ file, theme }: { file: NoteFile; theme: Theme }) {
  const styles = makeStyles(theme);
  const [open, setOpen] = useState(false);
  const length = clock((file.durationMs ?? 0) / 1000);

  if (!file.source) return <Text style={styles.chip}>Voice {length}</Text>;
  // The player is only made when asked for, so a long inbox does not open a player per recording.
  if (open) return <Player source={file.source} length={length} theme={theme} />;
  return (
    <Pressable onPress={() => setOpen(true)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Play voice note, ${length}`}>
      <Text style={[styles.chip, styles.play]}>Play voice {length}</Text>
    </Pressable>
  );
}

function Player({ source, length, theme }: { source: FileSource; length: string; theme: Theme }) {
  const styles = makeStyles(theme);
  const player = useAudioPlayer(source);
  const status = useAudioPlayerStatus(player);

  useEffect(() => {
    player.play();
  }, [player]);

  const ended = status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05);

  function toggle() {
    if (status.playing) {
      player.pause();
    } else if (ended) {
      void player.seekTo(0).then(() => player.play());
    } else {
      player.play();
    }
  }

  const label = !status.isLoaded
    ? `Loading voice ${length}`
    : status.playing
      ? `Pause ${clock(status.currentTime)} of ${status.duration > 0 ? clock(status.duration) : length}`
      : ended
        ? `Play again ${length}`
        : `Play ${clock(status.currentTime)} of ${status.duration > 0 ? clock(status.duration) : length}`;

  return (
    <Pressable onPress={toggle} hitSlop={6} accessibilityRole="button" accessibilityLabel={label}>
      <Text style={[styles.chip, styles.play]}>{label}</Text>
    </Pressable>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    photos: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.xs },
    thumb: { width: 84, height: 84, borderRadius: 12, backgroundColor: theme.chip },
    thumbEmpty: { alignItems: "center", justifyContent: "center" },
    thumbText: { color: theme.muted, fontSize: 13 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.xs },
    chip: {
      backgroundColor: theme.chip,
      color: theme.text,
      fontSize: 13,
      paddingHorizontal: space.md,
      paddingVertical: space.xs,
      borderRadius: 999,
      overflow: "hidden",
      fontVariant: ["tabular-nums"],
    },
    play: { color: theme.accent, fontWeight: "600" },
    viewer: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", justifyContent: "center" },
    full: { width: "100%", height: "100%" },
  });
}
