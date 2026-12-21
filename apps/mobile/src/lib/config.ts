import { Platform } from "react-native";

/**
 * Where the server is. The browser build is served by the server itself, so it
 * uses its own address. The phone app has the address built in from EXPO_PUBLIC_API_URL.
 */
function resolveApiUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, "");
  if (Platform.OS === "web" && typeof window !== "undefined" && !__DEV__) return window.location.origin;
  if (configured) return configured;
  if (Platform.OS === "web" && typeof window !== "undefined") return window.location.origin;
  throw new Error("EXPO_PUBLIC_API_URL is not set. See apps/mobile/.env.example.");
}

export const API_URL = resolveApiUrl();
