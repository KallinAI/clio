import { Fraunces_500Medium } from "@expo-google-fonts/fraunces/500Medium";
import { SourceSerif4_400Regular } from "@expo-google-fonts/source-serif-4/400Regular";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useFonts } from "expo-font";
import { DarkTheme, DefaultTheme, Stack, ThemeProvider, usePathname } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { Navigation, useDesktop } from "@/components/Navigation";
import { useSyncTriggers } from "@/capture/hooks";
import { queue } from "@/capture/queue";
import { authClient } from "@/lib/auth";
import { refreshLog } from "@/lib/refresh";
import { refreshEvening } from "@/notify/evening";
import { restoreQuickAdd } from "@/notify/quickAdd";
import { useNotificationTaps } from "@/notify/taps";
import { display, ReadingLight, useReadingLight, walnut } from "@/lib/theme";

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

export default function RootLayout() {
  return <QueryClientProvider client={queryClient}><App /></QueryClientProvider>;
}

function App() {
  const light = useReadingLight();
  const { theme } = light;
  const path = usePathname();
  const desktop = useDesktop();
  const [loaded, fontError] = useFonts({ Fraunces_500Medium, SourceSerif4_400Regular });
  const { data: session, isPending } = authClient.useSession();
  const loggedIn = Boolean(session);

  // Only the first login check holds the app back. The check runs again every time
  // you come back to the page, and blanking the app then would rebuild the login
  // screen and lose the code step while you were fetching the code from your email.
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (isPending || (!loaded && !fontError)) return;
    setChecked(true);
    SplashScreen.hideAsync();
  }, [isPending, loaded, fontError]);

  useSyncTriggers(session ? { account: session.user.id, token: session.session.token } : null);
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
    if (!loggedIn) {
      queryClient.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== "on this phone" || queryKey[1] !== "appearance" });
      queryClient.getMutationCache().clear();
    }
  }, [loggedIn]);

  if (!checked) return null;

  return (
    <ReadingLight.Provider value={light}>
      <ThemeProvider value={theme.dark ? DarkTheme : DefaultTheme}>
        <StatusBar style={!desktop || theme.dark || path === "/login" ? "light" : "dark"} />
        <Navigation loggedIn={loggedIn}>
          <Stack
            screenOptions={{
              headerStyle: { backgroundColor: desktop ? theme.paper : walnut.base },
              headerTintColor: desktop ? theme.text : walnut.ink,
              headerTitleStyle: { fontFamily: display, fontSize: 22, fontWeight: "normal" },
              headerShadowVisible: false,
              contentStyle: { backgroundColor: theme.background },
            }}
          >
            <Stack.Protected guard={loggedIn}>
              <Stack.Screen name="index" options={{ title: "Forget Me Not", headerShown: false }} />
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
        </Navigation>
      </ThemeProvider>
    </ReadingLight.Provider>
  );
}
