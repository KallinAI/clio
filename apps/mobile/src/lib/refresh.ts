import type { QueryClient } from "@tanstack/react-query";

/** What a page shows about the entries themselves, and what is around them. */
const ENTRIES = ["day", "questions"];
const AROUND = ["days", "log", "things", "thing", "entry", "photos", "events", "connections", "lookup"];

/**
 * Has everything that an entry can change read again. Done once the entries on
 * screen are up to date: the rest may take longer, because it asks other services too.
 */
export function refreshLog(client: QueryClient): Promise<unknown> {
  for (const key of AROUND) void client.invalidateQueries({ queryKey: [key] });
  return Promise.all(ENTRIES.map((key) => client.invalidateQueries({ queryKey: [key] })));
}
