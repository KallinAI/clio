import {
  type DishData,
  type PersonData,
  PLACE_CATEGORIES,
  type PlaceData,
  type ThingChange,
  type ThingDTO,
  type ThingPageDTO,
  WORK_MEDIA,
  type WorkMedium,
} from "@forget-me-not/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { ApiError, api } from "@/lib/api";
import { formatBirthday, PLACE_WORDS, readBirthday, WORK_MEDIUM_WORDS } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, Field, TextLink } from "./ui";

/** "Jo, Granny" as two names. */
const several = (text: string) =>
  text
    .split(",")
    .map((one) => one.trim())
    .filter(Boolean);

type Facts = Record<string, unknown>;

/** What is typed as a line of text and kept as something else: a date, a number, a list of names. */
function asTyped({ birthday, year, creators, ...rest }: Facts): Facts {
  return {
    ...rest,
    birthday: typeof birthday === "string" ? formatBirthday(birthday) : "",
    year: year === undefined ? "" : String(year),
    creators: Array.isArray(creators) ? creators.join(", ") : "",
  };
}

/** Only what says something: no empty text, no empty list, and nothing that is merely "no". */
const filledIn = (data: Facts): Facts =>
  Object.fromEntries(
    Object.entries(data)
      .map(([key, value]) => [key, typeof value === "string" ? value.trim() : value] as const)
      .filter(([, value]) => value !== undefined && value !== "" && value !== false && !(Array.isArray(value) && value.length === 0)),
  );

/** What is known about a person, place, dish or work, to put right by hand. */
export function ThingForm({ page: { thing, tags }, onSaved, onCancel }: { page: ThingPageDTO; onSaved: () => void; onCancel: () => void }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const [name, setName] = useState(thing.name);
  const [aliases, setAliases] = useState(thing.aliases.join(", "));
  const [tagged, setTagged] = useState(tags.join(", "));
  const [facts, setFacts] = useState(() => asTyped(thing.data));
  /** What is wrong with what was typed, found before anything is sent. */
  const [wrong, setWrong] = useState<string | null>(null);
  const put = (more: Facts) => {
    setWrong(null);
    setFacts({ ...facts, ...more });
  };

  const save = useMutation({
    mutationFn: (change: ThingChange) => api.changeThing(thing.id, change),
    onSuccess: (page) => {
      client.setQueryData(["thing", thing.id], page);
      for (const key of ["log", "things", "thing", "day"]) void client.invalidateQueries({ queryKey: [key] });
      onSaved();
    },
  });

  function send(allowSameName = false) {
    const [birthday, year] = [String(facts.birthday).trim(), String(facts.year).trim()];
    const born = readBirthday(birthday);
    if (birthday && !born) return setWrong("Write the birthday like March 14, or March 14, 1950.");
    if (year && !/^\d{1,4}$/.test(year)) return setWrong("Write the year as a number, like 1994.");
    save.mutate({
      name,
      aliases: several(aliases),
      tags: several(tagged).map((tag) => tag.replace(/^#/, "")).filter(Boolean),
      data: {
        ...filledIn({ ...facts, birthday: born ?? undefined, year: year ? Number(year) : undefined, creators: several(String(facts.creators)) }),
        // Said outright, since what is left out stays as it was.
        ...(thing.kind === "person" ? { public: facts.public === true } : {}),
      },
      ...(allowSameName ? { allowSameName: true } : {}),
    });
  }

  const taken = save.error instanceof ApiError && save.error.sameName !== undefined;
  return (
    <View style={styles.card}>
      <Field label="Name" value={name} onChangeText={setName} maxLength={200} />
      <Field label="Also called, with commas between" value={aliases} onChangeText={setAliases} maxLength={1000} />
      <KindFacts kind={thing.kind} facts={facts} put={put} styles={styles} />
      <Field label="Tags, with commas between" value={tagged} onChangeText={setTagged} autoCapitalize="none" maxLength={1000} />
      {(wrong ?? save.error) ? <Text style={styles.problem}>{wrong ?? save.error?.message}</Text> : null}
      <View style={styles.actions}>
        <View style={styles.grow}>
          <BigButton label="Save" onPress={() => send()} busy={save.isPending} disabled={save.isPending || name.trim() === ""} />
        </View>
        {taken ? <TextLink label="Save it anyway" onPress={() => send(true)} disabled={save.isPending} /> : null}
        <TextLink label="Cancel" onPress={onCancel} disabled={save.isPending} />
      </View>
    </View>
  );
}

/** The facts that are kept for each kind. */
function KindFacts({ kind, facts, put, styles }: { kind: ThingDTO["kind"]; facts: Facts; put: (more: Facts) => void; styles: ReturnType<typeof makeStyles> }) {
  if (kind === "person") {
    const { relationship = "", birthday = "", notes = "", public: isFamous = false } = facts as PersonData;
    return (
      <>
        <Field
          label={isFamous ? "What they are known for" : "Who they are to you"}
          value={relationship}
          onChangeText={(text) => put({ relationship: text })}
          placeholder={isFamous ? "Author, singer, player" : "Friend, sister, neighbor"}
          maxLength={200}
        />
        <View style={styles.chips}>
          <Chip label="Famous, and not someone you know" selected={isFamous} onPress={() => put({ public: !isFamous })} />
        </View>
        <Field label="Birthday" value={birthday} onChangeText={(text) => put({ birthday: text })} placeholder="March 14, or March 14, 1950" maxLength={40} />
        <Field label="Notes" value={notes} onChangeText={(text) => put({ notes: text })} grow minHeight={72} maxLength={10_000} />
      </>
    );
  }
  if (kind === "place") {
    const { category, city = "", region = "", country = "", address = "", routine = false } = facts as PlaceData;
    return (
      <>
        <View style={styles.group}>
          <Text style={styles.label}>What it is</Text>
          <View style={styles.chips}>
            {PLACE_CATEGORIES.map((one) => (
              <Chip key={one} label={PLACE_WORDS[one]} selected={category === one} onPress={() => put({ category: category === one ? undefined : one })} />
            ))}
          </View>
        </View>
        <Field label="City or town" value={city} onChangeText={(text) => put({ city: text })} maxLength={100} />
        <Field label="State or region" value={region} onChangeText={(text) => put({ region: text })} maxLength={100} />
        <Field label="Country" value={country} onChangeText={(text) => put({ country: text })} maxLength={100} />
        <Field label="Address" value={address} onChangeText={(text) => put({ address: text })} maxLength={300} />
        <View style={styles.chips}>
          <Chip label="Part of your routine, like home or work" selected={routine} onPress={() => put({ routine: !routine })} />
        </View>
      </>
    );
  }
  if (kind === "work") {
    const { medium, creators = "", year = "" } = facts as { medium?: WorkMedium; creators?: string; year?: string };
    return (
      <>
        <View style={styles.group}>
          <Text style={styles.label}>What it is</Text>
          <View style={styles.chips}>
            {WORK_MEDIA.map((one) => (
              <Chip key={one} label={WORK_MEDIUM_WORDS[one]} selected={medium === one} onPress={() => put({ medium: one })} />
            ))}
          </View>
        </View>
        <Field label="Who made it, with commas between" value={creators} onChangeText={(text) => put({ creators: text })} placeholder="The author, director or band" maxLength={500} />
        <Field label="Year" value={year} onChangeText={(text) => put({ year: text })} keyboardType="number-pad" maxLength={4} />
      </>
    );
  }
  const { cuisine = "" } = facts as DishData;
  return <Field label="Cuisine" value={cuisine} onChangeText={(text) => put({ cuisine: text })} placeholder="Japanese, barbecue" maxLength={100} />;
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.accent, borderWidth: 1.5, borderRadius: 16, padding: space.lg, gap: space.md },
    group: { gap: space.xs },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    actions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.lg },
    grow: { flex: 1, minWidth: 120 },
  });
}
