import type { AboutPhotos } from "@forget-me-not/schema";
import {
  getRecordingPermissionsAsync,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { AppState, Linking, StyleSheet, Text, View } from "react-native";
import { space, useTheme } from "@/lib/theme";
import { useWhereAndWhen } from "./hooks";
import { queue } from "./queue";
import { BigButton, errorMessage, Problem, SavedPanel } from "./ui";

// Speech needs one channel and a modest bit rate: about half a megabyte a minute.
const SPEECH = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, bitRate: 64_000 };

type Phase = "starting" | "recording" | "saving" | "blocked" | "failed";

function clock(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Recording starts by itself when the screen opens. One tap stops and keeps it. */
export function VoiceCapture({ day, photos, onDone }: { day?: string | undefined; photos?: AboutPhotos | undefined; onDone: () => void }) {
  const theme = useTheme();
  const recorder = useAudioRecorder(SPEECH);
  const state = useAudioRecorderState(recorder, 250);
  const [phase, setPhase] = useState<Phase>("starting");
  const [canAsk, setCanAsk] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const whereAndWhen = useWhereAndWhen(day);
  const started = useRef(false);

  // Runs once per recording: when the screen opens, and again for "Record another".
  useEffect(() => {
    let cancelled = false;
    started.current = false;
    (async () => {
      try {
        let permission = await getRecordingPermissionsAsync();
        if (!permission.granted && permission.canAskAgain) permission = await requestRecordingPermissionsAsync();
        if (cancelled) return;
        if (!permission.granted) {
          setCanAsk(permission.canAskAgain);
          setPhase("blocked");
          return;
        }
        await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
        await recorder.prepareToRecordAsync();
        if (cancelled) return;
        recorder.record();
        started.current = true;
        setPhase("recording");
      } catch (error) {
        if (cancelled) return;
        setProblem(errorMessage(error));
        setPhase("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [round]);

  // Coming back from the phone's settings: start recording if the microphone was turned on there.
  useEffect(() => {
    if (phase !== "blocked") return;
    const listener = AppState.addEventListener("change", (appState) => {
      if (appState !== "active") return;
      void getRecordingPermissionsAsync().then((permission) => {
        if (permission.granted) again();
      });
    });
    return () => listener.remove();
  }, [phase]);

  async function stopAndKeep() {
    if (phase !== "recording") return;
    setPhase("saving");
    setProblem(null);
    try {
      const durationMs = state.durationMillis;
      await recorder.stop();
      // Back to ordinary playback, so a recording played later comes out of the speaker.
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => undefined);
      const uri = recorder.uri;
      if (!uri) throw new Error("The recording was empty. Please try again.");
      const note = await queue.save({
        files: [{ uri, kind: "audio", mimeType: "audio/mp4", durationMs: Math.round(durationMs) }],
        ...(await whereAndWhen()),
        ...(photos ? { photos } : {}),
      });
      setSavedId(note.clientId);
    } catch (error) {
      setProblem(errorMessage(error));
      setPhase("failed");
    }
  }

  function again() {
    setSavedId(null);
    setProblem(null);
    setPhase("starting");
    setRound((n) => n + 1);
  }

  if (savedId) {
    return <SavedPanel clientId={savedId} what="Voice note" onDone={onDone} onAnother={again} anotherLabel="Record another" />;
  }

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      {phase === "blocked" ? (
        <>
          <Text style={[styles.explain, { color: theme.text }]}>
            {canAsk
              ? "Forget Me Not needs the microphone to record voice notes."
              : "The microphone is turned off for Forget Me Not. Turn it on in the phone's settings, under Permissions."}
          </Text>
          {canAsk ? (
            <BigButton label="Allow microphone" onPress={again} />
          ) : (
            <BigButton label="Open settings" onPress={() => void Linking.openSettings()} />
          )}
          <BigButton label="Close" onPress={onDone} quiet />
        </>
      ) : (
        <>
          <Text style={[styles.status, { color: phase === "recording" ? theme.danger : theme.muted }]}>
            {phase === "recording" ? "Recording" : phase === "saving" ? "Saving" : phase === "failed" ? "Not recording" : "Starting"}
          </Text>
          <Text style={[styles.clock, { color: theme.text }]}>{clock(state.durationMillis)}</Text>
          <Problem message={problem} />
          {phase === "failed" ? (
            <BigButton label="Try again" onPress={again} />
          ) : (
            <BigButton label="Stop and save" onPress={() => void stopAndKeep()} disabled={phase !== "recording"} busy={phase === "saving"} />
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "center", padding: space.xl, gap: space.lg },
  explain: { fontSize: 17, lineHeight: 24, textAlign: "center" },
  status: { fontSize: 17, fontWeight: "700", textAlign: "center", textTransform: "uppercase", letterSpacing: 1 },
  clock: { fontSize: 72, fontWeight: "200", textAlign: "center", fontVariant: ["tabular-nums"] },
});
