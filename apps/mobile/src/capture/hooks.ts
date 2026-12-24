import * as Network from "expo-network";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { registerBackgroundSync } from "./background";
import { currentLocation } from "./location";
import { queue } from "./queue";
import type { LocalNote } from "./types";

/** Sends waiting notes when the app opens, comes back to the front, or gets a connection. `login` is null while nobody is logged in. */
export function useSyncTriggers(login: { account: string; token: string } | null): void {
  const { account, token } = login ?? {};
  useEffect(() => {
    if (!account || !token || !queue.worksOffline) return;
    // Whose login it is comes first, so that what they saved with an earlier one is sent as well.
    void queue
      .loggedInAs(account, token)
      .catch(() => undefined)
      .then(() => queue.sync());
    void registerBackgroundSync();
    const appState = AppState.addEventListener("change", (state) => {
      if (state === "active") void queue.sync();
    });
    const network = Network.addNetworkStateListener((state) => {
      if (state.isInternetReachable !== false && state.isConnected) void queue.sync();
    });
    return () => {
      appState.remove();
      network.remove();
    };
  }, [account, token]);
}

/** Your notes that are on this phone, kept up to date. */
export const useLocalNotes = (): LocalNote[] => useNotes("list");

/** Notes on this phone that may be yours, and nobody can say. */
export const useUnclaimedNotes = (): LocalNote[] => useNotes("unclaimed");

function useNotes(which: "list" | "unclaimed"): LocalNote[] {
  const [notes, setNotes] = useState<LocalNote[]>([]);
  useEffect(() => {
    let active = true;
    const load = () => {
      queue[which]()
        .then((list) => {
          if (active) setNotes(list);
        })
        .catch(() => undefined);
    };
    load();
    const stop = queue.subscribe(load);
    return () => {
      active = false;
      stop();
    };
  }, [which]);
  return notes;
}

/**
 * What goes with something captured: where you are, or the day it is about when
 * that is an earlier one, which where you are now says nothing about. The
 * location is looked up as soon as a capture screen opens, so it is usually
 * known by the time something is saved. Saving never waits long for it.
 */
export function useWhereAndWhen(day: string | undefined): () => Promise<{ day: string } | { location: Awaited<ReturnType<typeof currentLocation>> }> {
  const lookup = useRef<ReturnType<typeof currentLocation> | null>(null);
  if (!lookup.current && !day) lookup.current = currentLocation();
  return async () => {
    if (day) return { day };
    const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), 400));
    return { location: await Promise.race([lookup.current ?? Promise.resolve(null), late]) };
  };
}
