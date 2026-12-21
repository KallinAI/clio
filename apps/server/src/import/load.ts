import {
  type ImportLineError,
  type LinkDetail,
  parseImportText,
  parsePartialDate,
  ROLE_TARGET_KINDS,
  type ThingKind,
} from "@clio/schema";
import { and, eq, inArray } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client.ts";
import { entries, entryLinks, importBatches, taggings, tags, thingIds, things } from "../db/schema.ts";

export interface NameCandidate {
  line: number;
  id: string;
  name: string;
  existing: { id: string; name: string; kind: ThingKind }[];
}

export interface ImportSummary {
  ok: boolean;
  dryRun: boolean;
  source: string | null;
  errors: ImportLineError[];
  /** New records written (or that would be written in a dry run). */
  inserted: { things: number; entries: number };
  /** Records this source already imported. Left untouched. */
  skipped: { things: number; entries: number };
  /** Things matched to an existing thing through an outside id. Not duplicated. */
  matched: { things: number };
  /** Things whose name matches something already in the log. Never merged without a decision. */
  candidates: NameCandidate[];
  batchId: string | null;
}

export interface ImportOptions {
  dryRun?: boolean;
  filename?: string;
  /** Create new things even when their name matches an existing one. */
  allowNameMatches?: boolean;
}

interface Resolved {
  dbId: string;
  kind: ThingKind;
}

class Rollback extends Error {}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Loads a backfill file. Insert-only: a record this source imported before is
 * skipped, never overwritten. Everything happens in one transaction, so a file
 * with any problem changes nothing.
 */
export async function importText(db: Db, ownerId: string, text: string, options: ImportOptions = {}): Promise<ImportSummary> {
  const dryRun = options.dryRun ?? false;
  const parsed = parseImportText(text);
  const summary: ImportSummary = {
    ok: false,
    dryRun,
    source: parsed.header?.source ?? null,
    errors: [...parsed.errors],
    inserted: { things: 0, entries: 0 },
    skipped: { things: 0, entries: 0 },
    matched: { things: 0 },
    candidates: [],
    batchId: null,
  };
  if (summary.errors.length > 0 || !parsed.header) return summary;
  const source = parsed.header.source;

  try {
    await db.transaction(async (tx) => {
      const [batch] = await tx
        .insert(importBatches)
        .values({ ownerId, source, filename: options.filename ?? null })
        .returning({ id: importBatches.id });
      if (!batch) throw new Error("Could not create the import batch");
      summary.batchId = batch.id;

      const existingThings = await tx
        .select({
          id: things.id,
          kind: things.kind,
          name: things.name,
          aliases: things.aliases,
          placeId: things.placeId,
          source: things.source,
          sourceId: things.sourceId,
        })
        .from(things)
        .where(eq(things.ownerId, ownerId));

      /** Things this source imported before, by their id in the file. */
      const priorBySourceId = new Map<string, Resolved>();
      for (const t of existingThings) {
        if (t.source === source && t.sourceId !== null) priorBySourceId.set(t.sourceId, { dbId: t.id, kind: t.kind });
      }
      /** Things defined or resolved in this file, by their id in the file. */
      const resolved = new Map<string, Resolved>();
      const lookup = (fileId: string): Resolved | undefined => resolved.get(fileId) ?? priorBySourceId.get(fileId);

      const findByOutsideIds = async (kind: ThingKind, ids: Record<string, string>): Promise<Resolved | undefined> => {
        for (const [idSource, externalId] of Object.entries(ids)) {
          const [hit] = await tx
            .select({ id: things.id, kind: things.kind })
            .from(thingIds)
            .innerJoin(things, eq(things.id, thingIds.thingId))
            .where(
              and(
                eq(things.ownerId, ownerId),
                eq(things.kind, kind),
                eq(thingIds.source, idSource),
                eq(thingIds.externalId, externalId),
              ),
            )
            .limit(1);
          if (hit) return { dbId: hit.id, kind: hit.kind };
        }
        return undefined;
      };

      // Dishes point at places, so places and everything else go first.
      const ordered = [
        ...parsed.things.filter((t) => t.record.kind !== "dish"),
        ...parsed.things.filter((t) => t.record.kind === "dish"),
      ];

      for (const { line, record } of ordered) {
        const prior = priorBySourceId.get(record.id);
        if (prior) {
          if (prior.kind !== record.kind) {
            summary.errors.push({ line, message: `"${record.id}" was imported before as a ${prior.kind}, not a ${record.kind}` });
            continue;
          }
          resolved.set(record.id, prior);
          summary.skipped.things += 1;
          continue;
        }

        const data = { ...(record.data ?? {}) };
        let placeId: string | null = null;
        if (record.kind === "dish" && typeof data.place === "string") {
          const place = lookup(data.place);
          if (!place) {
            summary.errors.push({ line, message: `data.place: no place with id "${data.place}"` });
            continue;
          }
          if (place.kind !== "place") {
            summary.errors.push({ line, message: `data.place: "${data.place}" is a ${place.kind}, not a place` });
            continue;
          }
          placeId = place.dbId;
        }
        delete data.place;

        if (record.ids) {
          const match = await findByOutsideIds(record.kind, record.ids);
          if (match) {
            resolved.set(record.id, match);
            summary.matched.things += 1;
            continue;
          }
        }

        const names = new Set([norm(record.name), ...(record.aliases ?? []).map(norm)]);
        const sameName = existingThings.filter(
          (t) =>
            t.kind === record.kind &&
            // A dish is its name together with its place.
            (record.kind !== "dish" || t.placeId === placeId) &&
            (names.has(norm(t.name)) || t.aliases.some((a) => names.has(norm(a)))),
        );
        if (sameName.length > 0) {
          summary.candidates.push({
            line,
            id: record.id,
            name: record.name,
            existing: sameName.map((t) => ({ id: t.id, name: t.name, kind: t.kind })),
          });
        }

        const [inserted] = await tx
          .insert(things)
          .values({
            ownerId,
            kind: record.kind,
            name: record.name,
            aliases: record.aliases ?? [],
            data,
            placeId,
            source,
            sourceId: record.id,
            importBatchId: batch.id,
          })
          .returning({ id: things.id });
        if (!inserted) throw new Error("Could not insert a thing");
        resolved.set(record.id, { dbId: inserted.id, kind: record.kind });
        summary.inserted.things += 1;

        const outsideIds = Object.entries(record.ids ?? {});
        if (outsideIds.length > 0) {
          await tx
            .insert(thingIds)
            .values(outsideIds.map(([idSource, externalId]) => ({ thingId: inserted.id, source: idSource, externalId })));
        }
      }

      const priorEntryIds = new Set(
        (
          await tx
            .select({ sourceId: entries.sourceId })
            .from(entries)
            .where(and(eq(entries.ownerId, ownerId), eq(entries.source, source)))
        ).map((e) => e.sourceId),
      );

      for (const { line, record } of parsed.entries) {
        if (priorEntryIds.has(record.id)) {
          summary.skipped.entries += 1;
          continue;
        }

        const links: { thingId: string; role: (typeof entryLinks.$inferInsert)["role"]; detail: LinkDetail; position: number }[] = [];
        let bad = false;
        (record.links ?? []).forEach((link, position) => {
          const target = lookup(link.thing);
          if (!target) {
            summary.errors.push({ line, message: `links.${position}.thing: nothing with id "${link.thing}"` });
            bad = true;
            return;
          }
          if (!ROLE_TARGET_KINDS[link.role].includes(target.kind)) {
            summary.errors.push({
              line,
              message: `links.${position}: role "${link.role}" cannot point at a ${target.kind} ("${link.thing}")`,
            });
            bad = true;
            return;
          }
          links.push({ thingId: target.dbId, role: link.role, detail: link.detail ?? {}, position });
        });
        if (bad) continue;

        const date = parsePartialDate(record.date);
        if (!date) throw new Error(`Line ${line}: date passed validation but did not parse`);

        const [entry] = await tx
          .insert(entries)
          .values({
            ownerId,
            day: date.date,
            datePrecision: date.precision,
            title: record.title ?? null,
            body: record.body ?? null,
            status: "confirmed",
            source,
            sourceId: record.id,
            importBatchId: batch.id,
          })
          .returning({ id: entries.id });
        if (!entry) throw new Error("Could not insert an entry");
        summary.inserted.entries += 1;

        if (links.length > 0) {
          await tx.insert(entryLinks).values(links.map((l) => ({ ...l, entryId: entry.id })));
        }
        await tagTarget(tx, ownerId, "entry", entry.id, record.tags ?? []);
      }

      if (summary.errors.length > 0) throw new Rollback();
      if (summary.candidates.length > 0 && !dryRun && !options.allowNameMatches) throw new Rollback();

      await tx
        .update(importBatches)
        .set({
          counts: {
            thingsInserted: summary.inserted.things,
            thingsSkipped: summary.skipped.things,
            thingsMatched: summary.matched.things,
            entriesInserted: summary.inserted.entries,
            entriesSkipped: summary.skipped.entries,
          },
        })
        .where(eq(importBatches.id, batch.id));

      if (dryRun) throw new Rollback();
    });
  } catch (error) {
    if (!(error instanceof Rollback)) throw error;
    summary.batchId = null;
  }

  summary.errors.sort((a, b) => a.line - b.line);
  const blockedByCandidates = summary.candidates.length > 0 && !dryRun && !options.allowNameMatches;
  summary.ok = summary.errors.length === 0 && !blockedByCandidates;
  return summary;
}

export async function tagTarget(
  tx: DbOrTx,
  ownerId: string,
  targetType: "entry" | "thing",
  targetId: string,
  names: string[],
): Promise<void> {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (unique.length === 0) return;
  await tx
    .insert(tags)
    .values(unique.map((name) => ({ ownerId, name })))
    .onConflictDoNothing();
  const rows = await tx
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.ownerId, ownerId), inArray(tags.name, unique)));
  await tx
    .insert(taggings)
    .values(rows.map((r) => ({ tagId: r.id, targetType, targetId })))
    .onConflictDoNothing();
}
