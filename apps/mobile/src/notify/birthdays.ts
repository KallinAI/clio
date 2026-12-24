import type { BirthdayDTO, HolidayDTO } from "@forget-me-not/schema";

/** The reminder of birthdays and holidays exists only on phones. In the browser these do nothing. */
export const birthdaysAvailable = false;

export const birthdaySetting = async (): Promise<boolean> => false;

export const setBirthdays = async (_on: boolean): Promise<string | null> => "This is only available in the phone app.";

export async function pauseBirthdays(): Promise<void> {}

export async function refreshBirthdays(_people?: readonly BirthdayDTO[], _holidays?: readonly HolidayDTO[]): Promise<void> {}
