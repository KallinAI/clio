/** The evening reminder exists only on phones. In the browser these do nothing. */
export { DEFAULT_EVENING_HOUR, EVENING_HOURS, hourLabel } from "./eveningText";

export const eveningAvailable = false;

export async function eveningSetting(): Promise<{ on: boolean; hour: number }> {
  return { on: false, hour: 21 };
}

export async function turnEveningOn(_hour: number): Promise<{ ok: true } | { ok: false; reason: string }> {
  return { ok: false, reason: "This is only available in the phone app." };
}

export async function turnEveningOff(): Promise<void> {}

export async function pauseEvening(): Promise<void> {}

export async function refreshEvening(_openDays?: string[] | null): Promise<void> {}

export function useEveningTaps(): void {}
