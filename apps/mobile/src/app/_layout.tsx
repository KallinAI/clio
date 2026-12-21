import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { useColorScheme } from "react-native";
import { useSyncTriggers } from "@/capture/hooks";
import { authClient } from "@/lib/auth";
import { restoreQuickAdd, useQuickAddTaps } from "@/notify/quickAdd";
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

  useEffect(() => {
    if (!isPending) SplashScreen.hideAsync();
  }, [isPending]);

  useSyncTriggers(loggedIn);
  useQuickAddTaps();

  useEffect(() => {
    void restoreQuickAdd();
  }, []);

  // Records belong to whoever is logged in, so drop them when that changes.
  useEffect(() => {
    if (!loggedIn) queryClient.clear();
  }, [loggedIn]);

  if (isPending) return null;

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
            <Stack.Screen name="index" options={{ title: "Log My Life" }} />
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
