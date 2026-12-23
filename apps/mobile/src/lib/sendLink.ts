import { Platform, Share } from "react-native";

const inBrowser = Platform.OS === "web";

/** A phone offers every app it can be sent with, and copying it is one of the choices there. */
export const SEND_LABEL = inBrowser ? "Copy the link" : "Send the link";

/** Hands a link on. False when the browser does not let the page copy anything. */
export async function sendLink(url: string): Promise<boolean> {
  try {
    if (inBrowser) await navigator.clipboard.writeText(url);
    else await Share.share({ message: url });
    return true;
  } catch {
    return false;
  }
}
