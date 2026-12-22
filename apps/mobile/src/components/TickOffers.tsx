import type { TickOfferDTO } from "@clio/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { space, type Theme, useTheme } from "@/lib/theme";
import { TextLink } from "./ui";

/**
 * Things on your lists that an entry of this day may have finished: you watched
 * a film you wanted to see. Nothing is ticked off without a yes, and what was
 * ticked off here stays in view, to take back.
 */
export function TickOffers({ date, offers }: { date: string; offers: TickOfferDTO[] }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const [ticked, setTicked] = useState<TickOfferDTO[]>([]);

  const answer = useMutation({
    mutationFn: ({ offer: { list, itemId, entryId }, done }: { offer: TickOfferDTO; done: boolean }) =>
      api.changeListItem(list.id, itemId, done ? { done: { entryId, date } } : { done: null, notBy: entryId }),
    onSuccess: (page, { offer, done }) => {
      const others = ticked.filter(({ itemId }) => itemId !== offer.itemId);
      setTicked(done ? [...others, offer] : others);
      client.setQueryData(["log", "list", page.id], page);
      for (const key of ["day", "log", "thing"]) void client.invalidateQueries({ queryKey: [key] });
    },
  });

  const open = offers.filter((offer) => !ticked.some(({ itemId }) => itemId === offer.itemId));
  if (open.length === 0 && ticked.length === 0) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.heading}>On your lists</Text>
      {open.map((offer) => (
        <View key={offer.itemId} style={styles.card}>
          <Text style={styles.body}>
            “{offer.thing.name}” is on your list <ToList list={offer.list} styles={styles} />. Tick it off?
          </Text>
          <View style={styles.actions}>
            <TextLink label="Tick it off" onPress={() => answer.mutate({ offer, done: true })} disabled={answer.isPending} accessibilityLabel={`Tick off ${offer.thing.name} on ${offer.list.name}`} />
            <TextLink label="Not yet" onPress={() => answer.mutate({ offer, done: false })} disabled={answer.isPending} accessibilityLabel={`Leave ${offer.thing.name} on ${offer.list.name}`} />
          </View>
        </View>
      ))}
      {ticked.map((offer) => (
        <View key={offer.itemId} style={styles.row}>
          <Text style={styles.muted}>
            “{offer.thing.name}” is done on <ToList list={offer.list} styles={styles} />.
          </Text>
          <TextLink label="Undo" onPress={() => answer.mutate({ offer, done: false })} disabled={answer.isPending} accessibilityLabel={`Put ${offer.thing.name} back on ${offer.list.name}`} />
        </View>
      ))}
      {answer.error ? <Text style={styles.problem}>{answer.error.message}</Text> : null}
    </View>
  );
}

const ToList = ({ list, styles }: { list: TickOfferDTO["list"]; styles: ReturnType<typeof makeStyles> }) => (
  <Link href={{ pathname: "/list/[id]", params: { id: list.id } }} style={styles.link}>
    {list.name}
  </Link>
);

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    block: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    card: { backgroundColor: theme.surface, borderColor: theme.accent, borderWidth: 1.5, borderRadius: 16, padding: space.lg, gap: space.sm },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    link: { color: theme.accent, fontWeight: "600" },
    actions: { flexDirection: "row", gap: space.xl },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21, flexShrink: 1 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
