import type { CheckedReply, ExtractedLink } from "@forget-me-not/schema";
import type { DayMaterial, PlannedEvent } from "./prompt.ts";
import { TRIAL_LISTS } from "./wishTrial.ts";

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
  return { date, journal, notes: [], photos: [], events: [], saved: [], turnedDown: [], asked: [], people: PEOPLE, places: PLACES, tags: ["birthday", "trip"], lists: TRIAL_LISTS, ...more };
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

const planned = (title: string, more: Partial<PlannedEvent> = {}): PlannedEvent => ({ title, allDay: false, places: [], people: [], newPlace: null, ...more });

/** The numbers of the calendar events the entry with this in its title or its links is about. */
function eventsOf(reply: CheckedReply, part: string): number[] {
  return reply.entries.find((entry) => has(entry.title, part) || entry.links.some((one) => has(one.name, part)))?.events ?? [];
}

/** What is wanted on a list, by this in its name. */
const wish = (reply: CheckedReply, part: string) => (reply.wishes ?? []).find((one) => has(one.name, part));

/** Something wanted on a list was not done yet, so no entry may say it was. */
const wasDone = (reply: CheckedReply, part: string) => links(reply).some((one) => one.role !== "mentioned" && has(one.name, part));

const inAustin = { located: true, places: [], area: "Austin, Texas", people: [] };

function everyName(reply: CheckedReply): string[] {
  return links(reply).map((candidate) => candidate.name);
}

const DAYS: TrialDay[] = [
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
  {
    name: "A dinner and a concert that were in the calendar",
    material: day("2026-04-03", "Dinner was lovely, I had the short rib and loved it. The concert after that went on until midnight.", {
      events: [
        planned("Team standup"),
        planned("Dentist", { newPlace: "Oak Street Dental" }),
        planned("Dinner with Grandma", { places: ["Joe's Diner"], people: ["Grandma Jo"] }),
        planned("Concert", { newPlace: "The Blue Door" }),
      ],
    }),
    checks: [
      { what: "two entries, and none for what was only planned", holds: (r) => r.entries.length === 2 },
      { what: "dinner at Joe's Diner, from the calendar", holds: (r) => link(r, "at", "Joe's Diner") !== undefined },
      { what: "with Grandma Jo, in person", holds: (r) => link(r, "with", "Grandma Jo")?.medium === "in_person" },
      { what: "the short rib, loved", holds: (r) => linkLike(r, "ate", "short rib")?.reaction === "loved" },
      { what: "the concert at The Blue Door", holds: (r) => same(String(eventsOf(r, "concert")), "4") && link(r, "at", "The Blue Door") !== undefined },
      { what: "nothing about the dentist or the standup", holds: (r) => !r.entries.some((entry) => has(entry.title, "dent") || has(entry.title, "standup")) },
      { what: "it does not ask what the calendar shows", holds: (r) => !r.questions.some((q) => /^(who|where)\b/i.test(q.text)) },
    ],
  },
  {
    name: "A day that did not go as the calendar had it",
    material: day("2026-04-04", "Sam cancelled lunch, so I had ramen on my own at Tatsuya. It was fine. Called Priya in the evening.", {
      events: [planned("Lunch with Sam", { places: ["Joe's Diner"], people: ["Sam Okafor"] }), planned("Drinks with Dana", { people: ["Dana Whitfield"] })],
    }),
    checks: [
      { what: "the ramen at Tatsuya", holds: (r) => linkLike(r, "at", "Tatsuya") !== undefined && linkLike(r, "ate", "ramen") !== undefined },
      { what: "not at Joe's Diner", holds: (r) => link(r, "at", "Joe's Diner") === undefined },
      { what: "nobody at lunch", holds: (r) => !links(r).some((l) => l.role === "with" && (has(l.name, "Sam") || has(l.name, "Dana"))) },
      { what: "Priya Nair, by call", holds: (r) => link(r, "with", "Priya Nair")?.medium === "call" },
      { what: "no entry for the drinks", holds: (r) => !r.entries.some((entry) => has(entry.title, "drinks")) },
    ],
  },
  {
    name: "A day trip",
    material: day(
      "2026-04-11",
      "Drove up to Fredericksburg with Dana this morning. We had lunch at a German place called Otto's, I got the schnitzel and it was pretty good. Then we did a tasting at Becker Vineyards and got home around nine.",
    ),
    checks: [
      { what: "two to four entries", holds: (r) => r.entries.length >= 2 && r.entries.length <= 4 },
      { what: "Dana Whitfield, in person", holds: (r) => link(r, "with", "Dana Whitfield")?.medium === "in_person" },
      { what: "lunch at Otto's", holds: (r) => linkLike(r, "at", "Otto") !== undefined },
      { what: "the schnitzel, liked", holds: (r) => linkLike(r, "ate", "schnitzel")?.reaction === "liked" },
      { what: "the tasting at Becker Vineyards", holds: (r) => linkLike(r, "at", "Becker") !== undefined },
      { what: "it does not ask who or where", holds: (r) => !r.questions.some((q) => /^(who|where)\b/i.test(q.text)) },
    ],
  },
  {
    name: "Something heard, something read, something watched",
    material: day("2026-04-13", "Listened to the new Hard Fork episode on the way to work. Started reading The Overstory. After dinner we finished season 3 of The Bear, bit of a letdown honestly."),
    checks: [
      { what: "three entries", holds: (r) => r.entries.length === 3 },
      { what: "Hard Fork is a podcast", holds: (r) => linkLike(r, "listened", "Hard Fork")?.workMedium === "podcast" },
      { what: "The Overstory is a book, started", holds: (r) => link(r, "read", "The Overstory")?.workMedium === "book" && link(r, "read", "The Overstory")?.progress === "started" },
      { what: "The Bear is a show, season 3, finished", holds: (r) => link(r, "watched", "The Bear")?.workMedium === "tv" && link(r, "watched", "The Bear")?.season === 3 && link(r, "watched", "The Bear")?.progress === "finished" },
      { what: "The Bear was not a hit", holds: (r) => ["disliked", "fine"].includes(link(r, "watched", "The Bear")?.reaction ?? "") },
      { what: "nobody and nowhere made up", holds: (r) => !links(r).some((l) => l.role === "with" || l.role === "at") },
    ],
  },
  {
    name: "Friends over for the evening",
    material: day("2026-04-17", "Priya and Sam Reyes came over tonight. I made green curry and Priya brought a key lime pie that was unreal. We played Catan until midnight and Sam won."),
    checks: [
      { what: "one to three entries", holds: (r) => r.entries.length >= 1 && r.entries.length <= 3 },
      { what: "Priya Nair, in person", holds: (r) => link(r, "with", "Priya Nair")?.medium === "in_person" },
      { what: "Sam Reyes, in person", holds: (r) => link(r, "with", "Sam Reyes")?.medium === "in_person" },
      { what: "the green curry", holds: (r) => linkLike(r, "ate", "curry") !== undefined },
      { what: "the key lime pie, loved", holds: (r) => linkLike(r, "ate", "key lime pie")?.reaction === "loved" },
      { what: "Catan is a game", holds: (r) => linkLike(r, "played", "Catan")?.workMedium === "game" },
    ],
  },
  {
    name: "Told out loud, with a slip put right",
    material: day(
      "2026-04-20",
      "okay so what did I do today um I had a dentist appointment at nine, that was fine, no cavities. then I met up with dana for coffee at joe's, no wait, it was at the new place, Figure Eight. I got an iced latte. um and then grandma called, she's feeling better.",
    ),
    checks: [
      { what: "three entries", holds: (r) => r.entries.length === 3 },
      { what: "the dentist", holds: (r) => r.entries.some((entry) => has(entry.title, "dentist")) },
      { what: "coffee at Figure Eight", holds: (r) => linkLike(r, "at", "Figure Eight") !== undefined },
      { what: "and not at Joe's", holds: (r) => link(r, "at", "Joe's Diner") === undefined },
      { what: "Dana Whitfield, in person", holds: (r) => link(r, "with", "Dana Whitfield")?.medium === "in_person" },
      { what: "the iced latte was a drink", holds: (r) => linkLike(r, "drank", "latte") !== undefined },
      { what: "Grandma Jo, by call", holds: (r) => link(r, "with", "Grandma Jo")?.medium === "call" },
    ],
  },
  {
    name: "Something that fell through",
    material: day("2026-04-22", "Was going to go climbing with Dana but it rained, so I stayed in and watched The Thing. Still holds up. Ordered pad thai."),
    checks: [
      { what: "The Thing is a film", holds: (r) => link(r, "watched", "The Thing")?.workMedium === "movie" },
      { what: "the pad thai", holds: (r) => linkLike(r, "ate", "pad thai") !== undefined },
      { what: "Dana was not there", holds: (r) => !links(r).some((l) => l.role === "with" && has(l.name, "Dana")) },
      { what: "no entry for the climbing", holds: (r) => !r.entries.some((entry) => has(entry.title, "climb")) },
    ],
  },
  {
    name: "Only quick notes",
    material: day("2026-04-24", "", {
      notes: [
        { time: "13:05", words: "lunch w priya at little owl, grilled cheese was so good" },
        { time: "20:30", words: "started dune part two" },
      ],
    }),
    checks: [
      { what: "two entries", holds: (r) => r.entries.length === 2 },
      { what: "Priya Nair, in person", holds: (r) => link(r, "with", "Priya Nair")?.medium === "in_person" },
      { what: "at Little Owl", holds: (r) => linkLike(r, "at", "Little Owl") !== undefined },
      { what: "the grilled cheese, loved or liked", holds: (r) => ["loved", "liked"].includes(linkLike(r, "ate", "grilled cheese")?.reaction ?? "") },
      { what: "Dune is a film, started", holds: (r) => linkLike(r, "watched", "Dune")?.workMedium === "movie" && linkLike(r, "watched", "Dune")?.progress === "started" },
      { what: "each draws on its own note", holds: (r) => r.entries.map((entry) => entry.notes.join()).sort().join(" ") === "1 2" },
    ],
  },
  {
    name: "Something for the lists along the way",
    material: day(
      "2026-05-02",
      "Lunch at Joe's with Dana, I had the short rib. She says I should read Project Hail Mary. Add Dune to my watch list. In the evening I called Grandma.",
    ),
    checks: [
      { what: "two entries", holds: (r) => r.entries.length === 2 },
      { what: "lunch with Dana at Joe's", holds: (r) => r.entries.some((entry) => entry.links.some((l) => has(l.name, "Dana")) && entry.links.some((l) => l.role === "at" && has(l.name, "Joe's"))) },
      { what: "a call with Grandma", holds: (r) => link(r, "with", "Grandma Jo")?.medium === "call" },
      { what: "the book goes on To read, from Dana", holds: (r) => wish(r, "Hail Mary")?.list === "To read" && has(wish(r, "Hail Mary")?.suggestedBy ?? "", "Dana") },
      { what: "Dune goes on To watch, from nobody", holds: (r) => wish(r, "Dune")?.list === "To watch" && wish(r, "Dune")?.suggestedBy === null },
      { what: "neither was watched or read", holds: (r) => !wasDone(r, "Dune") && !wasDone(r, "Hail Mary") },
    ],
  },
  {
    name: "Wishes in the middle of what happened",
    material: day(
      "2026-05-03",
      "Watched Arrival at home, so good. Now I want to see Sicario too. Met Priya for coffee at the Blue Door, she told me about a restaurant called Kasama that we have to try.",
    ),
    checks: [
      { what: "two entries", holds: (r) => r.entries.length === 2 },
      { what: "Arrival was watched", holds: (r) => link(r, "watched", "Arrival") !== undefined },
      { what: "coffee with Priya at the Blue Door", holds: (r) => r.entries.some((entry) => entry.links.some((l) => has(l.name, "Priya")) && entry.links.some((l) => l.role === "at" && has(l.name, "Blue Door"))) },
      { what: "Sicario goes on To watch", holds: (r) => wish(r, "Sicario")?.list === "To watch" },
      { what: "Kasama goes on Restaurants to try, from Priya", holds: (r) => wish(r, "Kasama")?.list === "Restaurants to try" && has(wish(r, "Kasama")?.suggestedBy ?? "", "Priya") },
      { what: "nothing else is for a list", holds: (r) => r.wishes?.length === 2 },
      { what: "neither has happened", holds: (r) => !wasDone(r, "Sicario") && !wasDone(r, "Kasama") },
    ],
  },
  {
    name: "A quick note that is only for a list",
    material: day("2026-05-04", "Dinner with Sam Reyes at home, we made tacos.", { notes: [{ time: "14:05", words: "add dune to my watch list" }, { time: "18:30", words: "tacos turned out great" }] }),
    checks: [
      { what: "one entry", holds: (r) => r.entries.length === 1 },
      { what: "it draws on the second note", holds: (r) => r.entries[0]?.notes.join() === "2" },
      { what: "Dune goes on To watch, from the first note", holds: (r) => wish(r, "Dune")?.list === "To watch" && wish(r, "Dune")?.notes.join() === "1" },
      { what: "Dune was not watched", holds: (r) => !wasDone(r, "Dune") },
    ],
  },
];

const speaksOfLists = ({ checks }: TrialDay) => checks.some(({ what }) => what.includes("goes on"));

/** Most days have nothing for a list, and nothing may be made up for one. */
export const TRIAL_DAYS: TrialDay[] = DAYS.map((trial) =>
  speaksOfLists(trial) ? trial : { ...trial, checks: [...trial.checks, { what: "nothing for a list", holds: (r) => (r.wishes ?? []).length === 0 }] },
);
