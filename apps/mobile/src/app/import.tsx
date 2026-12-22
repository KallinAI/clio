import type { ImportBatchDTO, ImportFormat, ImportReport, ImportUndoneDTO } from "@clio/schema";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Stack, useRouter } from "expo-router";
import * as Crypto from "expo-crypto";
import { useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { ImportLook } from "@/components/ImportLook";
import { TextLink } from "@/components/ui";
import { api } from "@/lib/api";
import { dateOf, formatDate } from "@/lib/format";
import { comesIn, counts, importName, sourceName } from "@/lib/importText";
import { canPickFile, pickFile, type PickedFile } from "@/lib/pickFile";
import { MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useHasBack } from "@/lib/useHasBack";

const GOODREADS_PAGE = "https://www.goodreads.com/review/import";
const ACCEPTS: Record<ImportFormat, string> = { goodreads: ".csv,text/csv", clio: ".jsonl,.ndjson,.txt" };

interface Picked {
  /** The import's own id, so that sending it twice brings it in once. */
  id: string;
  format: ImportFormat;
  file: PickedFile;
}

/** Bringing in old records from a file: look first, answer what is unclear, then import. Any of it can be undone. */
export default function ImportScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const router = useRouter();
  const hasBack = useHasBack();
  const client = useQueryClient();
  const [picked, setPicked] = useState<Picked | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** What you said about names that are in the log already. */
  const [said, setSaid] = useState<Record<string, string>>({});
  const [done, setDone] = useState<ImportReport | null>(null);

  const sent = picked && { format: picked.format, filename: picked.file.name, text: picked.file.text };
  const look = useQuery({
    queryKey: ["import", picked?.id, said],
    queryFn: () => (sent ? api.lookAtImport({ ...sent, decisions: said }) : Promise.reject(new Error("Pick a file first."))),
    enabled: picked !== null && done === null,
    placeholderData: (before, query) => (query?.queryKey[1] === picked?.id ? keepPreviousData(before) : undefined),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
  const bring = useMutation({
    mutationFn: ({ id, decisions }: { id: string; decisions: Record<string, string> }) => (sent ? api.importFile(id, { ...sent, decisions }) : Promise.reject(new Error("Pick a file first."))),
    onSuccess: (report, { decisions }) => {
      if (report.ok) {
        setDone(report);
        // Nearly everything on every page may be different now.
        void client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== "import" });
      } else {
        // Something got into the log in the meantime, and there is a question about it now.
        setSaid(decisions);
        client.setQueryData(["import", picked?.id, decisions], report);
      }
    },
  });

  async function pick(format: ImportFormat) {
    setProblem(null);
    try {
      const file = await pickFile(ACCEPTS[format]);
      if (!file) return;
      bring.reset();
      setSaid({});
      setDone(null);
      setPicked({ id: Crypto.randomUUID(), format, file });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That file could not be read. Pick it again.");
    }
  }
  function startOver() {
    bring.reset();
    setPicked(null);
    setDone(null);
    setProblem(null);
  }

  const report = look.data;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Stack.Screen options={{ title: "Import" }} />
      {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}

      {picked === null ? (
        <>
          <Text style={styles.muted}>Bring in what you kept somewhere else. You see what would come in before anything is saved, and an import can be undone.</Text>
          {canPickFile ? (
            <>
              <View style={styles.card}>
                <Text style={styles.heading}>Goodreads</Text>
                <Text style={styles.text}>Your books, when you read them and what you thought of them, and your shelves as lists.</Text>
                <View style={styles.steps}>
                  <Text style={styles.text}>
                    1. On a computer, open{" "}
                    <Link href={GOODREADS_PAGE} target="_blank" style={styles.link}>
                      Goodreads' import and export page
                    </Link>
                    . It is also under My Books, in the Tools at the side.
                  </Text>
                  <Text style={styles.text}>2. Press Export Library. After a while a link to your export appears. Download it.</Text>
                  <Text style={styles.text}>3. Pick that file here.</Text>
                </View>
                <BigButton label="Pick the Goodreads file" onPress={() => void pick("goodreads")} />
              </View>
              <View style={styles.card}>
                <Text style={styles.heading}>A file in Clio's own format</Text>
                <Text style={styles.text}>People, places, entries and lists from anywhere else, one record on each line. The project's PLAN.md describes it.</Text>
                <BigButton label="Pick a file" onPress={() => void pick("clio")} quiet />
              </View>
            </>
          ) : (
            <Text style={styles.text}>Files are picked on a computer. Open Clio in a browser there, and this page will ask you for one.</Text>
          )}
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
        </>
      ) : done ? (
        <Done report={done} onAnother={startOver} theme={theme} />
      ) : (
        <>
          <View style={styles.row}>
            <Text style={[styles.muted, styles.grow]}>{picked.file.name}</Text>
            <TextLink label="Pick another file" onPress={startOver} disabled={bring.isPending} />
          </View>
          {look.isPending ? <ActivityIndicator color={theme.muted} accessibilityLabel="Looking through the file" /> : null}
          {look.error ? (
            <View style={styles.card}>
              <Text style={styles.problem}>{look.error.message}</Text>
              <TextLink label="Try again" onPress={() => void look.refetch()} />
            </View>
          ) : null}
          {report ? (
            <ImportLook
              report={report}
              said={said}
              onSay={(id, what) => setSaid({ ...said, [id]: what })}
              onImport={(decisions) => bring.mutate({ id: picked.id, decisions })}
              busy={bring.isPending}
              problem={bring.error?.message ?? null}
            />
          ) : null}
        </>
      )}

      <Imported theme={theme} />
    </ScrollView>
  );
}

function Done({ report, onAnother, theme }: { report: ImportReport; onAnother: () => void; theme: Theme }) {
  const styles = makeStyles(theme);
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Text style={styles.heading}>It's in</Text>
      {comesIn(report).map((line) => (
        <Text key={line} style={styles.text}>
          {line}
        </Text>
      ))}
      <View style={styles.actions}>
        <Link href="/log" style={styles.link}>
          Your log ›
        </Link>
        <Link href="/lists" style={styles.link}>
          Your lists ›
        </Link>
        <TextLink label="Import something else" onPress={onAnother} />
      </View>
    </View>
  );
}

/** The imports there were, each to be undone. */
function Imported({ theme }: { theme: Theme }) {
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const imports = useQuery({ queryKey: ["imports"], queryFn: api.imports });
  /** The import you are being asked about. */
  const [asking, setAsking] = useState<string | null>(null);
  const [undone, setUndone] = useState<ImportUndoneDTO | null>(null);
  const undo = useMutation({
    mutationFn: api.undoImport,
    onSuccess: (result) => {
      setUndone(result);
      setAsking(null);
      client.setQueryData(["imports"], result.imports);
      void client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== "imports" });
    },
  });

  if (!undone && !imports.error && !imports.data?.length) return null;
  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Imports so far</Text>
      {imports.error ? <Text style={styles.problem}>{imports.error.message}</Text> : null}
      {undone ? <Undone undone={undone} theme={theme} /> : null}
      {imports.data?.map((one) => (
        <View key={one.id} style={styles.card}>
          <View style={styles.row}>
            <View style={styles.grow}>
              <Text style={styles.name}>{sourceName(one.source)}</Text>
              {one.filename ? <Text style={styles.muted}>{one.filename}</Text> : null}
              <Text style={styles.muted}>{about(one)}</Text>
            </View>
            {asking === one.id ? null : (
              <TextLink
                label={one.undoneAt ? "Undo the rest" : "Undo"}
                danger
                onPress={() => {
                  setUndone(null);
                  undo.reset();
                  setAsking(one.id);
                }}
                accessibilityLabel={`Undo the import of ${importName(one)}`}
              />
            )}
          </View>
          {asking === one.id ? (
            <View style={styles.question}>
              <Text style={styles.text}>Take out what this import brought in? What you changed or used since stays.</Text>
              <View style={styles.actions}>
                <TextLink label="Yes, undo it" danger onPress={() => undo.mutate(one.id)} disabled={undo.isPending} />
                <TextLink label="Keep it" onPress={() => setAsking(null)} disabled={undo.isPending} />
              </View>
              {undo.error ? <Text style={styles.problem}>{undo.error.message}</Text> : null}
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const about = (one: ImportBatchDTO) =>
  `${formatDate(dateOf(one.createdAt))}: ${counts(one.inserted)}${one.undoneAt ? `. Undone ${formatDate(dateOf(one.undoneAt))}, except for what you changed or used.` : ""}`;

/** How many of what stayed are named. */
const NAMED = 12;

function Undone({ undone: { removed, kept }, theme }: { undone: ImportUndoneDTO; theme: Theme }) {
  const styles = makeStyles(theme);
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Text style={styles.text}>Taken out: {counts(removed)}.</Text>
      {kept.length > 0 ? (
        <Text style={styles.muted}>
          {kept.length} stayed, because you changed or used {kept.length === 1 ? "it" : "them"} since: {kept.slice(0, NAMED).map(({ name }) => name).join(", ")}
          {kept.length > NAMED ? ` and ${kept.length - NAMED} more` : ""}.
        </Text>
      ) : null}
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    content: { width: "100%", maxWidth: MAX_WIDTH, alignSelf: "center", padding: space.lg, gap: space.lg },
    section: { gap: space.sm },
    card: { backgroundColor: theme.surface, borderColor: theme.border, borderWidth: 1, borderRadius: 16, padding: space.lg, gap: space.md },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    name: { color: theme.text, fontSize: 16, fontWeight: "600" },
    text: { color: theme.text, fontSize: 15, lineHeight: 22 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21 },
    link: { color: theme.accent, fontSize: 15, fontWeight: "600" },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    steps: { gap: space.sm },
    question: { backgroundColor: theme.background, borderRadius: 12, padding: space.md, gap: space.sm },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
    actions: { flexDirection: "row", gap: space.xl, flexWrap: "wrap" },
    grow: { flex: 1 },
  });
}
