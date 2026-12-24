import type { NamedOnListDTO } from "@clio/schema";
import { Link } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { formatDate } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";

/** What your lists say about someone in plain words, like "Blanket for Mom". Each opens its list. */
export function NamedOnLists({ named }: { named: NamedOnListDTO[] }) {
  const styles = makeStyles(useTheme());
  if (named.length === 0) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>On your lists</Text>
      <View style={styles.card}>
        {named.map(({ list, line, done }, index) => {
          const about = line === null ? "The whole list" : [list.name, done ? `ticked off ${formatDate(done)}` : null].filter(Boolean).join(" · ");
          return (
            <Link key={`${list.id} ${line}`} href={{ pathname: "/list/[id]", params: { id: list.id } }} asChild>
              <Pressable
                // One style, not a list: a link passes its child's style on in a way that breaks a list in the browser.
                style={index > 0 ? styles.rowDivided : styles.row}
                accessibilityRole="link"
                accessibilityLabel={`${line ?? list.name}. ${about}. Open the list ${list.name}`}
              >
                <Text style={styles.line}>{line ?? list.name}</Text>
                <Text style={styles.muted}>{about}</Text>
              </Pressable>
            </Link>
          );
        })}
      </View>
    </View>
  );
}

function makeStyles(theme: Theme) {
  const row = { gap: 2, paddingVertical: space.md } as const;
  return StyleSheet.create({
    section: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, paddingHorizontal: space.lg, paddingVertical: space.xs },
    row,
    rowDivided: { ...row, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border },
    line: { color: theme.text, fontSize: 16 },
    muted: { color: theme.muted, fontSize: 14, lineHeight: 20 },
  });
}
