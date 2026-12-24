import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { useColorScheme } from "react-native";
import { useSyncTriggers } from "@/capture/hooks";
import { queue } from "@/capture/queue";
import { authClient } from "@/lib/auth";
import { refreshLog } from "@/lib/refresh";
import { refreshEvening } from "@/notify/evening";
import { restoreQuickAdd } from "@/notify/quickAdd";
import { useNotificationTaps } from "@/notify/taps";
import { useTheme } from "@/lib/theme";

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

export default function RootLayout() {
  const scheme = useColorScheme();
  const theme = useTheme();
  const { data: session, isPending } = authClient.useSession();
  const loggedIn = Boolean(session);

  // Only the first login check holds the app back. The check runs again every time
  // you come back to the page, and blanking the app then would rebuild the login
  // screen and lose the code step while you were fetching the code from your email.
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (isPending) return;
    setChecked(true);
    SplashScreen.hideAsync();
  }, [isPending]);

  useSyncTriggers(loggedIn);
  useNotificationTaps();

  useEffect(() => {
    void restoreQuickAdd();
  }, []);

  // The evening reminder says how many questions there are, so it is worked out again whenever the app opens.
  useEffect(() => {
    if (loggedIn) void refreshEvening();
  }, [loggedIn]);

  // A note is an entry as soon as it is sent, so whatever is on screen may have to show it.
  useEffect(() => queue.subscribe(() => void refreshLog(queryClient)), []);

  // Records belong to whoever is logged in, so drop them when that changes.
  useEffect(() => {
    if (!loggedIn) queryClient.clear();
  }, [loggedIn]);

  if (!checked) return null;

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={scheme === "dark" ? DarkTheme : DefaultTheme}>
        <StatusBar style="auto" />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: theme.background },
            headerTintColor: theme.text,
            headerShadowVisible: false,
            contentStyle: { backgroundColor: theme.background },
          }}
        >
          <Stack.Protected guard={loggedIn}>
            <Stack.Screen name="index" options={{ title: "Clio" }} />
            <Stack.Screen name="log" options={{ title: "Your log" }} />
            <Stack.Screen name="day/[date]" options={{ title: "Day" }} />
            <Stack.Screen name="questions" options={{ title: "Questions" }} />
            <Stack.Screen name="photos" options={{ title: "Old photos" }} />
            <Stack.Screen name="thing/[id]" options={{ title: "" }} />
            <Stack.Screen name="entry/[id]" options={{ title: "Entry" }} />
            <Stack.Screen name="lists" options={{ title: "Your lists" }} />
            <Stack.Screen name="list/[id]" options={{ title: "" }} />
            <Stack.Screen name="tags" options={{ title: "Your tags" }} />
            <Stack.Screen name="tag/[name]" options={{ title: "" }} />
            <Stack.Screen name="trips" options={{ title: "Trips" }} />
            <Stack.Screen name="shared" options={{ title: "Shared pages" }} />
            <Stack.Screen name="shared/[id]" options={{ title: "Shared page" }} />
            <Stack.Screen name="connections" options={{ title: "Connections" }} />
            <Stack.Screen name="import" options={{ title: "Import and export" }} />
          </Stack.Protected>
          <Stack.Protected guard={!loggedIn}>
            <Stack.Screen name="login" options={{ headerShown: false }} />
          </Stack.Protected>
          {/* Open to the widget whether or not a session is loaded yet. */}
          <Stack.Screen name="capture" options={{ title: "Capture", presentation: "modal" }} />
          {/* Where the share sheet lands. Also open without a session: the note waits on the phone. */}
          <Stack.Screen name="share" options={{ title: "Add to your log", presentation: "modal" }} />
        </Stack>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
