import * as Notifications from "expo-notifications";
import Storage from "expo-sqlite/kv-store";
import { api } from "@/lib/api";
import { today } from "@/lib/format";
import { countQuestions } from "@/lib/questions";
import { DEFAULT_EVENING_HOUR, EVENING_HOURS, type EveningSetting, eveningBody, eveningNights } from "./eveningText";
import { anyScheduled, askToNotify, at, cancelAll, isAndroid, mayNotify } from "./phone.native";

export { EVENING_HOURS, type EveningSetting, hourLabel } from "./eveningText";

/**
 * A reminder each evening to add to the day, saying how many questions the
 * assistant has. It is scheduled on the phone itself, a week of nights ahead,
 * so it comes whether or not the server can be reached that evening.
 */
export const eveningAvailable = isAndroid;

const CHANNEL = "evening";
const PREFIX = "evening-";
const SETTING = "evening-reminder";
const HOUR = "evening-reminder-hour";
const NIGHTS_AHEAD = 7;

const setChannel = () =>
  Notifications.setNotificationChannelAsync(CHANNEL, {
    name: "Evening reminder",
    description: "Reminds you in the evening to add to the day.",
    importance: Notifications.AndroidImportance.DEFAULT,
    showBadge: false,
  });

export async function eveningSetting(): Promise<EveningSetting> {
  const hour = Number(await Storage.getItem(HOUR));
  return {
    on: (await Storage.getItem(SETTING)) === "on",
    hour: (EVENING_HOURS as readonly number[]).includes(hour) ? hour : DEFAULT_EVENING_HOUR,
  };
}

/**
 * Works out the coming nights' reminders again. Called when the app opens, when
 * a question was answered, and when waiting notes are sent in the background.
 * Pass how many questions there are when that is known. Otherwise the server is
 * asked, and if it cannot be reached the reminders in place stay as they are.
 */
export async function refreshEvening(questions?: number): Promise<void> {
  if (!eveningAvailable) return;
  try {
    const setting = await eveningSetting();
    if (!setting.on || !(await mayNotify())) return;
    const now = today();
    let count = questions;
    if (count === undefined) {
      try {
        count = countQuestions(await api.questions());
      } catch {
        // Offline with reminders in place: leave them. With none (a fresh install, a cleared phone), schedule without a count.
        if (await anyScheduled(PREFIX)) return;
        count = 0;
      }
    }

    await setChannel();
    await cancelAll(PREFIX);
    const nights = eveningNights({ today: now, tonightPassed: Date.now() >= at(now, setting.hour).getTime(), nights: NIGHTS_AHEAD });
    for (const date of nights) {
      await Notifications.scheduleNotificationAsync({
        identifier: `${PREFIX}${date}`,
        content: { title: "Forget Me Not", body: eveningBody(count), data: { evening: true, date }, threadIdentifier: CHANNEL },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at(date, setting.hour), channelId: CHANNEL },
      });
    }
  } catch {
    // Not worth interrupting anything for. It is worked out again the next time the app opens.
  }
}

/** Says why it could not be switched on, or nothing. */
export async function setEvening({ on, hour }: EveningSetting): Promise<string | null> {
  if (on) {
    await setChannel();
    const problem = await askToNotify();
    if (problem) return problem;
    await Storage.setItem(HOUR, String(hour));
  }
  await Storage.setItem(SETTING, on ? "on" : "off");
  await (on ? refreshEvening() : cancelAll(PREFIX));
  return null;
}

/** For logging out: no reminders while nobody is logged in. They come back when the app is next opened logged in. */
export async function pauseEvening(): Promise<void> {
  if (eveningAvailable) await cancelAll(PREFIX).catch(() => undefined);
}
