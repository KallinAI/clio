import type { WishDTO, WishThing } from "@clio/schema";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { api } from "@/lib/api";
import { whatItIs } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, TextLink } from "./ui";

/** Which of several things of one name was meant: an id of the log, or the new one. */
type Meant = Pick<WishThing, "id" | "kind" | "name" | "fresh">;
type Target = NonNullable<WishDTO["list"]>;

/**
 * What you said you want on a list, on the day you said it. Nothing goes on a
 * list without a yes, and a list you do not have yet is made with the first one.
 */
export function Wishes({ date, wishes }: { date: string; wishes: WishDTO[] }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();

  const accept = useMutation({
    mutationFn: async ({ wish, thing, list, by }: { wish: WishDTO; thing: Meant; list: Target; by: Meant | null }) => {
      if (list.fresh) await api.saveList(list.id, list.fresh);
      const newThings = [thing, by].flatMap((one) => (one?.fresh ? [{ id: one.id, kind: one.kind, name: one.name, ...one.fresh }] : []));
      // The wish's own id is the item's id, so pressing it again after a lost answer changes nothing.
      return api.addToList(list.id, wish.id, { thingId: thing.id, newThings, suggestedBy: by?.id ?? null, ...(wish.noteId ? { noteId: wish.noteId } : {}) });
    },
    onSuccess: (page) => {
      client.setQueryData(["log", "list", page.id], page);
      for (const key of ["day", "days", "inbox", "log", "things", "thing"]) void client.invalidateQueries({ queryKey: [key] });
    },
  });
  const change = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "open" | "rejected" }) => api.setProposal(id, status),
    onSuccess: (day) => client.setQueryData(["day", date], day),
  });

  if (wishes.length === 0) return null;
  const busy = accept.isPending || change.isPending;
  return (
    <View style={styles.block}>
      <Text style={styles.heading}>For your lists</Text>
      {change.error ? <Text style={styles.problem}>{change.error.message}</Text> : null}
      {wishes.map((wish) =>
        wish.status === "open" ? (
          <WishCard
            key={wish.id}
            wish={wish}
            busy={busy}
            saving={accept.isPending && accept.variables.wish.id === wish.id}
            problem={accept.error && accept.variables.wish.id === wish.id ? accept.error.message : null}
            onAccept={(thing, list, by) => accept.mutate({ wish, thing, list, by })}
            onReject={() => change.mutate({ id: wish.id, status: "rejected" })}
            theme={theme}
          />
        ) : (
          <View key={wish.id} style={styles.row}>
            <Text style={styles.small}>
              {wish.status === "rejected" ? `Turned down: “${wish.thing.name}”` : `“${wish.thing.name}” was put on ${wish.list ? "" : "a list"}`}
              {wish.status === "accepted" && wish.list ? (
                <Link href={{ pathname: "/list/[id]", params: { id: wish.list.id } }} style={styles.link}>
                  {wish.list.name}
                </Link>
              ) : null}
            </Text>
            {wish.status === "rejected" ? (
              <TextLink label="Put back" onPress={() => change.mutate({ id: wish.id, status: "open" })} disabled={busy} accessibilityLabel={`Put back “${wish.thing.name}” for your lists`} />
            ) : null}
          </View>
        ),
      )}
    </View>
  );
}

function WishCard(props: {
  wish: WishDTO;
  busy: boolean;
  saving: boolean;
  problem: string | null;
  onAccept: (thing: Meant, list: Target, by: Meant | null) => void;
  onReject: () => void;
  theme: Theme;
}) {
  const { wish, busy } = props;
  const styles = makeStyles(props.theme);
  /** Picked here. Until then it is as it was understood. */
  const [other, setOther] = useState<Target | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [thing, setThing] = useState<Meant | null>(null);
  const [by, setBy] = useState<Meant | null>(null);
  const list = other ?? wish.list;
  const picking = choosing || !list;
  const lists = useQuery({ queryKey: ["log", "lists"], queryFn: api.lists, enabled: picking });

  const meant = thing ?? (wish.thing.choices.length > 0 ? null : wish.thing);
  // Not knowing which Sam it was is no reason to keep it off the list.
  const who = by ?? (wish.suggestedBy && wish.suggestedBy.choices.length === 0 ? wish.suggestedBy : null);
  const { name } = wish.thing;
  const others = (lists.data ?? []).filter(({ id }) => id !== list?.id);

  return (
    <View style={styles.card}>
      <Text style={styles.asks}>
        {!list ? `Which list does “${name}” go on?` : list.fresh ? `Start the list “${list.name}” with “${name}”?` : `Put “${name}” on “${list.name}”?`}
      </Text>
      {meant?.fresh ? <Text style={styles.small}>New {whatItIs({ kind: meant.kind, data: meant.fresh.data })}. Added to your log when you accept.</Text> : null}
      {who ? <Text style={styles.small}>Suggested by {who.name}.</Text> : null}

      <Which of={wish.thing} label={`Which “${name}”?`} picked={thing} onPick={setThing} styles={styles} />
      {wish.suggestedBy ? <Which of={wish.suggestedBy} label={`Which ${wish.suggestedBy.name} suggested it?`} picked={by} onPick={setBy} styles={styles} /> : null}

      {picking ? (
        <View style={styles.chips}>
          {others.map((one) => (
            <Chip
              key={one.id}
              label={one.name}
              onPress={() => {
                setOther({ id: one.id, name: one.name });
                setChoosing(false);
              }}
              accessibilityLabel={`Put “${name}” on ${one.name} instead`}
            />
          ))}
          {lists.data && others.length === 0 ? (
            <Link href="/lists" style={styles.link}>
              Make a list for it first
            </Link>
          ) : null}
        </View>
      ) : null}
      {lists.error ? <Text style={styles.problem}>{lists.error.message}</Text> : null}
      {props.problem ? <Text style={styles.problem}>{props.problem}</Text> : null}

      <View style={styles.buttons}>
        <View style={styles.grow}>
          <BigButton
            label={list?.fresh ? "Start the list" : "Add it"}
            onPress={() => (meant && list ? props.onAccept(meant, list, who) : undefined)}
            busy={props.saving}
            disabled={busy || !meant || !list}
            accessibilityLabel={list ? `Put “${name}” on ${list.name}` : `Put “${name}” on a list`}
          />
        </View>
        {list ? <TextLink label="Another list" onPress={() => setChoosing(!choosing)} disabled={busy} accessibilityLabel={`Another list for “${name}”`} /> : null}
        <TextLink label="Not this" onPress={props.onReject} disabled={busy} accessibilityLabel={`Do not put “${name}” on a list`} />
      </View>
    </View>
  );
}

/** Asks which thing a name means, when the log has several it could be. */
function Which(props: { of: WishThing; label: string; picked: Meant | null; onPick: (meant: Meant) => void; styles: ReturnType<typeof makeStyles> }) {
  const { of, picked, onPick, styles } = props;
  if (of.choices.length === 0) return null;
  return (
    <View style={styles.which}>
      <Text style={styles.small}>{props.label}</Text>
      <View style={styles.chips}>
        {of.choices.map(({ id, label }) => (
          <Chip key={id} label={label} selected={picked?.id === id} onPress={() => onPick({ id, kind: of.kind, name: of.name })} accessibilityLabel={`${props.label} ${label}`} />
        ))}
        <Chip
          label={of.kind === "person" ? "Someone new" : "A new one"}
          selected={picked?.id === of.id}
          onPress={() => onPick({ ...of, fresh: { data: {}, ...of.fresh, allowSameName: true } })}
          accessibilityLabel={`${props.label} ${of.kind === "person" ? "Someone new" : "A new one"}`}
        />
      </View>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    block: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    card: { backgroundColor: theme.surface, borderColor: theme.accent, borderWidth: 1, borderStyle: "dashed", borderRadius: 16, padding: space.lg, gap: space.xs },
    asks: { color: theme.text, fontSize: 17, fontWeight: "600", lineHeight: 23 },
    small: { color: theme.muted, fontSize: 14, lineHeight: 20, flexShrink: 1 },
    link: { color: theme.accent, fontWeight: "600" },
    which: { gap: space.xs, marginTop: space.xs },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, marginTop: space.xs },
    buttons: { flexDirection: "row", alignItems: "center", gap: space.lg, marginTop: space.sm },
    grow: { flex: 1 },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
