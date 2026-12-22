import { EXPORT_SOURCE, type ImportCandidate, type ImportConflict, type ImportReport } from "@clio/schema";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { formatDate, plural } from "@/lib/format";
import { calledBy, comesIn, cut, sourceName, staysPut } from "@/lib/importText";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Chip, TextLink } from "./ui";

/** How many of each to show before "Show all". */
const FIRST = 8;

/** What a file would bring in, what is unclear about it, and what is different in it since the last time. Nothing is saved yet. */
export function ImportLook(props: {
  report: ImportReport;
  /** What you said so far about names that are in the log already: a thing, or "new". */
  said: Record<string, string>;
  onSay: (id: string, what: string) => void;
  onImport: (decisions: Record<string, string>) => void;
  busy: boolean;
  problem: string | null;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const { report, said } = props;

  if (report.errors.length > 0) {
    return (
      <View style={styles.card} accessibilityLiveRegion="polite">
        <Text style={styles.heading}>This file cannot come in as it is</Text>
        <Some
          all={report.errors}
          theme={theme}
          draw={({ line, message }, index) => (
            <Text key={index} style={styles.text}>
              {line > 1 ? `Line ${line}: ${message}` : message}
            </Text>
          )}
        />
      </View>
    );
  }

  const answers = Object.fromEntries(report.candidates.flatMap(({ id, likely }) => (said[id] ?? likely ? [[id, said[id] ?? (likely as string)]] : [])));
  const open = report.candidates.filter(({ id }) => !(id in answers)).length;
  const lines = comesIn(report);
  // What is unclear goes first. The rest only needs a look.
  const questions = [...report.candidates.filter(({ likely }) => likely === null), ...report.candidates.filter(({ likely }) => likely !== null)];
  const undated = report.entries?.undated ?? 0;
  const [isOne, isExport] = [report.conflicts.length === 1, report.source === EXPORT_SOURCE];

  return (
    <>
      <View style={styles.card} accessibilityLiveRegion="polite">
        <Text style={styles.heading}>{lines.length > 0 ? "What would come in" : "Nothing new"}</Text>
        {lines.map((line) => (
          <Text key={line} style={styles.text}>
            {line}
          </Text>
        ))}
        {lines.length === 0 ? <Text style={styles.text}>All of it is in your log already.</Text> : null}
        {undated > 0 ? <Text style={styles.muted}>What has no date still counts as done. You can give it one later, if only the year.</Text> : null}
        {report.entries && report.entries.latest.length > 0 ? (
          <View style={styles.latest}>
            {report.inserted.entries > report.entries.latest.length ? <Text style={styles.label}>The latest of them</Text> : null}
            {report.entries.latest.map(({ date, title }, index) => (
              <Text key={index} style={styles.muted}>
                {formatDate(date)}
                {title ? `: ${title}` : ""}
              </Text>
            ))}
          </View>
        ) : null}
        {report.settled.map(({ name, is }) => (
          <Text key={name} style={styles.muted}>
            “{name}” is {is}, as you said before.
          </Text>
        ))}
        {staysPut(report).map((line) => (
          <Text key={line} style={styles.muted}>
            {line}
          </Text>
        ))}
      </View>

      {questions.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.heading}>In your log already?</Text>
          <Text style={styles.muted}>
            {questions.length === 1
              ? "This has the name of something you have. Say if it is the same, so that it is not there twice."
              : `These ${questions.length} have the name of something you have. Say which are the same, so that nothing is there twice.`}
          </Text>
          <Some all={questions} theme={theme} draw={(one) => <Namesake key={one.id} candidate={one} answer={answers[one.id] ?? null} onSay={(what) => props.onSay(one.id, what)} theme={theme} />} />
        </View>
      ) : null}

      {report.conflicts.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.heading}>{isExport ? "Different in your log now" : "Different since the last import"}</Text>
          <Text style={styles.muted}>
            {isExport
              ? `${plural(report.conflicts.length, "record is", "records are")} not the same in this file as in your log: first what your log says, then the file. Your log keeps what it has. If the file is right, change it there by hand.`
              : `${plural(report.conflicts.length, "record is", "records are")} not the same as when ${isOne ? "it" : "they"} came in from ${sourceName(report.source, true)} before. Your log keeps what it has. If the new version is right, change it there by hand.`}
          </Text>
          <Some all={report.conflicts} theme={theme} draw={(one, index) => <Changed key={index} conflict={one} theme={theme} />} />
        </View>
      ) : null}

      {lines.length > 0 ? (
        <>
          <BigButton label="Import" onPress={() => props.onImport(answers)} busy={props.busy} disabled={open > 0} />
          {open > 0 ? <Text style={styles.muted}>{open === 1 ? "One name above still needs an answer." : `${open} names above still need an answer.`}</Text> : null}
        </>
      ) : null}
      {props.problem ? <Text style={styles.problem}>{props.problem}</Text> : null}
    </>
  );
}

/** A name that is in the log already, with what it most likely is picked. */
function Namesake({ candidate: { name, hint, existing }, answer, onSay, theme }: { candidate: ImportCandidate; answer: string | null; onSay: (what: string) => void; theme: Theme }) {
  const styles = makeStyles(theme);
  const called = (one: { name: string; hint: string | null }) => (one.hint ? `${one.name} (${one.hint})` : one.name);
  return (
    <View style={styles.question}>
      <Text style={styles.name}>{called({ name, hint })}</Text>
      <View style={styles.chips}>
        {existing.map((one) => (
          <Chip key={one.id} label={`The same as ${called(one)}`} selected={answer === one.id} onPress={() => onSay(one.id)} accessibilityLabel={`${name} is the same as ${called(one)}`} />
        ))}
        <Chip label="A different one" selected={answer === "new"} onPress={() => onSay("new")} accessibilityLabel={`${name} is a different one`} />
      </View>
    </View>
  );
}

function Changed({ conflict: { name, changes }, theme }: { conflict: ImportConflict; theme: Theme }) {
  const styles = makeStyles(theme);
  return (
    <View style={styles.change}>
      <Text style={styles.name}>{calledBy(name)}</Text>
      {changes.map(({ what, was, is }) => (
        <Text key={what} style={styles.muted}>
          {what}: {cut(was ?? "nothing")} → {cut(is ?? "nothing")}
        </Text>
      ))}
    </View>
  );
}

/** The first few of many, and the rest when asked for. */
function Some<T>({ all, draw, theme }: { all: readonly T[]; draw: (one: T, index: number) => React.ReactNode; theme: Theme }) {
  const styles = makeStyles(theme);
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.some}>
      {(open ? all : all.slice(0, FIRST)).map(draw)}
      {!open && all.length > FIRST ? <TextLink label={`Show all ${all.length}`} onPress={() => setOpen(true)} /> : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    label: { color: theme.muted, fontSize: 13, fontWeight: "600" },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    latest: { gap: 2, marginVertical: space.xs },
    some: { gap: space.md, marginTop: space.xs },
    question: { gap: space.sm },
    change: { gap: 2 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  });
}
