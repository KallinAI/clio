import { z } from "zod";
import { THING_KINDS, type ThingKind } from "./things.ts";

/** A link connects an entry to a thing. The role says how. */
export const LINK_ROLES = [
  "at",
  "with",
  "ate",
  "drank",
  "watched",
  "read",
  "listened",
  "played",
  "mentioned",
] as const;
export type LinkRole = (typeof LINK_ROLES)[number];
export const linkRole = z.enum(LINK_ROLES);

/** How you were with someone. Only "in_person" counts as seeing them. */
export const CONTACT_MEDIA = ["in_person", "call", "video", "message", "unknown"] as const;
export type ContactMedium = (typeof CONTACT_MEDIA)[number];

export const REACTIONS = ["loved", "liked", "fine", "disliked"] as const;
export type Reaction = (typeof REACTIONS)[number];

export const PROGRESS = ["started", "continued", "finished", "abandoned"] as const;
export type Progress = (typeof PROGRESS)[number];

const WORK_ROLES: readonly LinkRole[] = ["watched", "read", "listened", "played"];

/** Which kinds of thing each role may point at. */
export const ROLE_TARGET_KINDS: Record<LinkRole, readonly ThingKind[]> = {
  at: ["place"],
  with: ["person"],
  ate: ["dish"],
  drank: ["dish"],
  watched: ["work"],
  read: ["work"],
  listened: ["work"],
  played: ["work"],
  mentioned: THING_KINDS,
};

/** Where the assistant took it from when your words do not say it. */
export const LINK_SOURCES = ["photos", "calendar"] as const;
export type LinkSource = (typeof LINK_SOURCES)[number];

export const linkDetail = z.strictObject({
  medium: z.enum(CONTACT_MEDIA).optional(),
  reaction: z.enum(REACTIONS).optional(),
  progress: z.enum(PROGRESS).optional(),
  season: z.number().int().positive().optional(),
  /** Free text so "3", "3-5" and "finale" all fit. */
  episodes: z.string().min(1).optional(),
  /** print, ebook, audiobook, theater, streaming and so on. */
  format: z.string().min(1).optional(),
  /** Who was there and where, by your photos or your calendar. Without it, it is what you said. */
  from: z.enum(LINK_SOURCES).optional(),
});
export type LinkDetail = z.infer<typeof linkDetail>;

/** Rules that depend on the role. Returns one message per problem; empty means valid. */
export function linkDetailProblems(role: LinkRole, detail: LinkDetail | undefined): string[] {
  const problems: string[] = [];
  const d = detail ?? {};
  if (role === "with" && d.medium === undefined) {
    problems.push('a "with" link must state detail.medium (in_person, call, video, message or unknown)');
  }
  if (role !== "with" && d.medium !== undefined) {
    problems.push('detail.medium is only allowed on a "with" link');
  }
  if (d.from !== undefined && role !== "with" && role !== "at") {
    problems.push('detail.from is only allowed on a "with" or an "at" link');
  }
  if (!WORK_ROLES.includes(role)) {
    for (const key of ["progress", "season", "episodes", "format"] as const) {
      if (d[key] !== undefined) problems.push(`detail.${key} is only allowed on watched, read, listened or played links`);
    }
  }
  return problems;
}
