import { addDays } from "@forget-me-not/schema";

/** The hours the evening reminder can be set to, on a 24-hour clock. */
export const EVENING_HOURS = [19, 20, 21, 22] as const;
export const DEFAULT_EVENING_HOUR = 21;

export interface EveningSetting {
  on: boolean;
  hour: number;
}

/** "9 PM" for 21. */
export function hourLabel(hour: number): string {
  const twelve = hour % 12 === 0 ? 12 : hour % 12;
  return `${twelve} ${hour < 12 ? "AM" : "PM"}`;
}

/** What the reminder says. `questions` is how many there are, as far as this phone knows. */
export function eveningBody(questions: number): string {
  const asks = questions <= 0 ? "" : questions === 1 ? " There is a question for you." : ` There are ${questions} questions for you.`;
  return `How was today? Add what you want to keep.${asks}`;
}

/** The next nights to remind on, starting tonight when tonight's reminder is still ahead. */
export function eveningNights({ today, tonightPassed, nights }: { today: string; tonightPassed: boolean; nights: number }): string[] {
  const first = tonightPassed ? 1 : 0;
  return Array.from({ length: nights }, (_, night) => addDays(today, first + night));
}
