import { TAG_STARTERS, type TagDTO } from "@forget-me-not/schema";
import { useQuery } from "@tanstack/react-query";
import { Link, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { TagForm } from "@/components/TagForm";
import { TripsFound } from "@/components/TripsFound";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { norm } from "@/lib/draftThing";
import { plural } from "@/lib/format";
import { isInUse, whatFor } from "@/lib/tags";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useBoxInSight } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";

/** All your tags, each with what it is for, and making a new one. */
export default function TagsScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const headerHeight = useHeaderHeight();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const typing = useBoxInSight(scroller);
  const tags = useQuery({ queryKey: ["log", "tags"], queryFn: api.tags });
  // Without a model tags are put on by hand.
  const isRead = useQuery({ queryKey: ["log", "filters"], queryFn: api.logFilters }).data?.asks ?? false;
  const [making, setMaking] = useState(false);

  const open = (name: string) => router.push({ pathname: "/tag/[name]", params: { name } });
  const shown = (tags.data ?? []).filter(isInUse);
  const others = TAG_STARTERS.filter((starter) => !tags.data?.some((tag) => norm(tag.name) === norm(starter.name)));

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scroller}
        {...typing}
        style={styles.screen}
        contentContainerStyle={[styles.content, end]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={tags.isRefetching && !tags.isPending} onRefresh={() => void tags.refetch()} tintColor={theme.muted} />}
      >
        {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
        <Text style={styles.body}>
          {isRead
            ? "These go on what you write by themselves, going by what each is for. Say what one of your own is for, and it does the same."
            : "Tags are words of your own on what you write, to find all of one kind later."}
        </Text>
        {tags.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
        {tags.error ? (
          <View style={styles.section}>
            <Text style={styles.problem}>{tags.error.message}</Text>
            <TextLink label="Try again" onPress={() => void tags.refetch()} />
          </View>
        ) : null}

        {making ? (
          <TagForm
            onSaved={({ name }) => {
              setMaking(false);
              open(name);
            }}
            onOpen={(name) => {
              setMaking(false);
              open(name);
            }}
            onCancel={() => setMaking(false)}
          />
        ) : tags.data ? (
          <BigButton label="Make a tag" onPress={() => setMaking(true)} quiet={shown.length > 0} />
        ) : null}
        <TripsFound />

        {shown.length > 0 ? (
          <View style={styles.card}>
            {shown.map((tag, index) => (
              <Link key={tag.name} href={{ pathname: "/tag/[name]", params: { name: tag.name } }} asChild>
                <Pressable
                  // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
                  style={index > 0 ? styles.rowDivided : styles.row}
                  accessibilityRole="link"
                  accessibilityLabel={`Open the tag ${tag.name}. ${howMany(tag)}`}
                >
                  <View style={styles.what}>
                    <Text style={styles.name}>#{tag.name}</Text>
                    {forWhat(tag, isRead) ? <Text style={styles.muted}>{forWhat(tag, isRead)}</Text> : null}
                    {isRead && tag.older > 0 ? <Text style={styles.link}>May fit {plural(tag.older, "older entry", "older entries")}</Text> : null}
                  </View>
                  <Text style={styles.muted}>{tag.entries + tag.others} ›</Text>
                </Pressable>
              </Link>
            ))}
          </View>
        ) : null}
        {isRead && tags.data && others.length > 0 ? (
          <Text style={styles.muted}>
            {others.length === 1 ? "There is also" : "There are also"} {others.map(({ name }) => `#${name}`).join(", ")}. {others.length === 1 ? "It shows" : "They show"} up here once something fits.
          </Text>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const howMany = ({ entries, others, older }: TagDTO) =>
  `${[plural(entries, "entry", "entries"), ...(others > 0 ? [plural(others, "other thing", "other things")] : [])].join(" and ")}${older > 0 ? `. May fit ${plural(older, "older entry", "older entries")}` : ""}`;

/** What stands under its name: what it is for, and whether the assistant leaves it to you. */
const forWhat = (tag: TagDTO, isRead: boolean) => [whatFor(tag), isRead && tag.byHand ? "Only you put it on." : ""].filter(Boolean).join(" ");

function makeStyles(theme: Theme) {
  const row = { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.md } as const;
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    spinner: { marginVertical: space.xl },
    section: { gap: space.sm },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: space.lg, paddingVertical: space.xs },
    row,
    rowDivided: { ...row, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    what: { flex: 1, gap: 2 },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    link: { color: theme.accent, fontSize: 14, fontWeight: "600" },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
