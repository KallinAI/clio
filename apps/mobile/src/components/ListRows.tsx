import type { ListDTO } from "@forget-me-not/schema";
import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { howMany } from "@/lib/lists";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Icon } from "./Icon";

/** Your lists, each with how much is on it. Every line opens its list. */
export function ListRows({ lists }: { lists: ListDTO[] }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  return (
    <View style={styles.card}>
      {lists.map((list, index) => (
        <Link key={list.id} href={{ pathname: "/list/[id]", params: { id: list.id } }} asChild>
          <Pressable
            // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
            style={index > 0 ? styles.rowDivided : styles.row}
            accessibilityRole="link"
            accessibilityLabel={`Open the list ${list.name}. ${howMany(list)}`}
          >
            <View style={list.ticksOff ? styles.todo : styles.collection}>
              <Icon name={list.suggests?.kind ?? (list.tag ? "tag" : list.ticksOff ? "list" : "book")} size={17} color={list.ticksOff ? theme.accent : theme.warm} />
            </View>
            <Text style={styles.name}>{list.name}</Text>
            <Text style={styles.muted}>{howMany(list)}</Text>
            <Icon name="right" color={theme.muted} size={14} />
          </Pressable>
        </Link>
      ))}
    </View>
  );
}

function makeStyles(theme: Theme) {
  const row = { flexDirection: "row", alignItems: "center", gap: 9, paddingVertical: space.md } as const;
  const icon = { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 8 } as const;
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: space.lg, paddingVertical: space.xs },
    row,
    collection: { ...icon, backgroundColor: theme.warmTint },
    todo: { ...icon, backgroundColor: theme.tint },
    rowDivided: { ...row, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    name: { color: theme.text, fontSize: 16, fontWeight: "600", flex: 1 },
    muted: { color: theme.muted, fontSize: 14 },
  });
}
