import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

/** What everything this app says by itself on a phone has in common. Only the phone's own files here use it. */

export const isAndroid = Platform.OS === "android";

/**
 * Asks for the right to show notifications, unless there is one already. Says
 * why there is none, or nothing. Android only asks once the app has a channel,
 * so that has to be made before.
 */
export async function askToNotify(): Promise<string | null> {
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync();
  return permission.granted ? null : "Notifications are turned off for Forget Me Not. Turn them on in the phone's settings, under Notifications.";
}

export const mayNotify = async (): Promise<boolean> => (await Notifications.getPermissionsAsync()).granted;

const scheduled = async (prefix: string) => (await Notifications.getAllScheduledNotificationsAsync()).filter(({ identifier }) => identifier.startsWith(prefix));

/** Whether any of a sort are still to come. */
export const anyScheduled = async (prefix: string): Promise<boolean> => (await scheduled(prefix)).length > 0;

/** Takes back all of a sort that are still to come. */
export async function cancelAll(prefix: string): Promise<void> {
  await Promise.all((await scheduled(prefix)).map(({ identifier }) => Notifications.cancelScheduledNotificationAsync(identifier)));
}

/** The moment it is that hour on that date, on this phone's clock. */
export function at(date: string, hour: number): Date {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year ?? 0, (month ?? 1) - 1, day ?? 1, hour, 0, 0, 0);
}
