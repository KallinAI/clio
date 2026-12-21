/** The quick-add notification exists only on phones. In the browser these do nothing. */
export const quickAddAvailable = false;

export async function isQuickAddOn(): Promise<boolean> {
  return false;
}

export async function turnQuickAddOn(): Promise<{ ok: true } | { ok: false; reason: string }> {
  return { ok: false, reason: "This is only available in the phone app." };
}

export async function turnQuickAddOff(): Promise<void> {}

export async function restoreQuickAdd(): Promise<void> {}

export function useQuickAddTaps(): void {}
