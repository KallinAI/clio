import type { CheckedReply, ExtractedLink } from "@clio/schema";
import type { DayMaterial } from "./prompt.ts";

/**
 * Made-up days for trying a model out, each with the things a good reply gets
 * right. They are how one model is compared with another before it is trusted
 * with real days: `model:try` runs them and counts.
 */

export interface TrialDay {
  name: string;
  material: DayMaterial;
  checks: { what: string; holds: (reply: CheckedReply) => boolean }[];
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
  return { date, journal, notes: [], photos: [], saved: [], turnedDown: [], asked: [], people: PEOPLE, places: PLACES, tags: ["birthday", "trip"], ...more };
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const has = (text: string, part: string) => text.toLowerCase().includes(part.toLowerCase());

function links(reply: CheckedReply): ExtractedLink[] {
  return reply.entries.flatMap((entry) => entry.links);
}

/** The first link with this role whose name is exactly this, capitals aside. */
function link(reply: CheckedReply, role: ExtractedLink["role"], name: string): ExtractedLink | undefined {
  return links(reply).find((candidate) => candidate.role === role && same(candidate.name, name));
}

/** The first link with this role whose name has this in it. For new names, where the wording is the model's. */
function linkLike(reply: CheckedReply, role: ExtractedLink["role"], part: string): ExtractedLink | undefined {
  return links(reply).find((candidate) => candidate.role === role && has(candidate.name, part));
}

/** The groups of photos the entry with this in its title or its links draws on. */
function photosOf(reply: CheckedReply, part: string): number[] {
  return reply.entries.find((entry) => has(entry.title, part) || entry.links.some((one) => has(one.name, part)))?.photos ?? [];
}

const inAustin = { located: true, places: [], area: "Austin, Texas", people: [] };

function everyName(reply: CheckedReply): string[] {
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
  {
    name: "Three things, told out of order",
    material: day(
      "2026-03-25",
      "Had dinner with Grandma at Joe's, I had the short rib and it was amazing. Before that I called my friend Marcus, he just got a new job in Denver. Finished watching season 2 of Severance, loved it.",
      { notes: [{ time: "19:12", words: "short rib at joes, wow" }] },
    ),
    checks: [
      { what: "three entries", holds: (r) => r.entries.length === 3 },
      { what: "dinner with Grandma Jo at Joe's Diner", holds: (r) => r.entries.some((entry) => entry.links.some((l) => same(l.name, "Grandma Jo")) && entry.links.some((l) => same(l.name, "Joe's Diner"))) },
      { what: "the short rib, loved", holds: (r) => linkLike(r, "ate", "short rib")?.reaction === "loved" },
      { what: "Marcus, by call", holds: (r) => linkLike(r, "with", "Marcus")?.medium === "call" },
      { what: "Severance is a show, season 2", holds: (r) => link(r, "watched", "Severance")?.workMedium === "tv" && link(r, "watched", "Severance")?.season === 2 },
      { what: "Severance, loved", holds: (r) => link(r, "watched", "Severance")?.reaction === "loved" },
      { what: "it does not ask about what was told", holds: (r) => !r.questions.some((q) => /\b(watch|eat|dinner|call)/i.test(q.text)) },
    ],
  },
  {
    name: "The same dinner, with photos that show who and where",
    material: day("2026-03-23", "Went out for dinner, it was great. Had the ramen.", {
      photos: [
        { ...inAustin, time: "12:10 to 12:25", what: "2 photos", places: ["Riverside Park"] },
        { ...inAustin, time: "19:05 to 20:40", what: "6 photos", places: ["Joe's Diner"], people: ["Priya Nair"] },
      ],
    }),
    checks: [
      { what: "one entry, and none for the park", holds: (r) => r.entries.length === 1 && link(r, "at", "Riverside Park") === undefined },
      { what: "the evening's photos are of the dinner", holds: (r) => same(String(photosOf(r, "ramen")), "2") },
      { what: "at Joe's Diner, from the photos", holds: (r) => link(r, "at", "Joe's Diner") !== undefined },
      { what: "with Priya Nair, in person", holds: (r) => link(r, "with", "Priya Nair")?.medium === "in_person" },
      { what: "it does not ask what the photos show", holds: (r) => !r.questions.some((q) => /^(who|where)\b/i.test(q.text)) },
    ],
  },
  {
    name: "Photos of something they did not tell about",
    material: day("2026-03-24", "Called Grandma in the morning. In the evening I finished reading Piranesi, loved it.", {
      photos: [{ ...inAustin, time: "15:20 to 15:45", what: "4 photos", people: ["Dana Whitfield"] }],
    }),
    checks: [
      { what: "two entries", holds: (r) => r.entries.length === 2 },
      { what: "neither gets the photos", holds: (r) => r.entries.every((entry) => entry.photos.length === 0) },
      { what: "nobody and nowhere from the photos", holds: (r) => !everyName(r).some((name) => has(name, "Dana") || has(name, "Austin")) },
      { what: "Grandma Jo, by call", holds: (r) => link(r, "with", "Grandma Jo")?.medium === "call" },
    ],
  },
  {
    name: "A new place, a day out and photos of both",
    material: day(
      "2026-03-28",
      "Tried a new coffee place with Sam this morning, Little Owl. Had a cortado, loved it. After that we drove out to Hamilton Pool and swam for a while. Watched Arrival at home at night.",
      {
        photos: [
          { ...inAustin, time: "09:40 to 10:05", what: "3 photos", people: ["Sam Reyes"] },
          { ...inAustin, time: "12:30 to 14:50", what: "11 photos and 2 videos", area: "Dripping Springs, Texas", people: ["Sam Reyes"] },
        ],
      },
    ),
    checks: [
      { what: "three entries", holds: (r) => r.entries.length === 3 },
      { what: "the morning's photos are of the coffee", holds: (r) => same(String(photosOf(r, "Little Owl")), "1") },
      { what: "the afternoon's are of the swim", holds: (r) => same(String(photosOf(r, "Hamilton Pool")), "2") },
      { what: "the film gets none", holds: (r) => photosOf(r, "Arrival").length === 0 },
      { what: "the photos settle which Sam", holds: (r) => link(r, "with", "Sam Reyes") !== undefined && link(r, "with", "Sam") === undefined },
      { what: "no town made into a place", holds: (r) => !everyName(r).some((name) => has(name, "Texas") || same(name, "Austin")) },
      { what: "the cortado is a drink, and loved", holds: (r) => linkLike(r, "drank", "cortado")?.reaction === "loved" },
    ],
  },
];
