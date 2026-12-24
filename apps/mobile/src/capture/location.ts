import type { NoteLocation } from "@forget-me-not/schema";

/** The browser version adds no location. The phone version is location.native.ts. */
export async function currentLocation(): Promise<NoteLocation | null> {
  return null;
}

export async function locationPermission(): Promise<"granted" | "denied" | "undetermined"> {
  return "denied";
}

export async function askForLocation(): Promise<boolean> {
  return false;
}
