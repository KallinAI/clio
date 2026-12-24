/** The quick-add notification exists only on phones. In the browser these do nothing. */
export const quickAddAvailable = false;

export const quickAddSetting = async (): Promise<boolean> => false;

export const setQuickAdd = async (_on: boolean): Promise<string | null> => "This is only available in the phone app.";

export async function restoreQuickAdd(): Promise<void> {}
