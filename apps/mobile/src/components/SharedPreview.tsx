import type { SharedPage, SharePhoto } from "@forget-me-not/schema";
import { Image } from "expo-image";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { sharedPhotoSource } from "@/lib/shares";
import { space, type Theme, useTheme } from "@/lib/theme";
import { useSessionHeaders } from "@/lib/useSessionHeaders";
import { PhotoViewer } from "./Photos";

/** Everything that will be on a page, in the order and the words it will have there. Tap a photo to see it larger. */
export function SharedPreview({ page }: { page: SharedPage }) {
  const styles = makeStyles(useTheme());
  const [viewing, setViewing] = useState<SharePhoto | null>(null);
  return (
    <View style={styles.page}>
      <View style={styles.rule} />
      <Text style={styles.title}>{page.title}</Text>
      {page.when ? <Text style={styles.when}>{page.when}</Text> : null}
      {page.intro ? <Text style={styles.intro}>{page.intro}</Text> : null}
      {page.days.map(({ heading, parts }, at) => (
        <View key={at} style={styles.day}>
          {heading ? <Text style={styles.heading}>{heading}</Text> : null}
          {parts.map(({ about, text, photos }, index) => (
            <View key={index} style={styles.part}>
              {about ? <Text style={styles.about}>{about}</Text> : null}
              {text ? <Text style={styles.text}>{text}</Text> : null}
              {photos.length > 0 ? (
                <View style={styles.photos}>
                  {photos.map((photo) => (
                    <Picture key={photo.id} photo={photo} onOpen={() => setViewing(photo)} />
                  ))}
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ))}
      <PhotoViewer id={viewing?.id ?? null} source={(id, size, headers) => sharedPhotoSource({ id, from: viewing?.from ?? "immich" }, size, headers)} onClose={() => setViewing(null)} />
    </View>
  );
}

const HEIGHT = 120;

/** As wide as it is in its own shape, once that is known. */
function Picture({ photo, onOpen }: { photo: SharePhoto; onOpen: () => void }) {
  const styles = makeStyles(useTheme());
  const headers = useSessionHeaders();
  const [shape, setShape] = useState(1);
  return (
    <Pressable onPress={onOpen} accessibilityRole="imagebutton" accessibilityLabel="Photo. Tap to see it larger.">
      {headers ? (
        <Image
          source={sharedPhotoSource(photo, "small", headers)}
          style={[styles.photo, { width: HEIGHT * Math.min(shape, 2.6) }]}
          contentFit="cover"
          cachePolicy="disk"
          recyclingKey={photo.id}
          onLoad={({ source }) => setShape(source.height > 0 ? source.width / source.height : 1)}
        />
      ) : (
        <View style={[styles.photo, { width: HEIGHT }]} />
      )}
    </Pressable>
  );
}

/** The page itself is set in a typeface like this one. */
const SERIF = Platform.select({ web: 'Charter, "Bitstream Charter", "Iowan Old Style", Cambria, Georgia, serif', ios: "Georgia", default: "serif" });

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { backgroundColor: theme.dark ? theme.background : theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.xl },
    rule: { width: 42, height: 3, backgroundColor: theme.warm, marginBottom: space.lg },
    title: { color: theme.text, fontFamily: SERIF, fontSize: 32, lineHeight: 36, fontWeight: "700" },
    when: { color: theme.warm, fontSize: 14, fontWeight: "600", letterSpacing: 0.5, marginTop: space.md },
    intro: { color: theme.text, fontFamily: SERIF, fontSize: 18, lineHeight: 28, marginTop: space.lg },
    day: { borderTopWidth: 1, borderTopColor: theme.border, marginTop: space.xl, paddingTop: space.lg, gap: space.lg },
    heading: { color: theme.text, fontFamily: SERIF, fontSize: 19, fontWeight: "700" },
    part: { gap: space.xs },
    about: { color: theme.accent, fontSize: 16, fontWeight: "500", lineHeight: 24 },
    text: { color: theme.text, fontFamily: SERIF, fontSize: 16, lineHeight: 26 },
    photos: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.sm },
    photo: { height: HEIGHT, borderRadius: 3, backgroundColor: theme.chip },
  });
}
