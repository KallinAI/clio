import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { NoteCapture } from "@/capture/NoteCapture";
import { PhotoCapture } from "@/capture/PhotoCapture";
import { VoiceCapture } from "@/capture/VoiceCapture";
import { captureLabel, parseCaptureKind } from "@/lib/capture";

/** Where a widget button lands: straight into typing, the camera, or a running recorder. */
export default function CaptureScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string }>();
  const kind = parseCaptureKind(params.kind);

  function close() {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }

  return (
    <>
      <Stack.Screen options={{ title: `New ${captureLabel(kind).toLowerCase()}` }} />
      {kind === "photo" ? <PhotoCapture onDone={close} /> : kind === "voice" ? <VoiceCapture onDone={close} /> : <NoteCapture onDone={close} />}
    </>
  );
}
