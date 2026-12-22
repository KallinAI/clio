import type { DayDTO, ProposalDTO, QuestionAnswer, QuestionDTO, SessionDTO } from "@clio/schema";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, StyleSheet, Text, TextInput, View } from "react-native";
import { BigButton } from "@/capture/ui";
import { api } from "@/lib/api";
import { narrationUnsent } from "@/lib/drafts";
import { describeLink, KIND_WORDS, plural } from "@/lib/format";
import { space, type Theme, useTheme } from "@/lib/theme";
import { Photos } from "./Photos";
import { Chip, Field, TextLink } from "./ui";

/** How long after the last keystroke the narration is sent to the server. */
const SAVE_AFTER_MS = 1500;

/**
 * Where you tell the day in your own words. What you type is kept as it is,
 * with or without an assistant. With one, "Suggest entries" has it read the day
 * and propose entries below.
 */
export function Narration(props: {
  date: string;
  userId: string;
  day: DayDTO;
  /** Catching up on an older day: fewer questions. */
  compact: boolean;
  /** Something is being written or saved elsewhere on the page, so do not start a run now. */
  busy: boolean;
  /** Opens the recorder, where a voice note for this day can be made. Its words join the day's notes. */
  onTalk?: () => void;
}) {
  const { date, userId, day } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  const [text, setText] = useState(day.journal ?? "");
  /** The text the server is known to have. */
  const [sent, setSent] = useState(day.journal ?? "");

  const save = useMutation({
    mutationFn: (value: string) => api.saveJournal(date, value),
    onSuccess: (_, value) => setSent(value),
  });
  const suggest = useMutation({
    mutationFn: (value: string) => api.suggest(date, { journal: value, compact: props.compact }),
    onSuccess: (data, value) => {
      setSent(value);
      client.setQueryData(["day", date], data);
      void client.invalidateQueries({ queryKey: ["days"] });
    },
  });
  const sendNow = save.mutate;
  const sending = save.isPending;
  const failed = save.isError;

  // Send what was typed a moment after the typing stops. One send at a time, so an older text
  // can never land after a newer one; and after a failure, wait for more typing or "Try again".
  useEffect(() => {
    if (text === sent || sending || failed) return;
    const timer = setTimeout(() => sendNow(text), SAVE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [text, sent, sending, failed, sendNow]);

  // Leaving with words still unsent: send them on the way out. Leaving the day takes this box
  // down; putting the app away, or hiding or closing the browser tab, does not, so that is
  // watched too. A closing tab also asks first (see drafts.ts), for when it cannot be sent.
  const latest = useRef({ text, sent, sending });
  useEffect(() => {
    latest.current = { text, sent, sending };
    narrationUnsent(userId, date, text !== sent);
  }, [text, sent, sending, userId, date]);
  useEffect(() => {
    const watching = AppState.addEventListener("change", (state) => {
      const now = latest.current;
      if (state === "active" || now.text === now.sent) return;
      // A send already on its way carries older words: send the newest beside it.
      if (now.sending) void api.saveJournal(date, now.text).catch(() => undefined);
      else sendNow(now.text);
    });
    return () => {
      watching.remove();
      const now = latest.current;
      if (now.text !== now.sent) void api.saveJournal(date, now.text).catch(() => undefined);
      narrationUnsent(userId, date, false);
    };
  }, [userId, date, sendNow]);

  const session = day.session;
  const running = session?.status === "running" || suggest.isPending;
  const hasWords = text.trim() !== "" || day.notes.some((note) => note.status !== "dismissed" && (note.text ?? note.transcript ?? "").trim() !== "");
  const offered = [...(session?.proposals ?? []), ...(session?.wishes ?? [])];
  const open = offered.filter(({ status }) => status === "open").length;
  const answersWaiting = session?.questions.filter((question) => question.needsUpdate).length ?? 0;
  const changedSince = session?.status === "done" && text.trim() !== session.journal.trim();

  let status: string | null = null;
  if (save.error) status = `Not saved yet: ${save.error.message}`;
  else if (text !== sent) status = "Saving…";
  else if (text.trim() !== "") status = "Saved";

  return (
    <View style={styles.block}>
      <Text style={styles.heading}>Tell the day</Text>
      <Field
        label="What happened? Write it the way you would tell someone."
        grow
        minHeight={140}
        value={text}
        onChangeText={(value) => {
          if (failed) save.reset();
          setText(value);
        }}
        placeholder="Had lunch with Sam at the noodle place, then called Grandma…"
        maxLength={100_000}
      />
      <View style={styles.row}>
        <Text style={[styles.small, save.error ? styles.problemSmall : null]}>{status ?? " "}</Text>
        {save.error ? <TextLink label="Try again" onPress={() => sendNow(text)} /> : null}
      </View>
      {props.onTalk ? (
        <View style={styles.talk}>
          <TextLink label="Rather say it? Record a voice note" onPress={props.onTalk} />
          <Text style={styles.small}>Its words join the notes from this day.</Text>
        </View>
      ) : null}

      {!day.assistant ? (
        <Text style={styles.small}>
          Kept with the day. No assistant is set up on this server yet, so entries are written by hand below.
        </Text>
      ) : running ? (
        <View style={styles.reading} accessibilityLiveRegion="polite">
          <ActivityIndicator color={theme.muted} />
          <Text style={styles.muted}>Reading your day…</Text>
        </View>
      ) : (
        <>
          {suggest.error ? <Text style={styles.problem}>{suggest.error.message}</Text> : null}
          {session?.status === "failed" && !suggest.error ? <Text style={styles.problem}>{session.error}</Text> : null}
          {session?.status === "done" && offered.length === 0 ? (
            <Text style={styles.muted}>Nothing to suggest from this. You can add entries by hand below.</Text>
          ) : null}
          {session?.status === "done" && (changedSince || answersWaiting > 0) ? (
            <Text style={styles.muted}>
              {answersWaiting > 0
                ? `${plural(answersWaiting, "answer is", "answers are")} not in the suggestions yet.`
                : "You have changed what you wrote since these suggestions were made."}
            </Text>
          ) : null}
          <BigButton
            label={session?.status === "done" ? "Update suggestions" : session?.status === "failed" ? "Try again" : "Suggest entries"}
            onPress={() => suggest.mutate(text)}
            disabled={!hasWords || props.busy}
            quiet={session?.status === "done" && !changedSince && answersWaiting === 0}
          />
          {session?.status === "done" && open > 0 && (changedSince || answersWaiting > 0) ? (
            <Text style={styles.small}>Updating replaces the {open === 1 ? "suggestion" : "suggestions"} you have not accepted. Saved entries stay.</Text>
          ) : null}
        </>
      )}
    </View>
  );
}

/**
 * The assistant's questions about the day. Each can be answered or skipped,
 * and "That's enough" ends them for the day.
 */
export function Questions({ date, session }: { date: string; session: SessionDTO }) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const client = useQueryClient();
  /** A question you answered and want to answer differently. */
  const [changing, setChanging] = useState<string | null>(null);

  const answer = useMutation({
    mutationFn: (body: QuestionAnswer) => api.answerQuestion(session.id, body),
    onSuccess: (data) => {
      setChanging(null);
      client.setQueryData(["day", date], data);
    },
  });

  const asking = session.questions.filter((question) => question.state === "open" || question.id === changing);
  const answered = session.questions.filter((question) => question.state === "answered" && question.id !== changing);
  if (asking.length === 0 && answered.length === 0) return null;
  const titleOf = (question: QuestionDTO) => session.proposals.find((proposal) => proposal.id === question.proposalId)?.title ?? null;

  return (
    <View style={styles.block}>
      <Text style={styles.heading}>{asking.length > 0 ? "A few questions" : "Your answers"}</Text>
      {answer.error ? <Text style={styles.problem}>{answer.error.message}</Text> : null}
      {asking.map((question) => (
        <QuestionCard
          key={question.id}
          question={question}
          about={titleOf(question)}
          busy={answer.isPending}
          onAnswer={(value) => answer.mutate({ questionId: question.id, answer: value })}
          onSkip={() => answer.mutate({ questionId: question.id, skip: true })}
          theme={theme}
        />
      ))}
      {answered.map((question) => (
        <View key={question.id} style={styles.answered}>
          <Text style={[styles.small, styles.grow]}>
            {question.text}{" "}
            <Text style={styles.answerText}>{question.choices.find((choice) => choice.value === question.answer)?.label ?? question.answer}</Text>
          </Text>
          <TextLink label="Change" onPress={() => setChanging(question.id)} accessibilityLabel={`Change the answer to: ${question.text}`} />
        </View>
      ))}
      {asking.filter((question) => question.state === "open").length > 0 ? (
        <TextLink label="That's enough questions" onPress={() => answer.mutate({ enough: true })} disabled={answer.isPending} />
      ) : null}
    </View>
  );
}

function QuestionCard(props: {
  question: QuestionDTO;
  /** The title of the suggestion it is about, if it is about one. */
  about: string | null;
  busy: boolean;
  onAnswer: (value: string) => void;
  onSkip: () => void;
  theme: Theme;
}) {
  const { question } = props;
  const styles = makeStyles(props.theme);
  const [typed, setTyped] = useState("");
  const picks = question.choices.length > 0;

  return (
    <View style={styles.question}>
      <Text style={styles.questionText}>{question.text}</Text>
      {props.about ? <Text style={styles.small}>About: {props.about}</Text> : null}
      {picks ? (
        <View style={styles.chips}>
          {question.choices.map((choice) => (
            <Chip
              key={choice.value}
              label={choice.label}
              selected={question.answer === choice.value}
              onPress={() => {
                if (!props.busy) props.onAnswer(choice.value);
              }}
              accessibilityLabel={`${question.text} ${choice.label}`}
            />
          ))}
        </View>
      ) : (
        <TextInput
          style={styles.input}
          value={typed}
          onChangeText={setTyped}
          placeholder="Your answer"
          placeholderTextColor={props.theme.muted}
          accessibilityLabel={question.text}
          multiline
        />
      )}
      <View style={styles.actions}>
        {picks ? null : (
          <TextLink
            label="Answer"
            onPress={() => props.onAnswer(typed.trim())}
            disabled={props.busy || typed.trim() === ""}
            accessibilityLabel={`Answer: ${question.text}`}
          />
        )}
        <TextLink label="Skip" onPress={props.onSkip} disabled={props.busy} accessibilityLabel={`Skip: ${question.text}`} />
      </View>
    </View>
  );
}

/**
 * An entry the assistant proposes: to accept as it is, to change first, or to
 * turn down. It is not part of the log until it is accepted.
 */
export function ProposalCard(props: {
  proposal: ProposalDTO;
  /** Why it could not be saved just now, if accepting it failed. */
  problem: string | null;
  busy: boolean;
  /** Accepting waits while another entry is being written. */
  canAccept: boolean;
  onAccept: () => void;
  onEdit: () => void;
  onReject: () => void;
}) {
  const { proposal } = props;
  const theme = useTheme();
  const styles = makeStyles(theme);
  const place = proposal.links.find((link) => link.role === "at")?.thing ?? null;
  const waiting = proposal.waitingOn.length > 0;

  return (
    <View style={styles.proposal}>
      <Text style={styles.suggested}>Suggested. Not in your log until you accept it.</Text>
      {proposal.title ? <Text style={styles.title}>{proposal.title}</Text> : null}
      {proposal.body ? <Text style={styles.body}>{proposal.body}</Text> : null}
      {proposal.links.map((link, index) => (
        <View key={`${link.role}-${link.thing.id}-${index}`}>
          <Text style={styles.linkText}>{describeLink(link)}</Text>
          {link.unsure ? (
            <Text style={styles.small}>Which {link.thing.name}? Answer the question above.</Text>
          ) : link.thing.fresh ? (
            <Text style={styles.small}>
              {link.thing.kind === "dish" && place ? `New dish at ${place.name}` : `New ${KIND_WORDS[link.thing.kind]}`}. Added to your log when
              you accept.
            </Text>
          ) : null}
          {link.fromPhotos ? <Text style={styles.small}>From your photos.</Text> : null}
          {link.fromCalendar ? <Text style={styles.small}>From your calendar.</Text> : null}
        </View>
      ))}
      {proposal.photos.length > 0 ? <Photos photos={proposal.photos} atFirst={4} /> : null}
      {proposal.tags.length > 0 ? <Text style={styles.small}>{proposal.tags.map((tag) => `#${tag}`).join(" ")}</Text> : null}
      {proposal.noteIds.length > 0 ? (
        <Text style={styles.small}>Uses {plural(proposal.noteIds.length, "note", "notes")} from this day.</Text>
      ) : null}
      {proposal.events.map((event) => (
        <Text key={event.id} style={styles.small}>
          In your calendar: {event.title}
        </Text>
      ))}
      {waiting ? <Text style={styles.small}>Answer the {proposal.waitingOn.length === 1 ? "question" : "questions"} about it above first, or change it yourself.</Text> : null}
      {props.problem ? <Text style={styles.problem}>{props.problem}</Text> : null}
      <View style={styles.buttons}>
        <View style={styles.grow}>
          <BigButton
            label="Accept"
            onPress={props.onAccept}
            busy={props.busy}
            disabled={waiting || !props.canAccept}
            accessibilityLabel={`Accept the suggestion ${proposal.title ?? ""}`}
          />
        </View>
        <TextLink label="Change" onPress={props.onEdit} disabled={props.busy || !props.canAccept} accessibilityLabel={`Change the suggestion ${proposal.title ?? ""}`} />
        <TextLink label="Not this" onPress={props.onReject} disabled={props.busy} accessibilityLabel={`Turn down the suggestion ${proposal.title ?? ""}`} />
      </View>
    </View>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    block: { gap: space.sm },
    heading: { color: theme.text, fontSize: 20, fontWeight: "700" },
    row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md },
    grow: { flex: 1 },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21, flexShrink: 1 },
    small: { color: theme.muted, fontSize: 13, lineHeight: 18, flexShrink: 1 },
    problem: { color: theme.danger, fontSize: 15, lineHeight: 21 },
    problemSmall: { color: theme.danger },
    talk: { gap: 2, alignItems: "flex-start" },
    reading: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md },
    question: {
      backgroundColor: theme.surface,
      borderColor: theme.border,
      borderWidth: 1,
      borderRadius: 16,
      padding: space.lg,
      gap: space.sm,
    },
    questionText: { color: theme.text, fontSize: 16, fontWeight: "600", lineHeight: 22 },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
    input: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.background,
      color: theme.text,
      borderRadius: 12,
      paddingHorizontal: space.md,
      paddingVertical: space.sm + 2,
      fontSize: 16,
      lineHeight: 23,
      minHeight: 46,
      textAlignVertical: "top",
    },
    actions: { flexDirection: "row", gap: space.xl },
    answered: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: space.md },
    answerText: { color: theme.text, fontWeight: "600" },
    proposal: {
      backgroundColor: theme.surface,
      borderColor: theme.accent,
      borderWidth: 1,
      borderStyle: "dashed",
      borderRadius: 16,
      padding: space.lg,
      gap: space.xs,
    },
    suggested: { color: theme.muted, fontSize: 13, fontStyle: "italic" },
    title: { color: theme.text, fontSize: 17, fontWeight: "600" },
    body: { color: theme.text, fontSize: 15, lineHeight: 22 },
    linkText: { color: theme.text, fontSize: 15, lineHeight: 22 },
    buttons: { flexDirection: "row", alignItems: "center", gap: space.lg, marginTop: space.sm },
  });
}
