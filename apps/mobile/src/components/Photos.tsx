import type { PhotoKind, PhotoRef } from "@forget-me-not/schema";
import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { plural } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { fromServer, useSessionHeaders } from "@/lib/useSessionHeaders";
import { PictureViewer } from "./PictureViewer";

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
  const headers = useSessionHeaders();
  const at = (size: "small" | "large") => (id && headers ? source(id, size, headers) : null);
  return <PictureViewer source={at("large")} small={at("small") ?? undefined} onClose={onClose} />;
}

/** An app from before may be sent a kind it does not know yet. To that one it is a photo. */
const wordsFor = (kind: PhotoKind) => WORDS[kind] ?? WORDS.photo;
const WORDS: Record<PhotoKind, { is: string; opens: string }> = {
  photo: { is: "Photo", opens: "Tap to see it larger." },
  video: { is: "Video", opens: "Tap to see a larger picture of it." },
  screenshot: { is: "Screenshot", opens: "Tap to see it larger." },
};

function Thumb(props: { photo: PhotoRef; source: { uri: string; headers?: Record<string, string> }; isOpen: boolean; onOpen: () => void; theme: Theme }) {
  const styles = makeStyles(props.theme);
  // Deleted in Immich since, or Immich is not answering. The entry still knows when and where it was.
  const [missing, setMissing] = useState(false);
  const { is, opens } = wordsFor(props.photo.kind);
  const isScreenshot = props.photo.kind === "screenshot";
  if (missing) {
    return (
      <View style={[styles.thumb, styles.center]}>
        <Text style={styles.missing}>{is} not available</Text>
      </View>
    );
  }
  return (
    <Pressable
      onPress={props.onOpen}
      accessibilityRole="imagebutton"
      accessibilityLabel={`${is}. ${opens}`}
    >
      <Image
        source={props.source}
        // A chat is as light as the page, so it needs an edge. At the top it says whom it is with.
        style={props.isOpen ? styles.thumbOpen : isScreenshot ? styles.thumbEdged : styles.thumb}
        contentFit="cover"
        contentPosition={isScreenshot ? "top" : "center"}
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
    thumbEdged: { width: 84, height: 84, borderRadius: 12, backgroundColor: theme.chip, borderWidth: 1, borderColor: theme.border },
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
  });
}
