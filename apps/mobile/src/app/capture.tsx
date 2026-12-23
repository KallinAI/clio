import { isDay } from "@clio/schema";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { NoteCapture } from "@/capture/NoteCapture";
import { PhotoCapture } from "@/capture/PhotoCapture";
import { VoiceCapture } from "@/capture/VoiceCapture";
import { captureLabel, parseCaptureKind } from "@/lib/capture";
import { formatDay } from "@/lib/format";

/** Where a widget button lands: straight into typing, the camera, or a running recorder. */
export default function CaptureScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string; day?: string }>();
  const kind = parseCaptureKind(params.kind);
  // Opened from an earlier day, it is about that one.
  const day = typeof params.day === "string" && isDay(params.day) ? params.day : undefined;

  function close() {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }

  return (
    <>
      <Stack.Screen options={{ title: `New ${captureLabel(kind).toLowerCase()}${day ? ` for ${formatDay(day, "short")}` : ""}` }} />
      {kind === "photo" ? <PhotoCapture day={day} onDone={close} /> : kind === "voice" ? <VoiceCapture day={day} onDone={close} /> : <NoteCapture day={day} onDone={close} />}
    </>
  );
}
