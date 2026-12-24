import { type DatedNote, type ImportBatchDTO, type ImportFormat, type ImportReport, type ImportRequest, type ImportUndoneDTO, inYear, pastedFile, PHOTOS_SOURCE, readPasted, readTimeline, splitDated, type Timeline, TIMELINE_SOURCE } from "@forget-me-not/schema";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Stack, useRouter } from "expo-router";
import * as Crypto from "expo-crypto";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { DatedNotes, WhichYear } from "@/components/DatedNotes";
import { ImportLook } from "@/components/ImportLook";
import type { Turned } from "@/components/Offers";
import { PastedLists } from "@/components/PastedLists";
import { choicesOf, PhotoHistory, PhotosCard } from "@/components/PhotoHistory";
import { type SpotNames, TimelineCard, timelineChoicesOf, TimelineFound } from "@/components/TimelineFound";
import { TripsFound } from "@/components/TripsFound";
import { Field, TextLink } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { dateOf, formatDate, today } from "@/lib/format";
import { calledBy, comesIn, counts, importName, sourceName } from "@/lib/importText";
import { daysName, entriesOf, hasYear, plainly, type ReviewedNote, toReview, withEntries } from "@/lib/oldNotes";
import { firstLook, pastedName, type ReviewedList } from "@/lib/pasted";
import { canPickFile, download, pickFile, type PickedFile, pickTimeline } from "@/lib/pickFile";
import { heading, MAX_WIDTH, space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useHasBack } from "@/lib/useHasBack";

const GOODREADS_PAGE = "https://www.goodreads.com/review/import";
const ACCEPTS: Record<ImportFormat, string> = { goodreads: ".csv,text/csv", clio: ".zip,.jsonl,.ndjson,.txt" };

interface Picked {
  /** The import's own id, so that sending it twice brings it in once. */
  id: string;
  format: ImportFormat;
  file: PickedFile;
}
/** A pasted note, as the lists and the days that were read out of it and what you put right about them. */
interface Pasted {
  id: string;
  lists: ReviewedList[];
  /** Days whose year is still to be asked for. */
  undated: DatedNote[];
  notes: ReviewedNote[];
}

/** Your years of photos, and what you want from them. */
interface FromPhotos {
  id: string;
  /** The year to start with. Null for the one the server thinks best. */
  from: number | null;
  turned: Turned;
}

/** Your Timeline as it was read here, and what you want from it. */
interface FromTimeline extends FromPhotos {
  name: string;
  its: Timeline;
  names: SpotNames;
}

/** All of it as it is now, as a file. Null as long as something is not clear yet. */
function fileOf({ id, lists, undated, notes }: Pasted): Picked | null {
  const taken = lists.filter(({ skip }) => !skip);
  const isClear = undated.length === 0 && notes.every(({ state }) => state !== "waiting") && taken.every(({ sort, use, name }) => sort && (use === "did" || use === "log" || name));
  const days = entriesOf(notes);
  if (!isClear || (taken.length === 0 && days.length === 0)) return null;
  return { id, format: "clio", file: { name: pastedName(lists, daysName(notes)), text: pastedFile(taken, days) } };
}

/** How often to look how far reading the photos is. */
const PROGRESS_MS = 1000;

/** How long what was read out of a note is kept, for when you go back to the note and read it again. */
const HOUR_MS = 3_600_000;

/**
 * Bringing in old records, from a file, a pasted note, your photos or your
 * Timeline: look first, answer what is unclear, then import. Any of it can be
 * undone. And the way out: everything in the log as one file.
 */
export default function ImportScreen() {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage();
  const router = useRouter();
  const hasBack = useHasBack();
  const client = useQueryClient();
  const page = useRef<ComponentRef<typeof ScrollView>>(null);
  const [fromFile, setFromFile] = useState<Picked | null>(null);
  const [note, setNote] = useState("");
  const [pasted, setPasted] = useState<Pasted | null>(null);
  const [photos, setPhotos] = useState<FromPhotos | null>(null);
  const [timeline, setTimeline] = useState<FromTimeline | null>(null);
  /** While a large file is being read on this page. */
  const [opening, setOpening] = useState(false);
  /** The run that is reading days right now. Another one, or none, and it stops. */
  const run = useRef<object | null>(null);
  const [reading, setReading] = useState(false);
  const [stuck, setStuck] = useState<string | null>(null);
  /** Set when nothing on this server can read them. */
  const [unread, setUnread] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** What you said about names and entries that may be in the log already. */
  const [said, setSaid] = useState<Record<string, string>>({});
  const [done, setDone] = useState<ImportReport | null>(null);

  // Nothing can be put on a list that fills itself.
  const mine = useQuery({ queryKey: ["log", "lists"], queryFn: api.lists, enabled: canPickFile, select: (lists) => lists.filter(({ tag }) => tag === null) });
  const connections = useQuery({ queryKey: ["connections"], queryFn: api.connections, enabled: canPickFile });
  const from = photos?.from ?? null;
  const history = useQuery({
    queryKey: ["import", "photos", from],
    queryFn: () => api.photoHistory(from),
    enabled: photos !== null && done === null,
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data?.state === "reading" ? PROGRESS_MS : false),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
  const readPhotos = useMutation({
    mutationFn: (again: boolean) => api.readPhotos(again),
    onSuccess: (state) => {
      client.removeQueries({ queryKey: ["import", "photos"], type: "inactive" });
      setPhotos((now) => now && { ...now, from: null });
      client.setQueryData(["import", "photos", null], state);
    },
  });
  const choices = photos && history.data?.found ? choicesOf(history.data.found, photos.turned) : null;
  const visits = useQuery({
    queryKey: ["import", "timeline", timeline?.id, timeline?.from ?? null],
    queryFn: () => (timeline ? api.timeline(timeline.its, timeline.from) : Promise.reject(new Error("Pick a file first."))),
    enabled: timeline !== null && done === null,
    placeholderData: (before, query) => (query?.queryKey[2] === timeline?.id ? keepPreviousData(before) : undefined),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
  });
  const chosen = timeline && visits.data ? timelineChoicesOf(visits.data, timeline.turned, timeline.names) : null;

  const picked = pasted ? fileOf(pasted) : fromFile;
  const sent: ImportRequest | null = photos
    ? choices && { format: PHOTOS_SOURCE, choices }
    : timeline
      ? chosen && { format: TIMELINE_SOURCE, filename: timeline.name, timeline: timeline.its, choices: chosen }
      : picked && { format: picked.format, filename: picked.file.name || undefined, text: picked.file.text };
  const id = photos?.id ?? timeline?.id ?? picked?.id ?? "";
  // What you put right in a pasted note or pick from your photos or Timeline changes what comes in. A file stays as it is, and can be large.
  const version = photos ? choices : timeline ? chosen : pasted && (picked?.file.text ?? null);
  const look = useQuery({
    queryKey: ["import", id, said, version],
    queryFn: () => (sent ? api.lookAtImport({ ...sent, decisions: said }) : Promise.reject(new Error("Pick a file first."))),
    enabled: sent !== null && done === null,
    placeholderData: (before, query) => (query?.queryKey[1] === id ? keepPreviousData(before) : undefined),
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
        client.setQueryData(["import", id, decisions, version], report);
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
      setFromFile({ id: Crypto.randomUUID(), format, file });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That file could not be read. Pick it again.");
    }
  }
  async function pickFromTimeline() {
    setProblem(null);
    try {
      const files = await pickTimeline(() => setOpening(true));
      if (!files) return;
      const read = readTimeline(files.texts);
      if ("problem" in read) throw new Error(read.problem);
      bring.reset();
      setSaid({});
      setDone(null);
      setTimeline({ id: Crypto.randomUUID(), name: files.name.slice(0, 200), its: read.timeline, from: null, turned: {}, names: {} });
      page.current?.scrollTo({ y: 0, animated: false });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "That file could not be read. Pick it again.");
    } finally {
      setOpening(false);
    }
  }
  useEffect(
    () => () => {
      run.current = null;
    },
    [],
  );

  const changeNotes = (id: string, change: (notes: ReviewedNote[]) => ReviewedNote[]) => setPasted((now) => (now?.id === id ? { ...now, notes: change(now.notes) } : now));
  function stopReading() {
    run.current = null;
    setReading(false);
  }
  /** Has the days read one after the other, except for the ones that came in before. */
  async function readDays(id: string, notes: readonly ReviewedNote[]) {
    const mine = {};
    run.current = mine;
    const goesOn = () => run.current === mine;
    setReading(true);
    setStuck(null);
    try {
      const { known } = await api.knownNotes(notes.map(({ key }) => key));
      if (!goesOn()) return;
      changeNotes(id, (all) => all.map((one) => (one.state === "waiting" && known.includes(one.key) ? { ...one, state: "known" } : one)));
      for (const { key, date, text, state } of notes) {
        if (state !== "waiting" || known.includes(key)) continue;
        const { entries } = await client.fetchQuery({ queryKey: ["import", "note", key], queryFn: () => api.readOldNote({ date, text }), staleTime: Number.POSITIVE_INFINITY, gcTime: HOUR_MS, retry: false });
        if (!goesOn()) return;
        changeNotes(id, (all) => all.map((one) => (one.key === key && one.state === "waiting" ? withEntries(one, entries, "read") : one)));
      }
    } catch (error) {
      if (!goesOn()) return;
      if (error instanceof ApiError && error.status === 409) {
        setUnread(error.message);
        changeNotes(id, (all) => all.map((one) => (one.state === "waiting" ? plainly(one) : one)));
      } else setStuck(error instanceof Error ? error.message : "That did not work.");
    }
    stopReading();
  }

  function read() {
    const { dated, rest } = splitDated(note);
    const lists = readPasted(rest);
    const isEmpty = ({ items }: { items: readonly { out: boolean }[] }) => items.every(({ out }) => out);
    if (dated.length === 0 && lists.every(isEmpty)) {
      setProblem("There is no list and no date in this text. Put each book, film or place on a line of its own, and the date in front of what happened.");
      return;
    }
    bring.reset();
    setProblem(null);
    setSaid({});
    setUnread(null);
    const isClear = dated.every(hasYear);
    const next: Pasted = {
      id: Crypto.randomUUID(),
      // Between days, a few lines without a date are most likely titles and remarks.
      lists: lists.map((list) => ({ ...firstLook(list, mine.data ?? []), skip: dated.length > 0 && isEmpty(list) })),
      undated: isClear ? [] : dated,
      notes: isClear ? toReview(dated, []) : [],
    };
    setPasted(next);
    if (next.notes.length > 0) void readDays(next.id, next.notes);
    // The button is under a long note, and what was read begins at the top.
    page.current?.scrollTo({ y: 0, animated: false });
  }
  function lookAtPhotos() {
    bring.reset();
    setProblem(null);
    setSaid({});
    setDone(null);
    setPhotos({ id: Crypto.randomUUID(), from: null, turned: {} });
    readPhotos.mutate(false);
    page.current?.scrollTo({ y: 0, animated: false });
  }
  function startOver() {
    stopReading();
    bring.reset();
    setFromFile(null);
    setPasted(null);
    setPhotos(null);
    setTimeline(null);
    setDone(null);
    setProblem(null);
  }

  const report = look.data;
  return (
    <ScrollView ref={page} style={styles.screen} contentContainerStyle={[styles.content, end]} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: "Import and export" }} />
      {hasBack ? null : <TextLink label="Start page" onPress={() => router.replace("/")} />}

      {picked === null && pasted === null && photos === null && timeline === null ? (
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
                <Text style={styles.heading}>Your notes</Text>
                <Text style={styles.text}>
                  Paste a note as it is. Lists: books to read, favorite restaurants, films you saw, with one thing on each line and each list under its heading. Days: what happened, with the date in front, behind or above it.
                  Who, where and what are worked out for you, and which tags they get. Both can be in one note.
                </Text>
                <Field
                  label="Your note"
                  value={note}
                  onChangeText={setNote}
                  grow
                  minHeight={160}
                  placeholder={"Restaurants to try\n- Kasama (get the longanisa)\n- Avec, West Loop\n\n5/12/19 - dinner w/ Sam at Joe's, short rib was amazing\n6/2/19 - called Grandma"}
                />
                <BigButton label="Read it" onPress={read} disabled={note.trim() === "" || mine.isPending} />
              </View>
              {connections.data?.immich.available ? <PhotosCard isConnected={connections.data.immich.connected} onStart={lookAtPhotos} /> : null}
              <TimelineCard onPick={() => void pickFromTimeline()} isReading={opening} />
              <View style={styles.card}>
                <Text style={styles.heading}>A Forget Me Not export, or a file like it</Text>
                <Text style={styles.text}>What you downloaded below, to bring back what is gone from your log. Or records from anywhere else, one on each line. The project's PLAN.md describes the format.</Text>
                <BigButton label="Pick a file" onPress={() => void pick("clio")} quiet />
              </View>
              <TakeAlong theme={theme} />
            </>
          ) : (
            <Text style={styles.text}>Files are picked in a browser. Open Forget Me Not in one, on a computer or on this phone, and this page will ask you for them.</Text>
          )}
          {problem ? <Text style={styles.problem}>{problem}</Text> : null}
        </>
      ) : done ? (
        <>
          <Done
            report={done}
            ofPhotos={photos !== null}
            onAnother={() => {
              setNote("");
              startOver();
            }}
            theme={theme}
          />
          <TripsFound />
        </>
      ) : (
        <>
          <View style={styles.row}>
            <Text style={[styles.muted, styles.grow]}>
              {photos
                ? "Pick who and what counts. The rest stays in Immich, and can come in another time."
                : timeline
                  ? "Pick what counts. The rest stays in the file, and can come in another time."
                  : !pasted
                  ? picked?.file.name
                  : reading
                    ? "Your note is being read. You can put things right already."
                    : "This is how your note was read. Put right what is not, then import it below."}
            </Text>
            <TextLink label={photos || timeline ? "Back" : pasted ? "Back to the note" : "Pick another file"} onPress={startOver} disabled={bring.isPending} />
          </View>
          {photos ? (
            <PhotoHistory
              history={readPhotos.isPending ? undefined : history.data}
              problem={readPhotos.error?.message ?? history.error?.message ?? null}
              turned={photos.turned}
              onTurn={(change) => setPhotos({ ...photos, turned: { ...photos.turned, ...change } })}
              onFrom={(year) => setPhotos({ ...photos, from: year })}
              onRead={(again) => readPhotos.mutate(again)}
            />
          ) : null}
          {timeline ? (
            <TimelineFound
              found={visits.data}
              problem={visits.error?.message ?? null}
              onAgain={() => void visits.refetch()}
              turned={timeline.turned}
              onTurn={(change) => setTimeline({ ...timeline, turned: { ...timeline.turned, ...change } })}
              onFrom={(year) => setTimeline({ ...timeline, from: year })}
              names={timeline.names}
              onName={(spot, name) => setTimeline({ ...timeline, names: { ...timeline.names, [spot]: name } })}
            />
          ) : null}
          {(photos && history.data?.found && !choices) || (timeline && visits.data && !chosen) ? <Text style={styles.text}>Nothing is picked, so there is nothing to import.</Text> : null}
          {pasted && pasted.lists.length > 0 ? <PastedLists lists={pasted.lists} mine={mine.data ?? []} onChange={(lists) => setPasted((now) => now && { ...now, lists })} /> : null}
          {pasted?.undated[0] ? (
            <WhichYear
              first={pasted.undated[0].date}
              count={pasted.undated.length}
              onYear={(year) => {
                const notes = toReview(inYear(pasted.undated, year), []);
                setPasted({ ...pasted, undated: [], notes });
                void readDays(pasted.id, notes);
              }}
            />
          ) : null}
          {pasted && pasted.notes.length > 0 ? (
            <DatedNotes
              notes={pasted.notes}
              onChange={(change) => changeNotes(pasted.id, change)}
              reading={reading}
              onRead={() => void readDays(pasted.id, pasted.notes)}
              onStop={stopReading}
              problem={stuck}
              unread={unread}
            />
          ) : null}
          {pasted && !picked && !reading ? <Text style={styles.text}>{unclear(pasted)}</Text> : null}
          {sent && look.isPending ? <ActivityIndicator color={theme.muted} accessibilityLabel="Looking through the file" /> : null}
          {look.error ? (
            <View style={styles.card}>
              <Text style={styles.problem}>{look.error.message}</Text>
              {/* The server keeps the photos it read only for a while, and may have to read them again. */}
              <TextLink label="Try again" onPress={() => (photos ? readPhotos.mutate(false) : void look.refetch())} />
            </View>
          ) : null}
          {sent && report ? (
            <ImportLook
              report={report}
              said={said}
              onSay={(what) => setSaid({ ...said, ...what })}
              onImport={(decisions) => bring.mutate({ id, decisions })}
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

/** What is still missing before a pasted note can come in. */
function unclear({ lists, undated, notes }: Pasted): string {
  if (undated.length > 0) return "";
  if (notes.some(({ state }) => state === "waiting")) return "Have the rest read, or take it the way it is written.";
  const taken = lists.filter(({ skip }) => !skip);
  const unsaid = taken.find(({ sort }) => !sort);
  if (taken.length === 0) return notes.some(({ state }) => state === "known") ? "There is nothing new to import." : "All of it is left out, so there is nothing to import.";
  return unsaid ? `Say what is on “${unsaid.heading || "the list without a name"}”, or leave it out.` : "Give each list a name.";
}

function Done({ report, ofPhotos, onAnother, theme }: { report: ImportReport; ofPhotos: boolean; onAnother: () => void; theme: Theme }) {
  const styles = makeStyles(theme);
  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <Text style={styles.heading}>It's in</Text>
      {comesIn(report).map((line) => (
        <Text key={line} style={styles.text}>
          {line}
        </Text>
      ))}
      {ofPhotos ? (
        <>
          <Text style={styles.text}>Photos do not say what happened. You can, a day at a time: the album or trip comes up, you write a few words, and they become that day's entry.</Text>
          <Link href="/photos" style={styles.link}>
            Write about your old photos ›
          </Link>
        </>
      ) : null}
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

/** The whole log as one file to keep. */
function TakeAlong({ theme }: { theme: Theme }) {
  const styles = makeStyles(theme);
  const [asked, setAsked] = useState(false);
  return (
    <View style={styles.card}>
      <Text style={styles.heading}>Take it with you</Text>
      <Text style={styles.text}>
        Everything in your log as one file to keep: your entries, people, places and lists, what you told about your days, and your quick notes with their photos and recordings. Photos that are in Immich stay there. The file can be read
        without Forget Me Not, and picked above to bring things back.
      </Text>
      <BigButton
        label="Download everything"
        onPress={() => {
          setAsked(true);
          download(api.exportUrl(today()));
        }}
        quiet
      />
      {asked ? <Text style={styles.muted}>It is with your browser's downloads. It holds your whole log and has no password, so keep it somewhere safe.</Text> : null}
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
          {kept.length} stayed, because you changed or used {kept.length === 1 ? "it" : "them"} since: {kept.slice(0, NAMED).map(({ name }) => calledBy(name)).join(", ")}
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
    heading: { ...heading, color: theme.text },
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
