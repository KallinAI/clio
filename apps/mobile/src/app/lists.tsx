import { LIST_STARTERS } from "@forget-me-not/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import * as Crypto from "expo-crypto";
import { type ComponentRef, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { ListForm } from "@/components/ListForm";
import { ListRows } from "@/components/ListRows";
import { TellLists } from "@/components/TellLists";
import { Chip, TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { authClient } from "@/lib/auth";
import { norm } from "@/lib/draftThing";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useBoxInSight } from "@/lib/useBringUp";
import { useHasBack } from "@/lib/useHasBack";

/** All your lists, and making a new one. */
export default function ListsScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const client = useQueryClient();
  const headerHeight = useHeaderHeight();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const typing = useBoxInSight(scroller);
  const lists = useQuery({ queryKey: ["log", "lists"], queryFn: api.lists });
  // Without a model nobody reads what is said, so then lists are made by hand.
  const isRead = useQuery({ queryKey: ["log", "filters"], queryFn: api.logFilters }).data?.asks ?? false;
  const userId = authClient.useSession().data?.user.id;
  const [making, setMaking] = useState(false);
  const [starting, setStarting] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const open = (id: string) => router.push({ pathname: "/list/[id]", params: { id } });
  const starters = LIST_STARTERS.filter((starter) => lists.data && !lists.data.some((list) => norm(list.name) === norm(starter.name)));

  async function start(starter: (typeof LIST_STARTERS)[number]) {
    setStarting(starter.name);
    setProblem(null);
    try {
      const page = await api.saveList(Crypto.randomUUID(), starter);
      client.setQueryData(["log", "list", page.id], page);
      void client.invalidateQueries({ queryKey: ["log", "lists"] });
      open(page.id);
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That did not work. Please try again.");
    } finally {
      setStarting(null);
    }
  }

  return (
    // On a phone the keyboard would otherwise cover the box being typed in.
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <ScrollView
        ref={scroller}
        {...typing}
        style={styles.screen}
        contentContainerStyle={[styles.content, end]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={lists.isRefetching && !lists.isPending} onRefresh={() => void lists.refetch()} tintColor={theme.muted} />}
      >
        {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}
        {isRead && userId ? <TellLists key={userId} userId={userId} /> : null}
        {lists.isPending ? <ActivityIndicator color={theme.muted} style={styles.spinner} /> : null}
        {lists.error ? (
          <View style={styles.section}>
            <Text style={styles.problem}>{lists.error.message}</Text>
            <TextLink label="Try again" onPress={() => void lists.refetch()} />
          </View>
        ) : null}

        {lists.data && lists.data.length > 0 ? <ListRows lists={lists.data} /> : null}
        {lists.data?.length === 0 ? (
          <Text style={styles.body}>
            A list can hold anything: films to see, places to try, your favorites in order, or just words, like what to pack. Nothing on it has to be in your log yet.
          </Text>
        ) : null}

        {making ? (
          <ListForm
            onSaved={(page) => {
              setMaking(false);
              open(page.id);
            }}
            onCancel={() => setMaking(false)}
          />
        ) : lists.data ? (
          <BigButton label={isRead ? "Make a list by hand" : "Make a list"} onPress={() => setMaking(true)} quiet={lists.data.length > 0} />
        ) : null}

        {!making && starters.length > 0 ? (
          <View style={styles.section}>
            <Text style={styles.label}>Or start with one of these</Text>
            <View style={styles.chips}>
              {starters.map((starter) => (
                <Chip key={starter.name} label={starter.name} selected={starting === starter.name} onPress={() => (starting ? undefined : void start(starter))} accessibilityLabel={`Start the list ${starter.name}`} />
              ))}
            </View>
          </View>
        ) : null}
        {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    spinner: { marginVertical: space.xl },
    section: { gap: space.sm },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
