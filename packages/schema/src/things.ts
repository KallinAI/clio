import { z } from "zod";

/** A thing exists once: a person, a place, a work (movie, show, book, album) or a dish. */
export const THING_KINDS = ["person", "place", "work", "dish"] as const;
export type ThingKind = (typeof THING_KINDS)[number];
export const thingKind = z.enum(THING_KINDS);

export const WORK_MEDIA = ["movie", "tv", "book", "album", "song", "podcast", "game", "other"] as const;
export type WorkMedium = (typeof WORK_MEDIA)[number];

export const PLACE_CATEGORIES = [
  "restaurant",
  "bar",
  "cafe",
  "home",
  "work",
  "lodging",
  "venue",
  "park",
  "shop",
  "city",
  "other",
] as const;
export type PlaceCategory = (typeof PLACE_CATEGORIES)[number];

export const personData = z.strictObject({
  relationship: z.string().min(1).optional(),
  /** "MM-DD" when the year is unknown, otherwise "YYYY-MM-DD". */
  birthday: z
    .string()
    .regex(/^(\d{4}-)?\d{2}-\d{2}$/, "Expected MM-DD or YYYY-MM-DD")
    .optional(),
  notes: z.string().optional(),
  /** Known to everybody, like the author of a book, and nobody they know themselves. */
  public: z.boolean().optional(),
});

export const placeData = z.strictObject({
  category: z.enum(PLACE_CATEGORIES).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  region: z.string().optional(),
  country: z.string().optional(),
  /** Home, work and similar: never asked about and never sent to an outside lookup. */
  routine: z.boolean().optional(),
});

/** Names the picture of a cover: the catalog that has it, and its number there. */
export const coverRef = z
  .string()
  .regex(/^(openlibrary:\d{1,12}|tvmaze:\d{1,9}-\d{1,12})$/, 'Expected a cover like "openlibrary:6298208"');

export const workData = z.strictObject({
  medium: z.enum(WORK_MEDIA),
  creators: z.array(z.string().min(1)).optional(),
  year: z.number().int().optional(),
  cover: coverRef.optional(),
});

/** A dish's place is stored as its own column, not here, because it is part of the dish's identity. */
export const dishData = z.strictObject({
  cuisine: z.string().optional(),
});

export const thingDataByKind = {
  person: personData,
  place: placeData,
  work: workData,
  dish: dishData,
} as const;

export type PersonData = z.infer<typeof personData>;
export type PlaceData = z.infer<typeof placeData>;
export type WorkData = z.infer<typeof workData>;
export type DishData = z.infer<typeof dishData>;
