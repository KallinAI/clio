import { z } from "zod";

/**
 * Tags are words of your own on an entry, to find all of one kind later. Clio
 * puts them on by itself, from what a note says: the ones you use, and these to
 * begin with. One of these is only made when something is first tagged with it.
 */
export interface TagStarter {
  name: string;
  /** What it is for, as the model is told. */
  about: string;
}

export const TAG_STARTERS: readonly TagStarter[] = [
  { name: "gift", about: "a present that was given, received, made or bought for someone" },
  { name: "work", about: "the writer's job: what was done there, meetings, coworkers, the boss, an interview, a new job, a raise" },
  { name: "health", about: "a doctor or a dentist, being sick, pain, an injury, medicine" },
  { name: "exercise", about: "a run, the gym, a swim, a hike or a sport that the writer did" },
  { name: "travel", about: "a trip away from home, a flight, a hotel, or booking one" },
  { name: "home", about: "the writer's house or apartment: repairs, cleaning, furniture, the building, moving" },
  { name: "car", about: "the writer's car: repairs, tires, gas, insurance" },
  { name: "money", about: "bills, taxes, the bank, a loan, savings" },
  { name: "pet", about: "the writer's dog, cat or other animal" },
  { name: "cooking", about: "something the writer cooked or baked" },
  { name: "concert", about: "live music the writer went to" },
  { name: "sports", about: "a game or match the writer watched" },
  { name: "party", about: "a party, a wedding, a birthday or another celebration" },
  { name: "holiday", about: "Christmas, Thanksgiving, New Year's Eve and other holidays, and getting ready for them" },
  { name: "news", about: "big news in somebody's life: an engagement, a baby, a death, a new job, a move" },
];

/** A tag that does not belong on an entry. */
export const tagOff = z.object({ tag: z.string().trim().min(1).max(200) });

/** The tags a model finds a note to be about, each with the words of the note that say so. */
export const notedTags = z.object({ tags: z.array(z.object({ words: z.string(), tag: z.string() })) });
export type NotedTag = z.infer<typeof notedTags>["tags"][number];

/** Whether tags of somebody's own belong on a note, after saying what each is for and what the note tells of. */
export const fittingTags = z.object({ tags: z.array(z.object({ number: z.number().int(), for: z.string(), tells: z.string(), fits: z.boolean() })) });
