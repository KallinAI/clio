import { asSort, isDeed, type ListDTO, type PastedItem, type PastedList, type PastedSort, takeDate } from "@clio/schema";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { norm } from "@/lib/draftThing";
import { formatBirthday, formatDate, plural, readBirthday } from "@/lib/format";
import { aboutLine, fittingLists, type ReviewedList, sameSort, sortLabel, SORTS, usesOf, usualName, whatBecomes } from "@/lib/pasted";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, Field, TextLink } from "./ui";

/** How many lines to show before "Show all". */
const FIRST = 12;

/** What was read out of a pasted note, to look over and put right. Nothing is saved yet. */
export function PastedLists(props: { lists: ReviewedList[]; mine: ListDTO[]; onChange: (lists: ReviewedList[]) => void }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const change = (at: number, list: ReviewedList) => props.onChange(props.lists.map((one, index) => (index === at ? list : one)));
  return (
    <View style={styles.all}>
      {props.lists.map((list, at) =>
        list.skip ? (
          <View key={list.line} style={styles.skipped}>
            <Text style={[styles.muted, styles.grow]}>“{list.heading || "The list without a name"}” is left out.</Text>
            <TextLink label="Put it back" onPress={() => change(at, { ...list, skip: false })} accessibilityLabel={`Put ${list.heading} back`} />
          </View>
        ) : (
          <OneList key={list.line} list={list} mine={props.mine} onChange={(one) => change(at, one)} theme={theme} />
        ),
      )}
    </View>
  );
}

function OneList({ list, mine, onChange, theme }: { list: ReviewedList; mine: ListDTO[]; onChange: (list: ReviewedList) => void; theme: Theme }) {
  const styles = makeStyles(theme);
  /** What is being typed. It counts once you leave the box. */
  const [name, setName] = useState<string | null>(null);
  const [when, setWhen] = useState<string | null>(null);
  const [sorting, setSorting] = useState(false);
  const [open, setOpen] = useState(false);
  const { sort, use } = list;
  const taken = list.items.filter(({ out }) => !out);
  const out = list.items.filter((item) => item.out);
  const isList = use !== "did" && use !== "log";
  const sorts = SORTS.some((one) => sameSort(one.sort, sort)) || !sort ? SORTS : [{ label: sortLabel(sort), sort }, ...SORTS];
  const fitting = isList ? fittingLists(list, mine).filter((one) => norm(one.name) !== norm(list.name)) : [];
  const isMine = mine.some((one) => norm(one.name) === norm(list.name));

  /** Reads the lines again for what they are now. A name nobody typed follows. */
  function reread(change: Partial<Pick<PastedList, "use" | "when">> & { sort?: PastedSort }) {
    const next = { ...list, ...change };
    const usual = !list.heading && list.name === usualName(list.sort, list.use);
    onChange({ ...next, ...asSort(next, next.sort), name: usual ? usualName(next.sort, next.use) : list.name });
  }
  function pickSort(picked: PastedSort) {
    setSorting(false);
    const uses = usesOf(picked);
    reread({ sort: picked, use: uses.some((one) => one.use === use) ? use : use === "did" ? "log" : "did" });
  }
  function saveWhen() {
    if (when === null) return;
    const day = takeDate(when);
    // What cannot be read stays in the box, with a word about it.
    if (when.trim() === "" || day?.rest === "") {
      reread({ when: day?.date ?? null });
      setWhen(null);
    }
  }
  const changeItem = (item: PastedItem) => onChange({ ...list, items: list.items.map((one) => (one.line === item.line && one.text === item.text ? item : one)) });

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={[styles.heading, styles.grow]}>{list.heading || "A list without a name"}</Text>
        <TextLink label="Leave it out" onPress={() => onChange({ ...list, skip: true })} accessibilityLabel={`Leave out ${list.heading || "the list without a name"}`} />
      </View>

      <View style={styles.group}>
        <Text style={styles.label}>{!sort ? "What are these?" : list.guessed ? "These are, going by the list before" : "These are"}</Text>
        <View style={styles.chips}>
          {sort && !sorting ? (
            <>
              <Chip label={sortLabel(sort)} selected onPress={() => setSorting(true)} accessibilityLabel={`${sortLabel(sort)}, change what these are`} />
              <TextLink label="Something else" onPress={() => setSorting(true)} />
            </>
          ) : (
            sorts.map((one) => <Chip key={one.label} label={one.label} selected={sameSort(one.sort, sort)} onPress={() => pickSort(one.sort)} />)
          )}
        </View>
        {sort ? (
          <View style={styles.chips}>
            {usesOf(sort).map((one) => (
              <Chip key={one.use} label={one.label} selected={one.use === use} onPress={() => reread({ use: one.use })} />
            ))}
          </View>
        ) : null}
        {sort && whatBecomes(list) ? <Text style={styles.note}>{whatBecomes(list)}</Text> : null}
      </View>

      {sort && use === "did" ? (
        <View style={styles.group}>
          <Field
            label="When, as far as you know (optional)"
            value={when ?? (list.when ? formatDate(list.when) : "")}
            onChangeText={setWhen}
            onBlur={saveWhen}
            onSubmitEditing={saveWhen}
            placeholder="2023, or May 2023"
          />
          {when !== null && when.trim() !== "" && takeDate(when)?.rest !== "" ? <Text style={styles.note}>Write a year, a month and year, or a date: 2023, May 2023, 5/12/2023.</Text> : null}
        </View>
      ) : null}
      {sort && isList ? (
        <View style={styles.group}>
          <Field
            label={isMine ? "Goes on your list" : "Makes a list called"}
            value={name ?? list.name}
            onChangeText={setName}
            onBlur={() => {
              if (name !== null) onChange({ ...list, name: name.trim() });
              setName(null);
            }}
            placeholder="A name for this list"
            maxLength={100}
          />
          {fitting.length > 0 ? (
            <View style={styles.chips}>
              <Text style={styles.note}>Or on one you have:</Text>
              {fitting.map((one) => (
                <Chip key={one.id} label={one.name} onPress={() => onChange({ ...list, name: one.name })} accessibilityLabel={`Put these on your list ${one.name}`} />
              ))}
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={styles.items}>
        {(open ? taken : taken.slice(0, FIRST)).map((item) => (
          <Line key={`${item.line} ${item.text}`} item={item} list={list} onChange={changeItem} theme={theme} />
        ))}
        {taken.length > FIRST && !open ? <TextLink label={`Show all ${taken.length}`} onPress={() => setOpen(true)} /> : null}
        {taken.length === 0 ? <Text style={styles.muted}>Nothing here looks like something for a list.</Text> : null}
      </View>

      {out.length > 0 ? (
        <View style={styles.group}>
          <Text style={styles.label}>{plural(out.length, "line stays out. It reads like a remark.", "lines stay out. They read like remarks.")}</Text>
          {out.map((item) => (
            <View key={`${item.line} ${item.text}`} style={styles.row}>
              <Text style={[styles.muted, styles.grow]}>{item.text}</Text>
              <TextLink label="Take it" onPress={() => changeItem({ ...item, out: false, name: item.name || item.text.slice(0, 200) })} accessibilityLabel={`Take “${item.text}” after all`} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** One line of a list: what it was taken for, and putting that right. */
function Line({ item, list, onChange, theme }: { item: PastedItem; list: ReviewedList; onChange: (item: PastedItem) => void; theme: Theme }) {
  const styles = makeStyles(theme);
  const [draft, setDraft] = useState<Draft | null>(null);
  const about = aboutLine(item, list);
  if (!draft) {
    return (
      <View style={styles.row}>
        <View style={styles.grow}>
          <Text style={styles.name}>{item.name}</Text>
          {about ? <Text style={styles.muted}>{about}</Text> : null}
        </View>
        <TextLink label="Change" onPress={() => setDraft(draftOf(item))} accessibilityLabel={`Change ${item.name}`} />
        <TextLink label="Leave out" onPress={() => onChange({ ...item, out: true })} accessibilityLabel={`Leave out ${item.name}`} />
      </View>
    );
  }

  const { kind, medium } = item.sort ?? list.sort ?? { kind: "work" };
  const set = (change: Partial<Draft>) => setDraft({ ...draft, ...change });
  const field = (label: string, key: keyof Draft, placeholder?: string) => <Field label={label} value={draft[key]} onChangeText={(text) => set({ [key]: text })} placeholder={placeholder} />;
  const problem = problemWith(draft);
  return (
    <View style={styles.editor}>
      <Text style={styles.note}>{item.text}</Text>
      {field("Name", "name")}
      {kind === "work" ? field(medium === "movie" || medium === "tv" ? "Made by" : "By", "by", "Several with a comma between them") : null}
      {kind === "place" ? field("City or neighborhood", "where") : null}
      {kind === "dish" ? field("Where it is from", "where") : null}
      {kind === "person" ? field("Birthday", "birthday", "March 14, or March 14, 1950") : null}
      {isDeed(list, item) ? field("When", "on", "2023, May 2023 or 5/12/2023") : null}
      <Field label="Note" value={draft.note} onChangeText={(note) => set({ note })} grow minHeight={48} />
      {field("Suggested by", "from")}
      {problem ? <Text style={styles.problem}>{problem}</Text> : null}
      <View style={styles.actions}>
        <TextLink
          label="Done"
          disabled={problem !== null}
          onPress={() => {
            onChange(withDraft(item, draft));
            setDraft(null);
          }}
        />
        <TextLink label="Cancel" onPress={() => setDraft(null)} />
      </View>
    </View>
  );
}

interface Draft {
  name: string;
  by: string;
  where: string;
  birthday: string;
  on: string;
  note: string;
  from: string;
}
const draftOf = (item: PastedItem): Draft => ({
  name: item.name,
  by: item.by.join(", "),
  where: item.where ?? "",
  birthday: item.birthday ? formatBirthday(item.birthday) : "",
  on: item.on ? formatDate(item.on) : "",
  note: item.note ?? "",
  from: item.from ?? "",
});
function problemWith({ name, birthday, on }: Draft): string | null {
  if (name.trim() === "") return "It needs a name.";
  if (birthday.trim() && !readBirthday(birthday)) return "Write the birthday like March 14, or March 14, 1950.";
  return on.trim() && takeDate(on)?.rest !== "" ? "Write when like 2023, May 2023 or 5/12/2023." : null;
}
const withDraft = (item: PastedItem, draft: Draft): PastedItem => ({
  ...item,
  // From here on it is what you say it is.
  settled: true,
  name: draft.name.trim().slice(0, 200),
  by: draft.by.split(",").map((one) => one.trim()).filter(Boolean),
  where: draft.where.trim() || null,
  birthday: draft.birthday.trim() ? readBirthday(draft.birthday) : null,
  on: draft.on.trim() ? (takeDate(draft.on)?.date ?? null) : null,
  note: draft.note.trim() || null,
  from: draft.from.trim() || null,
});

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    all: { gap: space.lg },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.lg },
    skipped: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    note: { color: theme.muted, fontSize: 14, lineHeight: 20 },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    group: { gap: space.sm },
    items: { gap: space.md },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.lg },
    chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
    actions: { flexDirection: "row", gap: space.xl },
    editor: { backgroundColor: theme.background, borderRadius: 12, padding: space.md, gap: space.md },
    grow: { flex: 1 },
  });
}
