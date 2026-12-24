import { z } from "zod";
import type { ThingSummary } from "./api.ts";
import { coverRef, WORK_MEDIA } from "./things.ts";

/** Public catalogs a title can be looked up in: Open Library for books, TVmaze for shows, and Wikidata with Wikipedia for films. */
export const CATALOGS = ["openlibrary", "tvmaze", "wikidata"] as const;
export type Catalog = (typeof CATALOGS)[number];

/** What an id looks like in each. An id ends up in an address, so nothing else gets through. */
const CATALOG_IDS: Record<Catalog, RegExp> = { openlibrary: /^OL\d{1,12}W$/, tvmaze: /^\d{1,12}$/, wikidata: /^Q[1-9]\d{0,11}$/ };

/** Which book, show or film something is, in a catalog. Two with the same one are the same thing, whatever they are called. */
export const catalogRef = z
  .strictObject({ source: z.enum(CATALOGS), id: z.string() })
  .refine(({ source, id }) => CATALOG_IDS[source].test(id), { path: ["id"], message: "Not an id from that catalog" });
export type CatalogRef = z.infer<typeof catalogRef>;

const PAGES: Record<Catalog, { name: string; at: string }> = {
  openlibrary: { name: "Open Library", at: "https://openlibrary.org/works/" },
  tvmaze: { name: "TVmaze", at: "https://www.tvmaze.com/shows/" },
  // From its number there to the article about it.
  wikidata: { name: "Wikipedia", at: "https://www.wikidata.org/wiki/Special:GoToLinkedPage/enwiki/" },
};

/** Where a catalog tells more about it. They ask to be linked back to. */
export const catalogPage = ({ source, id }: CatalogRef): { name: string; url: string } => ({ name: PAGES[source].name, url: `${PAGES[source].at}${id}` });

/** A book, show or film as a catalog describes it. */
export const foundWork = z.strictObject({
  catalog: catalogRef,
  title: z.string().trim().min(1).max(200),
  medium: z.enum(WORK_MEDIA),
  creators: z.array(z.string().trim().min(1).max(200)).max(5),
  year: z.number().int().min(-3000).max(3000).nullable(),
  cover: coverRef.nullable(),
});
export type FoundWork = z.infer<typeof foundWork>;

export const lookupQuery = z.object({
  /** The title, or a part of it, or the title and who made it. */
  q: z.string().trim().min(1).max(200),
  medium: z.enum(WORK_MEDIA),
});
export type LookupQuery = z.infer<typeof lookupQuery>;

export interface LookupHit extends FoundWork {
  /** Something more to tell it by while picking, like the channel a show was on. It is not kept. */
  note: string | null;
  /** The one in your log that is this very book, show or film. */
  inLog: ThingSummary | null;
}
