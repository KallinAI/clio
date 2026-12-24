import { type LogFiltersDTO, readSpan, type Span } from "@forget-me-not/schema";
import { useState } from "react";
import { Keyboard, StyleSheet, Text, View } from "react-native";
import { norm } from "@/lib/draftThing";
import { plural, today } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, Field, TextLink } from "./ui";

/** What the log can be narrowed down by: some days, written the way people write them, a year, or a tag. */
export function DatesAndTags(props: { filters: LogFiltersDTO; days: Span | null; tag: string | undefined; onDays: (days: Span | null) => void; onTag: (tag: string) => void }) {
  const { filters, days, tag } = props;
  const styles = makeStyles(useTheme());
  const [typed, setTyped] = useState("");
  const [unread, setUnread] = useState(false);

  function show() {
    const read = readSpan(typed, today());
    setUnread(read === null);
    if (!read) return;
    Keyboard.dismiss();
    setTyped("");
    props.onDays(read);
  }

  return (
    <View style={styles.section}>
      <View style={styles.row}>
        <View style={styles.grow}>
          <Field
            label="Some days"
            value={typed}
            onChangeText={(text) => {
              setTyped(text);
              setUnread(false);
            }}
            onSubmitEditing={show}
            placeholder="Nov 3 to 14, 2018"
            autoCorrect={false}
            returnKeyType="search"
            maxLength={60}
          />
        </View>
        <View style={styles.beside}>
          <TextLink label="Show" onPress={show} disabled={typed.trim() === ""} accessibilityLabel="Show these days" />
        </View>
      </View>
      {unread ? <Text style={styles.problem}>Write it like Nov 3 to 14, 2018, or Nov 2018, or just 2018.</Text> : null}
      <View style={styles.chips}>
        {filters.years.map((year) => {
          const its = wholeYear(year);
          const isIt = days?.from === its.from && days.to === its.to;
          return <Chip key={year} label={String(year)} selected={isIt} onPress={() => props.onDays(isIt ? null : its)} />;
        })}
        {filters.tags.map(({ name, count }) => (
          <Chip
            key={name}
            label={`#${name} ${count}`}
            selected={norm(tag ?? "") === norm(name)}
            onPress={() => props.onTag(name)}
            accessibilityLabel={`Only the tag ${name}, ${plural(count, "entry", "entries")}`}
          />
        ))}
      </View>
    </View>
  );
}

const wholeYear = (year: number): Span => {
  const four = String(year).padStart(4, "0");
  return { from: `${four}-01-01`, to: `${four}-12-31` };
};

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    section: { gap: space.sm },
    row: { flexDirection: "row", alignItems: "flex-end", gap: space.md },
    grow: { flex: 1 },
    // On a line with what is typed in the box.
    beside: { paddingBottom: space.md },
    chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
  });
}
