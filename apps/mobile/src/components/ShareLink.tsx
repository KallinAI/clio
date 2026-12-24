import type { ShareOf } from "@forget-me-not/schema";
import { useQuery } from "@tanstack/react-query";
import { Link } from "expo-router";
import { StyleSheet, View } from "react-native";
import { api } from "@/lib/api";
import { isSameOf, paramsOf, SHARES } from "@/lib/shares";
import { space, type Theme, useTheme } from "@/lib/theme";

/** The way to a page to share, made of something, and to those that were made of it. Nothing where this server has nowhere to put any. */
export function ShareLink({ of, label = "Share", accessibilityLabel }: { of: ShareOf; label?: string; accessibilityLabel?: string }) {
  const styles = makeStyles(useTheme());
  const shares = useQuery({ queryKey: SHARES, queryFn: api.shares });
  if (!shares.data?.ready) return null;
  const its = shares.data.shares.filter((share) => isSameOf(share.of, of) && (share.url || share.making));
  return (
    <View style={styles.links}>
      <Link href={{ pathname: "/shared/[id]", params: { id: "new", ...paramsOf(of) } }} style={styles.link} accessibilityLabel={accessibilityLabel ?? label}>
        {label} ›
      </Link>
      {its.map(({ id, title }) => (
        <Link key={id} href={{ pathname: "/shared/[id]", params: { id } }} style={styles.link} accessibilityLabel={`Open the shared page ${title}`}>
          Shared as “{title}” ›
        </Link>
      ))}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    links: { flexDirection: "row", flexWrap: "wrap", gap: space.lg },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
  });
}
