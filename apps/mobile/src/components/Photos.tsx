import type { PhotoRef } from "@forget-me-not/schema";
import { Image } from "expo-image";
import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { plural } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { fromServer, useSessionHeaders } from "@/lib/useSessionHeaders";

/** Where a picture in Immich is loaded from. `headers` are those of useSessionHeaders. */
export const photoSource = (id: string, size: "small" | "large", headers: Record<string, string> | null) => fromServer(api.photoUrl(id, size), headers);

/**
 * Photos that live in Immich, as a strip of small pictures. Tap one to see it
 * larger, unless the page has its own idea of that (`onOpen`, with the one it
 * shows in `open`). A long strip starts with its first few. With `onRemove` each
 * can be taken out.
 */
export function Photos({
  photos,
  onRemove,
  onOpen,
  open = null,
  atFirst = 8,
}: {
  photos: PhotoRef[];
  onRemove?: (id: string) => void;
  onOpen?: (id: string) => void;
  open?: string | null;
  atFirst?: number;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const headers = useSessionHeaders();
  const [all, setAll] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  // Never a strip that ends in "1 more": that one fits where the words would be.
  const shown = all || photos.length <= atFirst + 1 ? photos : photos.slice(0, atFirst);
  const hidden = photos.length - shown.length;

  return (
    <>
      <View style={styles.strip}>
        {shown.map((photo) => (
          <View key={photo.id}>
            {headers ? (
              <Thumb photo={photo} source={photoSource(photo.id, "small", headers)} isOpen={photo.id === open} onOpen={() => (onOpen ?? setViewing)(photo.id)} theme={theme} />
            ) : (
              <View style={styles.thumb} />
            )}
            {onRemove ? (
              <Pressable
                onPress={() => onRemove(photo.id)}
                hitSlop={6}
                style={styles.remove}
                accessibilityRole="button"
                accessibilityLabel={`Take this ${photo.kind} out of the entry`}
              >
                <Text style={styles.removeText}>✕</Text>
              </Pressable>
            ) : null}
          </View>
        ))}
        {hidden > 0 ? (
          <Pressable
            onPress={() => setAll(true)}
            style={[styles.thumb, styles.center]}
            accessibilityRole="button"
            accessibilityLabel={`Show ${plural(hidden, "more photo", "more photos")}`}
          >
            <Text style={styles.more}>+{hidden}</Text>
          </Pressable>
        ) : null}
      </View>

      <PhotoViewer id={viewing} onClose={() => setViewing(null)} />
    </>
  );
}

/** One photo as large as the screen, the one in Immich with this id unless the page has another `source` for it. Tap it to close. */
export function PhotoViewer({ id, source = photoSource, onClose }: { id: string | null; source?: typeof photoSource; onClose: () => void }) {
  const styles = makeStyles(useTheme());
  const headers = useSessionHeaders();
  return (
    <Modal visible={id !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.viewer} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close photo">
        {id && headers ? (
          <Image
            source={source(id, "large", headers)}
            placeholder={source(id, "small", headers)}
            placeholderContentFit="contain"
            style={styles.full}
            contentFit="contain"
            cachePolicy="disk"
          />
        ) : null}
      </Pressable>
    </Modal>
  );
}

function Thumb(props: { photo: PhotoRef; source: { uri: string; headers?: Record<string, string> }; isOpen: boolean; onOpen: () => void; theme: Theme }) {
  const styles = makeStyles(props.theme);
  // Deleted in Immich since, or Immich is not answering. The entry still knows when and where it was.
  const [missing, setMissing] = useState(false);
  const what = props.photo.kind === "video" ? "Video" : "Photo";
  if (missing) {
    return (
      <View style={[styles.thumb, styles.center]}>
        <Text style={styles.missing}>{what} not available</Text>
      </View>
    );
  }
  return (
    <Pressable
      onPress={props.onOpen}
      accessibilityRole="imagebutton"
      accessibilityLabel={props.photo.kind === "video" ? "Video. Tap to see a larger picture of it." : "Photo. Tap to see it larger."}
    >
      <Image
        source={props.source}
        style={props.isOpen ? styles.thumbOpen : styles.thumb}
        contentFit="cover"
        cachePolicy="disk"
        recyclingKey={props.photo.id}
        transition={120}
        onError={() => setMissing(true)}
      />
      {props.photo.kind === "video" ? <Text style={styles.badge}>Video</Text> : null}
    </Pressable>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    strip: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.xs },
    thumb: { width: 84, height: 84, borderRadius: 12, backgroundColor: theme.chip },
    thumbOpen: { width: 84, height: 84, borderRadius: 12, backgroundColor: theme.chip, borderWidth: 3, borderColor: theme.accent },
    center: { alignItems: "center", justifyContent: "center", padding: space.xs },
    more: { color: theme.accent, fontSize: 17, fontWeight: "700" },
    missing: { color: theme.muted, fontSize: 12, textAlign: "center" },
    badge: {
      position: "absolute",
      left: 6,
      bottom: 6,
      backgroundColor: "rgba(0,0,0,0.6)",
      color: "#FFFFFF",
      fontSize: 11,
      fontWeight: "600",
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: 6,
      overflow: "hidden",
    },
    remove: {
      position: "absolute",
      top: 4,
      right: 4,
      width: 24,
      height: 24,
      borderRadius: 12,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "rgba(0,0,0,0.6)",
    },
    removeText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
    viewer: { flex: 1, backgroundColor: "rgba(0,0,0,0.92)", justifyContent: "center" },
    full: { width: "100%", height: "100%" },
  });
}
