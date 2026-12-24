import { Image } from "expo-image";
import { useState } from "react";
import { View } from "react-native";
import { api } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { fromServer, useSessionHeaders } from "@/lib/useSessionHeaders";

/**
 * The cover of a book or show. A plain box of the same size stands in for one
 * there is no picture of, so that a list keeps its shape.
 */
export function Cover(props: {
  cover: string | null | undefined;
  width: number;
  /** Only being looked at, before it is in the log. */
  preview?: boolean;
  /** What to call the picture. Left out where the title is next to it. */
  label?: string;
}) {
  const { cover, width } = props;
  const theme = useTheme();
  const headers = useSessionHeaders();
  const [missing, setMissing] = useState<string | null>(null);
  const box = { width, height: width * 1.5, borderRadius: width > 60 ? 10 : 6, backgroundColor: theme.chip };
  if (!cover || !headers || missing === cover) return <View style={box} />;
  return (
    <Image
      source={fromServer(api.coverUrl(cover, props.preview ? "small" : "large"), headers)}
      style={box}
      contentFit="cover"
      cachePolicy="disk"
      recyclingKey={cover}
      transition={120}
      onError={() => setMissing(cover)}
      accessible={props.label !== undefined}
      accessibilityLabel={props.label ?? ""}
    />
  );
}
