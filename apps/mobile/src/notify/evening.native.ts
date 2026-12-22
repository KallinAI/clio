import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import Storage from "expo-sqlite/kv-store";
import { useEffect } from "react";
import { Platform } from "react-native";
import { api } from "@/lib/api";
import { today } from "@/lib/format";
import { DEFAULT_EVENING_HOUR, EVENING_HOURS, eveningBody, eveningNights } from "./eveningText";

export { DEFAULT_EVENING_HOUR, EVENING_HOURS, hourLabel } from "./eveningText";

/**
 * A reminder each evening to look back on the day, saying how many earlier
 * days are still open. It is scheduled on the phone itself, a week of nights
 * ahead, so it comes whether or not the server can be reached that evening.
 */
export const eveningAvailable = Platform.OS === "android";

const CHANNEL = "evening";
const PREFIX = "evening-";
const SETTING = "evening-reminder";
const HOUR = "evening-reminder-hour";
const NIGHTS_AHEAD = 7;

export async function eveningSetting(): Promise<{ on: boolean; hour: number }> {
  const hour = Number(await Storage.getItem(HOUR));
  return {
    on: (await Storage.getItem(SETTING)) === "on",
    hour: (EVENING_HOURS as readonly number[]).includes(hour) ? hour : DEFAULT_EVENING_HOUR,
  };
}

async function clear(): Promise<void> {
  const waiting = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    waiting
      .filter((request) => request.identifier.startsWith(PREFIX))
      .map((request) => Notifications.cancelScheduledNotificationAsync(request.identifier)),
  );
}

/** The moment on that date, on this phone's clock, when the reminder is due. */
function due(date: string, hour: number): Date {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1, hour, 0, 0, 0);
}

/**
 * Works out the coming nights' reminders again. Called when the app opens, when
 * a day is finished, and when waiting notes are sent in the background. Pass
 * the open days when they are already known; otherwise the server is asked, and
 * if it cannot be reached the reminders already scheduled stay as they are.
 */
export async function refreshEvening(openDays?: string[] | null): Promise<void> {
  if (!eveningAvailable) return;
  try {
    const setting = await eveningSetting();
    if (!setting.on) return;
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    const now = today();
    let open = openDays;
    if (open === undefined) {
      try {
        open = (await api.openDays(now)).days;
      } catch {
        const waiting = await Notifications.getAllScheduledNotificationsAsync();
        // Offline with reminders in place: leave them. With none (a fresh install, a cleared phone), schedule blind.
        if (waiting.some((request) => request.identifier.startsWith(PREFIX))) return;
        open = null;
      }
    }

    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: "Evening reminder",
      description: "Reminds you in the evening to look back on the day.",
      importance: Notifications.AndroidImportance.DEFAULT,
      showBadge: false,
    });
    await clear();
    const nights = eveningNights({
      today: now,
      openDays: open,
      tonightPassed: Date.now() >= due(now, setting.hour).getTime(),
      nights: NIGHTS_AHEAD,
    });
    for (const night of nights) {
      await Notifications.scheduleNotificationAsync({
        identifier: `${PREFIX}${night.date}`,
        content: {
          title: "Clio",
          body: eveningBody(night.earlier),
          data: { evening: true, date: night.date },
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: due(night.date, setting.hour), channelId: CHANNEL },
      });
    }
  } catch {
    // Not worth interrupting anything for. It is worked out again the next time the app opens.
  }
}

export async function turnEveningOn(hour: number): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!eveningAvailable) return { ok: false, reason: "This is only available on Android for now." };
  // Android only asks about notifications once the app has a channel.
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: "Evening reminder",
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) {
    return {
      ok: false,
      reason: "Notifications are turned off for Clio. Turn them on in the phone's settings, under Notifications.",
    };
  }
  await Storage.setItem(SETTING, "on");
  await Storage.setItem(HOUR, String(hour));
  await refreshEvening();
  return { ok: true };
}

export async function turnEveningOff(): Promise<void> {
  await Storage.setItem(SETTING, "off");
  await clear();
}

/** For logging out: no reminders while nobody is logged in. They come back when the app is next opened logged in. */
export async function pauseEvening(): Promise<void> {
  if (!eveningAvailable) return;
  await clear().catch(() => undefined);
}

let lastTap = 0;

/** Opens the day when the reminder is tapped. */
export function useEveningTaps(): void {
  const router = useRouter();
  useEffect(() => {
    if (!eveningAvailable) return;
    const handle = (response: Notifications.NotificationResponse) => {
      const data = response.notification.request.content.data;
      if (data?.evening !== true || typeof data.date !== "string") return;
      // The same tap can be reported twice when it also started the app.
      const now = Date.now();
      if (now - lastTap < 1500) return;
      lastTap = now;
      Notifications.clearLastNotificationResponse();
      // The reminder is about its own evening. Tapped the next morning, it still opens that day.
      router.push({ pathname: "/day/[date]", params: { date: data.date } });
    };
    const waiting = Notifications.getLastNotificationResponse();
    if (waiting) handle(waiting);
    const listener = Notifications.addNotificationResponseReceivedListener(handle);
    return () => listener.remove();
  }, [router]);
}
