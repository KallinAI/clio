import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import type { Facet, FacetGroup } from "@/lib/facets";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, TextLink } from "./ui";

/** How many choices of one group to show before "More". */
const FIRST_FACETS = 10;

/** Finds what you are after on a list: by a word, or by what things on it have in common. */
export function Narrow(props: {
  typed: string;
  onType: (text: string) => void;
  groups: FacetGroup[];
  picked: Facet[];
  onPick: (facet: Facet) => void;
}) {
  const { groups, picked, onPick } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const [open, setOpen] = useState(false);
  const [allOf, setAllOf] = useState<string | null>(null);
  const isPicked = (facet: Facet) => picked.some(({ group, value }) => group === facet.group && value === facet.value);

  return (
    <View style={styles.section}>
      <TextInput
        style={styles.search}
        value={props.typed}
        onChangeText={props.onType}
        placeholder="Find on this list"
        placeholderTextColor={theme.muted}
        accessibilityLabel="Find on this list"
        autoCorrect={false}
        maxLength={100}
      />
      <View style={styles.chips}>
        {picked.map((facet) => (
          <Chip key={facet.group} label={`${facet.label} ×`} selected onPress={() => onPick(facet)} accessibilityLabel={`Not only ${facet.label}`} />
        ))}
        {groups.length > 0 ? <TextLink label={open ? "Hide the choices" : "Narrow it down"} onPress={() => setOpen(!open)} /> : null}
      </View>
      {open
        ? groups.map(({ group, facets }) => (
            <View key={group} style={styles.facets}>
              <Text style={styles.label}>{group}</Text>
              <View style={styles.chips}>
                {(allOf === group ? facets : facets.slice(0, FIRST_FACETS)).map((facet) => (
                  <Chip
                    key={facet.value}
                    label={`${facet.label} ${facet.count}`}
                    selected={isPicked(facet)}
                    onPress={() => onPick(facet)}
                    accessibilityLabel={`Only ${facet.label}, ${facet.count}`}
                  />
                ))}
                {facets.length > FIRST_FACETS && allOf !== group ? <TextLink label="More" onPress={() => setAllOf(group)} accessibilityLabel={`More under ${group}`} /> : null}
              </View>
            </View>
          ))
        : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    section: { gap: space.sm },
    facets: { gap: space.xs },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
    search: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      color: theme.text,
      borderRadius: 12,
      paddingHorizontal: space.md,
      paddingVertical: space.sm + 2,
      fontSize: 16,
    },
  });
}
