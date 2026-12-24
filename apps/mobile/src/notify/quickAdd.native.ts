import * as Notifications from "expo-notifications";
import Storage from "expo-sqlite/kv-store";
import { CAPTURE_KINDS, captureLabel } from "@/lib/capture";
import { askToNotify, isAndroid, mayNotify } from "./phone.native";

/**
 * A notification that stays in the shade with Note, Photo and Voice buttons,
 * for capturing without finding the app or the widget first.
 */
export const quickAddAvailable = isAndroid;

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

/** A quiet channel: it sits in the shade without sound, vibration or a badge. */
const setChannel = () =>
  Notifications.setNotificationChannelAsync(CHANNEL, {
    name: "Quick add",
    description: "Keeps Note, Photo and Voice buttons in your notifications.",
    importance: Notifications.AndroidImportance.LOW,
    showBadge: false,
    enableVibrate: false,
    sound: null,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });

export const quickAddSetting = async (): Promise<boolean> => (await Storage.getItem(SETTING)) === "on";

async function show(): Promise<void> {
  await setChannel();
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
      title: "Forget Me Not",
      body: "Jot a note, photo or voice memo",
      categoryIdentifier: CATEGORY,
      sticky: true,
      autoDismiss: false,
      data: { quickAdd: true },
    },
    trigger: { channelId: CHANNEL },
  });
}

/** Says why it could not be switched on, or nothing. */
export async function setQuickAdd(on: boolean): Promise<string | null> {
  if (on) {
    await setChannel();
    const problem = await askToNotify();
    if (problem) return problem;
  }
  await Storage.setItem(SETTING, on ? "on" : "off");
  await (on ? show() : Notifications.dismissNotificationAsync(ID).catch(() => undefined));
  return null;
}

/**
 * Puts the notification back when it should be there and is not: after the
 * phone restarts, after it is swiped away, or after one of its buttons closed it.
 */
export async function restoreQuickAdd(): Promise<void> {
  if (!quickAddAvailable) return;
  try {
    if (!(await quickAddSetting()) || !(await mayNotify())) return;
    const showing = await Notifications.getPresentedNotificationsAsync();
    if (showing.some((notification) => notification.request.identifier === ID)) return;
    await show();
  } catch {
    // Not worth interrupting anything for. It is tried again the next time the app opens.
  }
}
