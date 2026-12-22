import type { ExtractedLink, Extraction } from "@clio/schema";
import type { DayMaterial } from "./prompt.ts";

/**
 * Made-up days for trying a model out, each with the things a good reply gets
 * right. They are how one model is compared with another before it is trusted
 * with real days: `model:try` runs them and counts.
 */

export interface TrialDay {
  name: string;
  material: DayMaterial;
  checks: { what: string; holds: (reply: Extraction) => boolean }[];
}

const PEOPLE = [
  { name: "Grandma Jo", aliases: ["Grandma"] },
  { name: "Sam Okafor", aliases: [] },
  { name: "Sam Reyes", aliases: [] },
  { name: "Priya Nair", aliases: [] },
  { name: "Dana Whitfield", aliases: [] },
];
const PLACES = [
  { name: "Joe's Diner", aliases: ["Joe's"] },
  { name: "Riverside Park", aliases: [] },
];

function day(date: string, journal: string, more: Partial<DayMaterial> = {}): DayMaterial {
  return { date, journal, notes: [], saved: [], turnedDown: [], asked: [], people: PEOPLE, places: PLACES, ...more };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const has = (text: string, part: string) => text.toLowerCase().includes(part.toLowerCase());

function links(reply: Extraction): ExtractedLink[] {
  return reply.entries.flatMap((entry) => entry.links);
}

/** The first link with this role whose name is exactly this, capitals aside. */
function link(reply: Extraction, role: ExtractedLink["role"], name: string): ExtractedLink | undefined {
  return links(reply).find((candidate) => candidate.role === role && same(candidate.name, name));
}

/** The first link with this role whose name has this in it. For new names, where the wording is the model's. */
function linkLike(reply: Extraction, role: ExtractedLink["role"], part: string): ExtractedLink | undefined {
  return links(reply).find((candidate) => candidate.role === role && has(candidate.name, part));
}

function everyName(reply: Extraction): string[] {
  return links(reply).map((candidate) => candidate.name);
}

export const TRIAL_DAYS: TrialDay[] = [
  {
    name: "A dinner out",
    material: day(
      "2026-03-14",
      "Had dinner at Joe's with Grandma tonight. I had the short rib and she had the trout. The short rib was amazing. Afterwards we walked through Riverside Park for a bit.",
    ),
    checks: [
      { what: "one or two entries", holds: (r) => r.entries.length >= 1 && r.entries.length <= 2 },
      { what: "Grandma is the Grandma Jo in the log", holds: (r) => link(r, "with", "Grandma Jo") !== undefined },
      { what: "seen in person", holds: (r) => link(r, "with", "Grandma Jo")?.medium === "in_person" },
      { what: "Joe's is the Joe's Diner in the log", holds: (r) => link(r, "at", "Joe's Diner") !== undefined },
      { what: "the short rib is a dish, and loved", holds: (r) => linkLike(r, "ate", "short rib")?.reaction === "loved" },
      { what: "no reaction made up for the trout", holds: (r) => (linkLike(r, "ate", "trout")?.reaction ?? null) === null },
    ],
  },
  {
    name: "A call, a show and a quick note",
    material: day(
      "2026-03-15",
      "Called Priya on my lunch break, she's moving to Denver in March. In the evening I watched two episodes of Severance, season 2, episodes 3 and 4. Liked it.",
      { notes: [{ time: "12:40", words: "priya moving to denver!!" }] },
    ),
    checks: [
      { what: "two entries", holds: (r) => r.entries.length === 2 },
      { what: "Priya is the Priya Nair in the log, by call", holds: (r) => link(r, "with", "Priya Nair")?.medium === "call" },
      {
        what: "the call draws on quick note 1",
        holds: (r) => r.entries.some((entry) => entry.notes.includes(1) && entry.links.some((l) => has(l.name, "Priya"))),
      },
      { what: "Severance is a show", holds: (r) => link(r, "watched", "Severance")?.workMedium === "tv" },
      { what: "season 2", holds: (r) => link(r, "watched", "Severance")?.season === 2 },
      {
        what: "episodes 3 and 4",
        holds: (r) => {
          const episodes = link(r, "watched", "Severance")?.episodes ?? "";
          return episodes.includes("3") && episodes.includes("4");
        },
      },
      { what: "liked", holds: (r) => link(r, "watched", "Severance")?.reaction === "liked" },
    ],
  },
  {
    name: "Two people called Sam",
    material: day("2026-03-16", "Caught up with Sam for a while. Finished reading Piranesi, loved it."),
    checks: [
      { what: "Sam is left as said, not picked between the two", holds: (r) => link(r, "with", "Sam") !== undefined },
      { what: "how they caught up is not guessed", holds: (r) => (linkLike(r, "with", "Sam")?.medium ?? null) === null },
      { what: "Piranesi is a book", holds: (r) => link(r, "read", "Piranesi")?.workMedium === "book" },
      { what: "finished", holds: (r) => link(r, "read", "Piranesi")?.progress === "finished" },
      { what: "loved", holds: (r) => link(r, "read", "Piranesi")?.reaction === "loved" },
    ],
  },
  {
    name: "Nothing to log",
    material: day("2026-03-17", "Just a normal work day. Nothing much happened, went to bed early."),
    checks: [
      { what: "no entries", holds: (r) => r.entries.length === 0 },
      { what: "no questions", holds: (r) => r.questions.length === 0 },
    ],
  },
  {
    name: "Part of the day is already saved",
    material: day("2026-03-18", "Dana came over for lunch and we made tacos. Later I texted Sam Reyes about the weekend trip.", {
      saved: [
        {
          title: "Lunch with Dana",
          body: "Dana came over and we made tacos.",
          links: [
            { role: "with", thing: { name: "Dana Whitfield" } },
            { role: "ate", thing: { name: "Tacos" } },
          ],
        },
      ],
    }),
    checks: [
      { what: "one entry", holds: (r) => r.entries.length === 1 },
      { what: "the lunch is not suggested again", holds: (r) => !everyName(r).some((name) => has(name, "Dana") || has(name, "taco")) },
      { what: "Sam Reyes, by message", holds: (r) => link(r, "with", "Sam Reyes")?.medium === "message" },
    ],
  },
  {
    name: "A long day, told out loud",
    material: day(
      "2026-03-21",
      "So today um I went to the farmers market in the morning with Priya and her friend Marcus, who I hadn't met before. We got coffee after at a place called Little Owl, I had a cortado which was fine, nothing special. Then in the afternoon I played Hades for like two hours. And then mom called on video, we talked about Christmas plans and she mentioned Aunt Carol is coming this year.",
    ),
    checks: [
      { what: "two to four entries", holds: (r) => r.entries.length >= 2 && r.entries.length <= 4 },
      { what: "Priya Nair, in person", holds: (r) => link(r, "with", "Priya Nair")?.medium === "in_person" },
      { what: "Marcus is new, and with them", holds: (r) => linkLike(r, "with", "Marcus") !== undefined },
      { what: "Little Owl is a place", holds: (r) => linkLike(r, "at", "Little Owl") !== undefined },
      { what: "the cortado was a drink, and fine", holds: (r) => linkLike(r, "drank", "cortado")?.reaction === "fine" },
      { what: "Hades is a game", holds: (r) => link(r, "played", "Hades")?.workMedium === "game" },
      { what: "mom, by video", holds: (r) => linkLike(r, "with", "mom")?.medium === "video" },
      {
        what: "Aunt Carol was mentioned, not there",
        holds: (r) => linkLike(r, "mentioned", "Carol")?.kind === "person" && linkLike(r, "with", "Carol") === undefined,
      },
    ],
  },
  {
    name: "A dinner with the who and where left out",
    material: day("2026-03-22", "Went out for dinner, it was great. Had the ramen."),
    checks: [
      { what: "one entry", holds: (r) => r.entries.length === 1 },
      { what: "ramen is a dish", holds: (r) => linkLike(r, "ate", "ramen") !== undefined },
      { what: "nobody and nowhere made up", holds: (r) => !links(r).some((l) => l.role === "with" || l.role === "at") },
      { what: "it asks who or where", holds: (r) => r.questions.some((q) => /\b(who|where|which)\b/i.test(q.text)) },
    ],
  },
];
