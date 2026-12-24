import type { EntryDTO, LogAllDTO } from "@forget-me-not/schema";
import { useIsFocused } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import { BackHandler, Platform } from "react-native";
import { countPhotos, formatDate } from "./format";

/** Entries under the month they are from. One known only by its year stands under the year. */
export function byMonth<Its extends { date: string }>(entries: readonly Its[]): { month: string; entries: Its[] }[] {
  const groups: { month: string; entries: Its[] }[] = [];
  for (const entry of entries) {
    const month = entry.date.slice(0, 7);
    const last = groups.at(-1);
    if (last?.month === month) last.entries.push(entry);
    else groups.push({ month, entries: [entry] });
  }
  return groups;
}

/** Every entry of each month, by their ids. Where more fit than can be picked, the last month may not be all there, and is left out. */
export function wholeMonths({ entries, more }: LogAllDTO): Map<string, string[]> {
  const months = byMonth(entries);
  return new Map((more ? months.slice(0, -1) : months).map(({ month, entries: its }) => [month, its.map(({ id }) => id)]));
}

/** An entry in a line or two: how it starts, then when it was, who and where, its photos and its tags. */
export function lineOf({ title, body, date, links, tags, sources }: EntryDTO): { name: string; rest: string[] } {
  const names = [...new Set(links.filter(({ role }) => role !== "mentioned").map(({ thing }) => thing.name))].join(", ");
  const files = [...sources.photos, ...sources.media, ...sources.notes.flatMap(({ media }) => media)];
  const count = (kind: string) => files.filter((file) => file.kind === kind).length;
  return {
    name: title ?? body ?? (names || "An entry without words"),
    rest: [formatDate(date), names, countPhotos({ photos: count("photo"), videos: count("video") }), tags.map((tag) => `#${tag}`).join(" ")].filter(Boolean),
  };
}

/** While something is going on, Android's way back ends that first, and only then leaves the page. */
export function useBackEnds(goingOn: boolean, end: () => void) {
  const showing = useIsFocused();
  const back = useEffectEvent(end);
  useEffect(() => {
    if (Platform.OS !== "android" || !goingOn || !showing) return;
    const listening = BackHandler.addEventListener("hardwareBackPress", () => {
      back();
      return true;
    });
    return () => listening.remove();
  }, [goingOn, showing]);
}
