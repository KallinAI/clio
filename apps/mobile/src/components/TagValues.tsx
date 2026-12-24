import { byDetail, bySet, type TagValueDTO, valueText } from "@forget-me-not/schema";
import { Link } from "expo-router";
import { Fragment } from "react";
import { StyleSheet, Text, View } from "react-native";
import { space, type Theme, useTheme } from "@/lib/theme";

/** What an entry says for the details of its tags: who a gift is from and who it is for. A line for each tag, and for each of several gifts. */
export function TagValues({ values }: { values: TagValueDTO[] }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const tags = [...new Set(values.map(({ tag }) => tag))];
  if (tags.length === 0) return null;
  const lines = tags.flatMap((tag) => bySet(values.filter((value) => value.tag === tag)).map((own, at) => ({ key: `${tag} ${at}`, tag, own })));
  return (
    <View style={styles.lines}>
      {lines.map(({ key, tag, own }) => (
        <Text key={key} style={styles.line}>
          {tags.length > 1 ? `#${tag}  ` : ""}
          {byDetail(own).map(({ name, values: its }, at) => (
            <Fragment key={name}>
              {at > 0 ? "  ·  " : ""}
              <Text style={styles.name}>{name}: </Text>
              {its.map((value, index) => (
                <Fragment key={value.thing?.id ?? value.words}>
                  {index > 0 ? ", " : ""}
                  {value.thing ? (
                    <Link href={{ pathname: "/thing/[id]", params: { id: value.thing.id } }} style={styles.link}>
                      {value.thing.name}
                    </Link>
                  ) : (
                    valueText(value)
                  )}
                </Fragment>
              ))}
            </Fragment>
          ))}
        </Text>
      ))}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    lines: { gap: space.xs, marginTop: space.xs },
    line: { color: theme.text, fontSize: 14, lineHeight: 21 },
    name: { color: theme.muted },
    link: { color: theme.accent, fontWeight: "600" },
  });
}
