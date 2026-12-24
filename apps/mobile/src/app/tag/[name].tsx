import type { TagPageDTO } from "@forget-me-not/schema";
import { useQuery } from "@tanstack/react-query";
import { Link, Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { AddTagged } from "@/components/AddTagged";
import { ListForm } from "@/components/ListForm";
import { OlderEntries } from "@/components/OlderEntries";
import { ShareLink } from "@/components/ShareLink";
import { TagForm } from "@/components/TagForm";
import { Tagged } from "@/components/Tagged";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { norm } from "@/lib/draftThing";
import { plural } from "@/lib/format";
import { whatFor } from "@/lib/tags";
import { heading, MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { type MakeRoom, useBringUp } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";

/** A tag: what it is for, what it says more about, and everything that has it. */
export default function TagScreen() {
  const params = useLocalSearchParams<{ name?: string }>();
  const name = typeof params.name === "string" ? params.name : "";
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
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
        contentContainerStyle={[styles.content, end]}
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
          <Tag
            key={norm(name)}
            tag={page.data}
            userId={userId}
            theme={theme}
            onGrow={bringUp}
            onList={(id) => router.push({ pathname: "/list/[id]", params: { id } })}
            onRenamed={(now) => router.setParams({ name: now })}
            onDeleted={() => (hasBack ? router.back() : router.replace("/tags"))}
          />
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Tag(props: { tag: TagPageDTO; userId: string; theme: Theme; onGrow: MakeRoom; onList: (id: string) => void; onRenamed: (name: string) => void; onDeleted: () => void }) {
  const { tag, userId, theme, onGrow, onList } = props;
  const styles = makeStyles(theme);
  const isRead = useQuery({ queryKey: ["log", "filters"], queryFn: api.logFilters }).data?.asks ?? false;
  const [doing, setDoing] = useState<"change" | "list" | null>(null);
  const done = () => setDoing(null);

  if (doing === "change") {
    return (
      <TagForm
        tag={tag}
        onSaved={({ name }) => {
          // By another name it is a page that begins anew. Until that is there, nothing may be asked for by the old one.
          if (norm(name) === norm(tag.name)) done();
          if (name !== tag.name) props.onRenamed(name);
        }}
        onCancel={done}
        onDeleted={props.onDeleted}
      />
    );
  }
  return (
    <>
      <View style={styles.top}>
        <Text style={styles.name}>#{tag.name}</Text>
        {whatFor(tag) ? <Text style={styles.body}>{whatFor(tag)}</Text> : null}
        {isRead && (tag.byHand || !whatFor(tag)) ? <Text style={styles.muted}>{tag.byHand ? "Only you put it on." : "What it goes on is worked out from its name and from what has it already. Say what it is for, and that gets better."}</Text> : null}
        <Text style={styles.muted}>
          {plural(tag.entries, "entry", "entries")}
          {tag.details.length > 0 ? ` · Details: ${tag.details.map(({ name }) => name).join(", ")}` : ""}
        </Text>
        <View style={styles.links}>
          <TextLink label="Change" onPress={() => setDoing("change")} accessibilityLabel={`Change the tag ${tag.name}`} />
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
        {tag.entries > 0 ? <ShareLink of={{ tag: tag.name }} label="Share as a page" accessibilityLabel={`Make a page to share from the tag ${tag.name}`} /> : null}
      </View>
      <OlderEntries tag={tag.name} />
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
    name: { ...heading, color: theme.text, fontSize: 30, lineHeight: 38 },
    body: { color: theme.text, fontSize: 16, lineHeight: 23 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    links: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
