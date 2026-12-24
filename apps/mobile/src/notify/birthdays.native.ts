import { addDays, type BirthdayDTO, birthdayReminders } from "@clio/schema";
import * as Notifications from "expo-notifications";
import Storage from "expo-sqlite/kv-store";
import { api } from "@/lib/api";
import { today } from "@/lib/format";
import { askToNotify, at, cancelAll, isAndroid, mayNotify } from "./phone.native";

/**
 * A reminder a week before somebody's birthday, and one on the day. They are
 * scheduled on the phone itself, months ahead, so they come whether or not the
 * app is opened or the server can be reached.
 */
export const birthdaysAvailable = isAndroid;

const CHANNEL = "birthdays";
const PREFIX = "birthday-";
const SETTING = "birthday-reminder";
const HOUR = 9;
/** One a day at most, so this is also how many can be waiting. Android lets an app have 500. */
const DAYS_AHEAD = 90;

const setChannel = () =>
  Notifications.setNotificationChannelAsync(CHANNEL, {
    name: "Birthdays",
    description: "Reminds you a week before a birthday, and on the day.",
    importance: Notifications.AndroidImportance.DEFAULT,
    showBadge: false,
  });

export const birthdaySetting = async (): Promise<boolean> => (await Storage.getItem(SETTING)) === "on";

/** Works the reminders out again. Pass whose birthdays are known when that is at hand. Without a connection the ones in place stay. */
export async function refreshBirthdays(people?: readonly BirthdayDTO[]): Promise<void> {
  if (!birthdaysAvailable) return;
  try {
    if (!(await birthdaySetting()) || !(await mayNotify())) return;
    const known = people ?? (await api.birthdays());
    const now = today();
    const from = Date.now() >= at(now, HOUR).getTime() ? addDays(now, 1) : now;
    await setChannel();
    await cancelAll(PREFIX);
    for (const { personId, on, title, body } of birthdayReminders(known, from, addDays(now, DAYS_AHEAD))) {
      await Notifications.scheduleNotificationAsync({
        identifier: `${PREFIX}${on}`,
        content: { title, body, data: { birthday: true, personId }, threadIdentifier: CHANNEL },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at(on, HOUR), channelId: CHANNEL },
      });
    }
  } catch {
    // Not worth interrupting anything for. It is worked out again the next time the app opens.
  }
}

/** Says why it could not be switched on, or nothing. */
export async function setBirthdays(on: boolean): Promise<string | null> {
  if (on) {
    await setChannel();
    const problem = await askToNotify();
    if (problem) return problem;
  }
  await Storage.setItem(SETTING, on ? "on" : "off");
  await (on ? refreshBirthdays() : cancelAll(PREFIX));
  return null;
}

/** For logging out: no reminders while nobody is logged in. */
export async function pauseBirthdays(): Promise<void> {
  if (birthdaysAvailable) await cancelAll(PREFIX).catch(() => undefined);
}
