import type { ShareDTO } from "@clio/schema";
import { useQuery } from "@tanstack/react-query";
import { Link, useIsFocused, useRouter } from "expo-router";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { SHARES, stateOf } from "@/lib/shares";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useHasBack } from "@/lib/useHasBack";

/** Every page you shared, the ones that are up first. */
export default function SharedScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const showing = useIsFocused();
  const shares = useQuery({ queryKey: SHARES, queryFn: api.shares, refetchInterval: ({ state }) => (showing && state.data?.shares.some(({ making }) => making) ? 1000 : false) });
  const all = shares.data?.shares ?? [];
  const isOn = ({ url, making }: ShareDTO) => Boolean(url ?? making);
  const parts = [
    { title: "Up right now", its: all.filter(isOn) },
    { title: "Not up", its: all.filter((share) => !isOn(share)) },
  ].filter(({ its }) => its.length > 0);

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, end]}
      refreshControl={<RefreshControl refreshing={shares.isRefetching && !shares.isPending && !all.some(({ making }) => making)} onRefresh={() => void shares.refetch()} tintColor={theme.muted} />}
    >
      {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
      {shares.data ? (
        <Text style={styles.body}>
          {shares.data.ready ? "To make a page with a link of its own, open a tag or a day and press “Share”. For a trip, put one tag on everything that belongs to it." : "Sharing is not set up on this server."}
        </Text>
      ) : null}
      {shares.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
      {shares.error ? (
        <View style={styles.section}>
          <Text style={styles.problem}>{shares.error.message}</Text>
          <TextLink label="Try again" onPress={() => void shares.refetch()} />
        </View>
      ) : null}
      {parts.map(({ title, its }) => (
        <View key={title} style={styles.section}>
          <Text style={styles.heading}>{title}</Text>
          <View style={styles.card}>
            {its.map((share, index) => (
              <Link key={share.id} href={{ pathname: "/shared/[id]", params: { id: share.id } }} asChild>
                <Pressable
                  // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
                  style={index > 0 ? styles.rowDivided : styles.row}
                  accessibilityRole="link"
                  accessibilityLabel={`Open ${share.title}. ${stateOf(share)}`}
                >
                  <View style={styles.what}>
                    <Text style={styles.name}>{share.title}</Text>
                    <Text style={styles.muted}>{stateOf(share)}</Text>
                  </View>
                  <Text style={styles.muted}>›</Text>
                </Pressable>
              </Link>
            ))}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  const row = { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.md } as const;
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    spinner: { marginVertical: space.xl },
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: space.lg, paddingVertical: space.xs },
    row,
    rowDivided: { ...row, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    what: { flex: 1, gap: 2 },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
