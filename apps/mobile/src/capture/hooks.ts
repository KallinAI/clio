import * as Network from "expo-network";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { registerBackgroundSync } from "./background";
import { currentLocation } from "./location";
import { queue } from "./queue";
import type { LocalNote } from "./types";

/** Sends waiting notes when the app opens, comes back to the front, or gets a connection. */
export function useSyncTriggers(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || !queue.worksOffline) return;
    void queue.sync();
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
  }, [enabled]);
}

/** The phone's own notes, kept up to date. */
export function useLocalNotes(): LocalNote[] {
  const [notes, setNotes] = useState<LocalNote[]>([]);
  useEffect(() => {
    let active = true;
    const load = () => {
      queue
        .list()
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
  }, []);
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
