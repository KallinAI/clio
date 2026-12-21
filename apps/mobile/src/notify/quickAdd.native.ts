import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import Storage from "expo-sqlite/kv-store";
import { useEffect } from "react";
import { Platform } from "react-native";
import { CAPTURE_KINDS, captureLabel, parseCaptureKind } from "@/lib/capture";

/**
 * A notification that stays in the shade with Note, Photo and Voice buttons,
 * for capturing without finding the app or the widget first.
 */
export const quickAddAvailable = Platform.OS === "android";

const CHANNEL = "quick-add";
// No ":" or "-" in a category name: the notifications library asks for that.
const CATEGORY = "quickadd";
const ID = "quick-add";
const SETTING = "quick-add-notification";

// Nothing this app posts should pop up over what you are doing or make a sound.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: false,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

export async function isQuickAddOn(): Promise<boolean> {
  return (await Storage.getItem(SETTING)) === "on";
}

async function show(): Promise<void> {
  // A quiet channel: it sits in the shade without sound, vibration or a badge.
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: "Quick add",
    description: "Keeps Note, Photo and Voice buttons in your notifications.",
    importance: Notifications.AndroidImportance.LOW,
    showBadge: false,
    enableVibrate: false,
    sound: null,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationCategoryAsync(
    CATEGORY,
    CAPTURE_KINDS.map((kind) => ({
      identifier: kind,
      buttonTitle: captureLabel(kind),
      options: { opensAppToForeground: true },
    })),
  );
  await Notifications.scheduleNotificationAsync({
    identifier: ID,
    content: {
      title: "Log My Life",
      body: "Jot a note, photo or voice memo",
      categoryIdentifier: CATEGORY,
      sticky: true,
      autoDismiss: false,
      data: { quickAdd: true },
    },
    trigger: { channelId: CHANNEL },
  });
}

export async function turnQuickAddOn(): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!quickAddAvailable) return { ok: false, reason: "This is only available on Android for now." };
  // Android only asks about notifications once the app has a channel.
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: "Quick add",
    importance: Notifications.AndroidImportance.LOW,
  });
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) {
    return {
      ok: false,
      reason: "Notifications are turned off for Log My Life. Turn them on in the phone's settings, under Notifications.",
    };
  }
  await Storage.setItem(SETTING, "on");
  await show();
  return { ok: true };
}

export async function turnQuickAddOff(): Promise<void> {
  await Storage.setItem(SETTING, "off");
  await Notifications.dismissNotificationAsync(ID).catch(() => undefined);
}

/**
 * Puts the notification back when it should be there and is not: after the
 * phone restarts, after it is swiped away, or after one of its buttons closed it.
 */
export async function restoreQuickAdd(): Promise<void> {
  if (!quickAddAvailable) return;
  try {
    if (!(await isQuickAddOn())) return;
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    const showing = await Notifications.getPresentedNotificationsAsync();
    if (showing.some((notification) => notification.request.identifier === ID)) return;
    await show();
  } catch {
    // Not worth interrupting anything for. It is tried again the next time the app opens.
  }
}

let lastTap = 0;

/** Opens the capture screen when the notification or one of its buttons is tapped. */
export function useQuickAddTaps(): void {
  const router = useRouter();
  useEffect(() => {
    if (!quickAddAvailable) return;
    const handle = (response: Notifications.NotificationResponse) => {
      if (response.notification.request.content.data?.quickAdd !== true) return;
      // The same tap can be reported twice when it also started the app.
      const now = Date.now();
      if (now - lastTap < 1500) return;
      lastTap = now;
      const kind =
        response.actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER
          ? "note"
          : parseCaptureKind(response.actionIdentifier);
      Notifications.clearLastNotificationResponse();
      router.push({ pathname: "/capture", params: { kind } });
      void restoreQuickAdd();
    };
    const waiting = Notifications.getLastNotificationResponse();
    if (waiting) handle(waiting);
    const listener = Notifications.addNotificationResponseReceivedListener(handle);
    return () => listener.remove();
  }, [router]);
}
