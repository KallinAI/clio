import * as Notifications from "expo-notifications";
import { useRouter } from "expo-router";
import { useEffect } from "react";
import { parseCaptureKind } from "@/lib/capture";
import { isAndroid } from "./phone.native";
import { restoreQuickAdd } from "./quickAdd.native";

let lastTap = 0;

/** Opens what a tapped notification is about: the capture screen, the day of an evening reminder, the page of whoever has a birthday, or the last time a holiday came around. */
export function useNotificationTaps(): void {
  const router = useRouter();
  useEffect(() => {
    if (!isAndroid) return;
    const handle = ({ notification, actionIdentifier }: Notifications.NotificationResponse) => {
      // The same tap can be reported twice when it also started the app.
      const now = Date.now();
      if (now - lastTap < 1500) return;
      lastTap = now;
      Notifications.clearLastNotificationResponse();
      const { quickAdd, evening, date, birthday, personId, day } = notification.request.content.data ?? {};
      if (quickAdd === true) {
        router.push({ pathname: "/capture", params: { kind: actionIdentifier === Notifications.DEFAULT_ACTION_IDENTIFIER ? "note" : parseCaptureKind(actionIdentifier) } });
        void restoreQuickAdd();
      } else if (evening === true && typeof date === "string") {
        // The reminder is about its own evening. Tapped the next morning, it still opens that day.
        router.push({ pathname: "/day/[date]", params: { date } });
      } else if (birthday === true && typeof personId === "string") {
        router.push({ pathname: "/thing/[id]", params: { id: personId } });
      } else if (birthday === true && typeof day === "string") {
        router.push({ pathname: "/day/[date]", params: { date: day } });
      } else if (birthday === true) {
        // Several at once. The start page has all of them.
        router.dismissTo("/");
      }
    };
    const waiting = Notifications.getLastNotificationResponse();
    if (waiting) handle(waiting);
    const listener = Notifications.addNotificationResponseReceivedListener(handle);
    return () => listener.remove();
  }, [router]);
}
