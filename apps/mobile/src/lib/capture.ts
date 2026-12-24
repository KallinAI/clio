/** The three ways to jot something down. The widget has one button for each. */
export const CAPTURE_KINDS = ["note", "photo", "voice"] as const;
export type CaptureKind = (typeof CAPTURE_KINDS)[number];

export const APP_SCHEME = "forgetmenot";

const LABELS: Record<CaptureKind, string> = { note: "Note", photo: "Photo", voice: "Voice" };

export function captureLabel(kind: CaptureKind): string {
  return LABELS[kind];
}

/** The link a widget button opens. The router turns it into the capture screen. */
export function captureLink(kind: CaptureKind): string {
  return `${APP_SCHEME}://capture?kind=${kind}`;
}

export function parseCaptureKind(value: unknown): CaptureKind {
  return CAPTURE_KINDS.find((kind) => kind === value) ?? "note";
}
