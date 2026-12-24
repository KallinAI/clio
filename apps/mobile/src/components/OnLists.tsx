import { belongsOn, type ListPageDTO, type ThingPageDTO } from "@forget-me-not/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Crypto from "expo-crypto";
import { Link } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { ranksByAsking } from "@/lib/lists";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Placing } from "./Placing";
import { Chip, TextLink } from "./ui";

/** The lists something is on, each a way there, and putting it on another. */
export function OnLists({ page: { thing, lists: on } }: { page: ThingPageDTO }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const [adding, setAdding] = useState(false);
  const [all, setAll] = useState(false);
  /** The ranked list it was just put on, to find its place there. */
  const [placing, setPlacing] = useState<{ list: ListPageDTO; item: string } | null>(null);
  const lists = useQuery({ queryKey: ["log", "lists"], queryFn: api.lists, enabled: adding });

  const add = useMutation({
    mutationFn: ({ list, item }: { list: string; item: string }) => api.addToList(list, item, { thingId: thing.id }),
    onSuccess: (page: ListPageDTO, { item }) => {
      if (ranksByAsking(page) && page.items.length > 1) setPlacing({ list: page, item });
      client.setQueryData(["log", "list", page.id], page);
      for (const key of ["log", "thing"]) void client.invalidateQueries({ queryKey: [key] });
      setAdding(false);
    },
  });

  const others = (lists.data ?? []).filter((list) => list.tag === null && !on.some(({ id }) => id === list.id));
  const fitting = others.filter((list) => belongsOn(list.suggests, thing));
  const offered = all || fitting.length === 0 ? others : fitting;

  return (
    <View style={styles.block}>
      <View style={styles.chips}>
        {on.map((list) => (
          <Link key={list.id} href={{ pathname: "/list/[id]", params: { id: list.id } }} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={`Open the list ${list.name}`}>
              <Text style={styles.chip}>
                {list.rank === null ? "On" : list.provisional ? `About number ${list.rank} on` : `Number ${list.rank} on`} “{list.name}”{list.ticksOff && list.done ? `, done ${formatDate(list.done)}` : ""}
              </Text>
            </Pressable>
          </Link>
        ))}
        {adding ? null : <TextLink label={on.length > 0 ? "Add to another list" : "Add to a list"} onPress={() => setAdding(true)} />}
      </View>
      {adding ? (
        <View style={styles.card}>
          <View style={styles.head}>
            <Text style={styles.muted}>{lists.data && others.length === 0 ? (on.length > 0 ? "It is on every list you have." : "You have no lists yet.") : "Put it on which list?"}</Text>
            <TextLink label="Cancel" onPress={() => setAdding(false)} />
          </View>
          <View style={styles.chips}>
            {offered.map((list) => (
              <Chip key={list.id} label={list.name} onPress={() => (add.isPending ? undefined : add.mutate({ list: list.id, item: Crypto.randomUUID() }))} accessibilityLabel={`Put it on ${list.name}`} />
            ))}
            {offered.length < others.length ? <TextLink label="Other lists" onPress={() => setAll(true)} /> : null}
            {lists.data ? (
              <Link href="/lists" asChild>
                <Pressable hitSlop={8} accessibilityRole="link">
                  <Text style={styles.link}>Make a list ›</Text>
                </Pressable>
              </Link>
            ) : null}
          </View>
          {(lists.error ?? add.error) ? <Text style={styles.problem}>{(lists.error ?? add.error)?.message}</Text> : null}
        </View>
      ) : null}
      {placing ? <Placing key={placing.item} list={placing.list} thing={thing} itemId={placing.item} start="found" instead="undo" onClose={() => setPlacing(null)} /> : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    block: { gap: space.sm },
    chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
    chip: { backgroundColor: theme.chip, color: theme.text, fontSize: 14, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: 999, overflow: "hidden" },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.sm },
    head: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.md },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20, flexShrink: 1 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
