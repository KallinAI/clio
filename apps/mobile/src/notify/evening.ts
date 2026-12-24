import { DEFAULT_EVENING_HOUR, type EveningSetting } from "./eveningText";

/** The evening reminder exists only on phones. In the browser these do nothing. */
export { EVENING_HOURS, type EveningSetting, hourLabel } from "./eveningText";

export const eveningAvailable = false;

export const eveningSetting = async (): Promise<EveningSetting> => ({ on: false, hour: DEFAULT_EVENING_HOUR });

export const setEvening = async (_setting: EveningSetting): Promise<string | null> => "This is only available in the phone app.";

export async function pauseEvening(): Promise<void> {}

export async function refreshEvening(_questions?: number): Promise<void> {}
