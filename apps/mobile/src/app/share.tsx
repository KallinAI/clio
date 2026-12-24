import { MAX_UPLOAD_BYTES } from "@forget-me-not/schema";
import { Image } from "expo-image";
import { Stack, useRouter } from "expo-router";
import { type ResolvedSharePayload, useIncomingShare } from "expo-sharing";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useHeaderHeight } from "expo-router/react-navigation";
import { fileSize } from "@/capture/fileSize";
import { queue } from "@/capture/queue";
import type { CapturedFile } from "@/capture/types";
import { BigButton, errorMessage, Problem, SeveralNotes } from "@/capture/ui";
import { space, type Theme, useTheme } from "@/lib/theme";
import { useEndOfPage } from "@/lib/useBarBelow";
import { useBoxInSight } from "@/lib/useBringUp";

/** What was shared, sorted into words and files the log can keep. */
interface Shared {
  text: string;
  files: CapturedFile[];
  /** Things the log has no place for, such as a PDF. */
  skipped: number;
  /** Files the other app offered but did not let this app read. */
  unreadable: number;
  /** Files that are larger than the server takes. */
  tooLarge: number;
}

function kindOf(payload: ResolvedSharePayload): CapturedFile["kind"] | null {
  const mime = (payload.contentMimeType ?? payload.mimeType ?? "").toLowerCase();
  if (payload.contentType === "image" || mime.startsWith("image/")) return "photo";
  if (payload.contentType === "audio" || mime.startsWith("audio/")) return "audio";
  if (payload.contentType === "video" || mime.startsWith("video/")) return "video";
  return null;
}

const FALLBACK_MIME: Record<CapturedFile["kind"], string> = { photo: "image/jpeg", audio: "audio/mp4", video: "video/mp4" };

function sortOut(payloads: ResolvedSharePayload[]): Shared {
  const words: string[] = [];
  const files: CapturedFile[] = [];
  let skipped = 0;
  let unreadable = 0;
  let tooLarge = 0;
  for (const payload of payloads) {
    if (payload.contentType === "website" || payload.contentType === "text" || !payload.contentUri) {
      if (payload.value.trim()) words.push(payload.value.trim());
      continue;
    }
    const kind = kindOf(payload);
    if (!kind) {
      skipped += 1;
      continue;
    }
    const mime = (payload.contentMimeType ?? payload.mimeType ?? "").toLowerCase();
    // Android hands over "file:/data/..."; the file tools want three slashes.
    const uri = payload.contentUri.replace(/^file:\/(?!\/)/, "file:///");
    const size = fileSize(uri);
    if (size === 0 || size > MAX_UPLOAD_BYTES) {
      if (size === 0) unreadable += 1;
      else tooLarge += 1;
      continue;
    }
    files.push({
      uri,
      kind,
      mimeType: /^(image|audio|video)\/[a-z0-9.+-]+$/.test(mime) ? mime : FALLBACK_MIME[kind],
      name: "originalName" in payload ? payload.originalName : null,
    });
  }
  return { text: words.join("\n\n"), files, skipped, unreadable, tooLarge };
}

function describe(files: CapturedFile[]): string {
  const count = (kind: CapturedFile["kind"]) => files.filter((file) => file.kind === kind).length;
  const parts = [
    count("photo") ? `${count("photo")} photo${count("photo") > 1 ? "s" : ""}` : "",
    count("video") ? `${count("video")} video${count("video") > 1 ? "s" : ""}` : "",
    count("audio") ? `${count("audio")} recording${count("audio") > 1 ? "s" : ""}` : "",
  ].filter(Boolean);
  return parts.join(", ");
}

/** Where the Android share sheet lands: something from another app, about to become a quick note. */
export default function ShareScreen() {
  const router = useRouter();
  const theme = useTheme();
  const styles = makeStyles(theme);
  const end = useEndOfPage(space.xl);
  const headerHeight = useHeaderHeight();
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const typing = useBoxInSight(scroller);
  const incoming = useIncomingShare();
  const [shared, setShared] = useState<Shared | null>(null);
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  // Take what was shared once it has been read. Later changes to the hook do not overwrite typed words.
  useEffect(() => {
    if (shared || incoming.isResolving || incoming.resolvedSharedPayloads.length === 0) return;
    const sorted = sortOut(incoming.resolvedSharedPayloads);
    setShared(sorted);
    setWords(sorted.text);
  }, [shared, incoming.isResolving, incoming.resolvedSharedPayloads]);

  function close() {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }

  async function save() {
    if (!shared || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await queue.save({ text: words, files: shared.files, mayBecomeSeveral: true });
      // Only now that the note and its files are kept is the shared copy let go.
      incoming.clearSharedPayloads();
      setSaved(true);
    } catch (error) {
      setProblem(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }

  function discard() {
    incoming.clearSharedPayloads();
    close();
  }

  const nothing = !incoming.isResolving && !shared && incoming.sharedPayloads.length === 0;
  const empty = shared !== null && shared.files.length === 0 && !words.trim();

  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding" keyboardVerticalOffset={headerHeight}>
      <Stack.Screen options={{ title: "Add to your log" }} />
      {saved ? (
        <View style={styles.center}>
          <Text style={styles.big}>Saved</Text>
          <Text style={styles.muted}>It goes into your log by itself.</Text>
          <BigButton label="Done" onPress={close} />
        </View>
      ) : nothing ? (
        <View style={styles.center}>
          <Text style={styles.muted}>Nothing was shared. Use Share in another app and pick Forget Me Not.</Text>
          <BigButton label="Close" onPress={close} />
        </View>
      ) : !shared ? (
        <View style={styles.center}>
          {incoming.error ? (
            <>
              <Problem message={`Could not read what was shared. ${incoming.error.message}`} />
              <BigButton label="Close" onPress={discard} />
            </>
          ) : (
            <ActivityIndicator color={theme.muted} />
          )}
        </View>
      ) : (
        <ScrollView ref={scroller} {...typing} contentContainerStyle={[styles.content, end]} keyboardShouldPersistTaps="handled">
          {shared.files.length > 0 ? (
            <>
              <Text style={styles.muted}>{describe(shared.files)}</Text>
              <View style={styles.photos}>
                {shared.files
                  .filter((file) => file.kind === "photo")
                  .map((file) => (
                    <Image key={file.uri} source={{ uri: file.uri }} style={styles.thumb} contentFit="cover" />
                  ))}
              </View>
            </>
          ) : null}
          {shared.unreadable > 0 ? (
            <Problem
              message={
                shared.unreadable === 1
                  ? "One file could not be read from the other app. Go back and share it again."
                  : `${shared.unreadable} files could not be read from the other app. Go back and share them again.`
              }
            />
          ) : null}
          {shared.tooLarge > 0 ? (
            <Problem
              message={
                shared.tooLarge === 1
                  ? "One file is larger than 500 MB, the most there can be in one, so it is left out."
                  : `${shared.tooLarge} files are larger than 500 MB, the most there can be in one, so they are left out.`
              }
            />
          ) : null}
          {shared.skipped > 0 ? (
            <Text style={styles.muted}>
              {shared.skipped === 1 ? "One item is" : `${shared.skipped} items are`} left out: the log keeps words, photos, videos and
              recordings.
            </Text>
          ) : null}
          <TextInput
            style={styles.words}
            value={words}
            onChangeText={setWords}
            placeholder={shared.files.length > 0 ? "Add a few words (optional)" : "What is this?"}
            placeholderTextColor={theme.muted}
            multiline
            accessibilityLabel="Words for this note"
          />
          <SeveralNotes text={words} files={shared.files.length} />
          <Problem message={problem} />
          <BigButton label="Save" onPress={() => void save()} busy={busy} disabled={empty} />
          <BigButton label="Discard" onPress={discard} quiet disabled={busy} />
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: theme.background },
    center: { flex: 1, justifyContent: "center", padding: space.xl, gap: space.lg },
    content: { padding: space.xl, gap: space.lg },
    big: { color: theme.text, fontSize: 28, fontWeight: "700", textAlign: "center" },
    muted: { color: theme.muted, fontSize: 15, lineHeight: 21, textAlign: "center" },
    photos: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, justifyContent: "center" },
    thumb: { width: 96, height: 96, borderRadius: 12, backgroundColor: theme.chip },
    words: {
      borderWidth: 1,
      borderColor: theme.border,
      backgroundColor: theme.surface,
      color: theme.text,
      borderRadius: 14,
      padding: space.lg,
      fontSize: 17,
      minHeight: 120,
      // A long text moves inside its box, so that "Save" stays within reach.
      maxHeight: 320,
      textAlignVertical: "top",
    },
  });
}
