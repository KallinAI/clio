import { addDays } from "@clio/schema";

/** The hours the evening reminder can be set to, on a 24-hour clock. */
export const EVENING_HOURS = [19, 20, 21, 22] as const;
export const DEFAULT_EVENING_HOUR = 21;

/** "9 PM" for 21. */
export function hourLabel(hour: number): string {
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve} ${hour < 12 ? "AM" : "PM"}`;
}

/** What the reminder says on a night when `earlier` days before it are still open. */
export function eveningBody(earlier: number): string {
  if (earlier <= 0) return "Ready to look back on today?";
  return `Ready to look back on today? ${earlier} earlier ${earlier === 1 ? "day is" : "days are"} still open.`;
}

export interface EveningNight {
  /** The date the reminder is about. */
  date: string;
  /** How many days before it will still be open that night, if nothing is reviewed until then. */
  earlier: number;
}

/**
 * The next nights to remind on, starting tonight when tonight's reminder is
 * still ahead and today has not been looked at yet. Each later night counts one
 * more open day, because the days in between will not have been reviewed either
 * unless the app is opened, and opening the app works this out again.
 */
export function eveningNights(options: {
  today: string;
  /** The days open right now, as the server lists them. Null when it could not be asked. */
  openDays: string[] | null;
  /** True when tonight's reminder time has already passed. */
  tonightPassed: boolean;
  nights: number;
}): EveningNight[] {
  const { today, openDays } = options;
  const open = openDays ?? [];
  const earlierNow = open.filter((day) => day < today).length;
  // Without an answer from the server, assume today is still open: a reminder too many beats a missed one.
  const todayOpen = openDays === null || open.includes(today);
  const list: EveningNight[] = [];
  if (!options.tonightPassed && todayOpen) list.push({ date: today, earlier: earlierNow });
  for (let ahead = 1; list.length < options.nights; ahead++) {
    list.push({ date: addDays(today, ahead), earlier: earlierNow + (todayOpen ? 1 : 0) + (ahead - 1) });
  }
  return list;
}
