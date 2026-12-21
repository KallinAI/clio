import { expoClient } from "@better-auth/expo/client";
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { APP_SCHEME } from "./capture";
import { API_URL } from "./config";

/**
 * Login state. In a browser the session is an ordinary cookie. On the phone
 * there are no cookies, so the session is kept in the device's secure storage.
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [emailOTPClient(), expoClient({ scheme: APP_SCHEME, storagePrefix: APP_SCHEME, storage: SecureStore })],
});

/** Headers that identify the logged-in user on requests the app makes itself. */
export async function sessionHeaders(): Promise<Record<string, string>> {
  if (Platform.OS === "web") return {};
  const cookie = await authClient.getCookie();
  return cookie ? { Cookie: cookie } : {};
}
