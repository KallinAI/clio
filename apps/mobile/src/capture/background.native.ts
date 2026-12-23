import * as BackgroundTask from "expo-background-task";
import * as TaskManager from "expo-task-manager";
import { refreshEvening } from "@/notify/evening";
import { restoreQuickAdd } from "@/notify/quickAdd";
import { queue } from "./queue";

const TASK = "send-waiting-notes";

// Defined when the app's code loads, so the system can run it without the app being open.
TaskManager.defineTask(TASK, async () => {
  try {
    // A convenient moment to put the quick-add notification back after a restart of the phone.
    await restoreQuickAdd();
    const outcome = await queue.sync();
    // And to bring the evening reminder's count of questions up to date.
    await refreshEvening();
    return outcome.stoppedBecause ? BackgroundTask.BackgroundTaskResult.Failed : BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Asks the system to send waiting notes now and then while the app is closed. The system picks the moments. */
export async function registerBackgroundSync(): Promise<void> {
  try {
    await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 });
  } catch {
    // Not available here (battery saver, or the system refuses). Notes still go when the app opens.
  }
}
