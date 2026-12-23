import type { TagPageDTO } from "@clio/schema";
import { useQuery } from "@tanstack/react-query";
import { Link, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { AddTagged } from "@/components/AddTagged";
import { ListForm } from "@/components/ListForm";
import { TagForm } from "@/components/TagForm";
import { Tagged } from "@/components/Tagged";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { norm } from "@/lib/draftThing";
import { plural } from "@/lib/format";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { type MakeRoom, useBringUp } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";

/** A tag: what it says more about, and everything that has it. */
export default function TagScreen() {
  const params = useLocalSearchParams<{ name?: string }>();
  const name = typeof params.name === "string" ? params.name : "";
  const theme = useTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const hasBack = useHasBack();
  const headerHeight = useHeaderHeight();
  const userId = authClient.useSession().data?.user.id;
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const bringUp = useBringUp(scroller);
  const page = useQuery({ queryKey: ["log", "tag", norm(name)], queryFn: () => api.tag(name), enabled: name !== "" });

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scroller}
        style={styles.screen}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={page.isRefetching && !page.isPending} onRefresh={() => void page.refetch()} tintColor={theme.muted} />}
      >
        <Stack.Screen options={{ title: page.data ? `#${page.data.name}` : "" }} />
        {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
        {page.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
        {page.error ? (
          <View style={styles.section}>
            <Text style={styles.problem}>{page.error.message}</Text>
            <TextLink label="Try again" onPress={() => void page.refetch()} />
          </View>
        ) : null}
        {page.data && userId ? (
          <Tag key={norm(name)} tag={page.data} userId={userId} theme={theme} onGrow={bringUp} onList={(id) => router.push({ pathname: "/list/[id]", params: { id } })} />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Tag({ tag, userId, theme, onGrow, onList }: { tag: TagPageDTO; userId: string; theme: Theme; onGrow: MakeRoom; onList: (id: string) => void }) {
  const styles = makeStyles(theme);
  const [doing, setDoing] = useState<"details" | "list" | null>(null);
  const done = () => setDoing(null);

  if (doing === "details") return <TagForm tag={tag} onDone={done} />;
  return (
    <>
      <View style={styles.top}>
        <Text style={styles.name}>#{tag.name}</Text>
        <Text style={styles.muted}>
          {plural(tag.entries, "entry", "entries")}
          {tag.details.length > 0 ? ` · Details: ${tag.details.map(({ name }) => name).join(", ")}` : ""}
        </Text>
        <View style={styles.links}>
          <TextLink label={tag.details.length > 0 ? "Change the details" : "Give it details"} onPress={() => setDoing("details")} accessibilityLabel={`What the tag ${tag.name} says more about`} />
          {tag.lists.length === 0 && doing === null ? <TextLink label="Make it a list" onPress={() => setDoing("list")} accessibilityLabel={`Make a list that fills itself from the tag ${tag.name}`} /> : null}
          <Link href={{ pathname: "/log", params: { tag: tag.name } }} asChild>
            <Pressable hitSlop={8} accessibilityRole="link" accessibilityLabel={`The tag ${tag.name} in your log`}>
              <Text style={styles.link}>In your log ›</Text>
            </Pressable>
          </Link>
        </View>
        {tag.lists.map((list) => (
          <Link key={list.id} href={{ pathname: "/list/[id]", params: { id: list.id } }} style={styles.link} accessibilityLabel={`Open the list ${list.name}`}>
            Your list “{list.name}” ›
          </Link>
        ))}
      </View>
      {doing === "list" ? <ListForm tag={tag.name} onSaved={({ id }) => onList(id)} onCancel={done} /> : <AddTagged tag={tag} userId={userId} onGrow={onGrow} />}
      <Tagged tag={tag} />
    </>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    spinner: { marginVertical: space.xl },
    section: { gap: space.sm },
    top: { gap: space.sm },
    name: { color: theme.text, fontSize: 28, fontWeight: "700" },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
