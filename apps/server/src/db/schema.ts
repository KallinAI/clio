import {
  ASKED_KINDS,
  ASKED_STATES,
  CONNECTORS,
  DATE_PRECISIONS,
  ENTRY_PRECISIONS,
  DAY_STATUSES,
  DETAIL_KINDS,
  ENTRY_STATUSES,
  LINK_ROLES,
  MEDIA_KINDS,
  NOTE_STATUSES,
  PHOTO_KINDS,
  PROPOSAL_STATUSES,
  REACTIONS,
  READ_STATES,
  SESSION_STATUSES,
  THING_KINDS,
  TRANSCRIPT_STATES,
  type AskedList,
  type CheckedReply,
  type CheckedWish,
  type EventRef,
  type ImportCounts,
  type LinkDetail,
  type LinkRole,
  type ListSuggests,
  type PhotoRef,
  type QuestionKind,
  type ReadDetail,
  SHARE_ENDS,
  type ShareChoices,
  type ShareOf,
  type ThingKind,
} from "@forget-me-not/schema";
import { type SQL, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/**
 * What search looks through: the words of a text in all their forms and as they
 * are written, without accents. `log_words` is made in migration 0009. A query
 * uses the index only when it asks for exactly the same thing, so it asks with this.
 */
export const logWords = (text: SQL | AnyPgColumn) => sql`log_words(${text})`;
export const entryWords = (entry: { title: AnyPgColumn; body: AnyPgColumn }) =>
  logWords(sql`coalesce(${entry.title}, '') || ' ' || coalesce(${entry.body}, '')`);

/** Without this Postgres keeps new rows in a list it reads from end to end, and a search is slow for a while after an import. */
const SORTED_AT_ONCE = { fastupdate: false };

const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(", "));

// ---------------------------------------------------------------------------
// Login tables. Their shape is dictated by Better Auth; do not rename fields.
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

// ---------------------------------------------------------------------------
// Provenance: where a record came from. Owner + source + source_id identifies
// an imported record across imports.
// ---------------------------------------------------------------------------

export const importBatches = pgTable("import_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  ownerId: text("owner_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  source: text("source").notNull(),
  filename: text("filename"),
  /** What came in and what was there already, as it was reported. */
  counts: jsonb("counts").$type<{ inserted: ImportCounts; skipped: ImportCounts; matched: { things: number } }>().notNull(),
  /** Set when it was undone and something of it had to stay. Without such a rest the row goes too. */
  undoneAt: timestamp("undone_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** What a record of an import file became. A thing on a list is one by itself, so that a list can grow from one import to the next. */
export const IMPORTED_TYPES = ["thing", "entry", "list", "item", "day", "tag"] as const;

/**
 * Every record that was imported, as the file had it, and what it is in the
 * log. This is how the same file is recognized the next time, how a change in it
 * is noticed, how a name you decided about is not asked about again, and what
 * undoing an import goes by.
 */
export const importRecords = pgTable(
  "import_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => importBatches.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    type: text("type", { enum: IMPORTED_TYPES }).notNull(),
    /** Its id in the file. */
    sourceId: text("source_id").notNull(),
    /** Null for what was imported before this was kept. */
    record: jsonb("record").$type<Record<string, unknown>>(),
    /** The thing, entry, list, list item, day or tag, or a detail that a tag got. It may be gone by now. */
    targetId: uuid("target_id").notNull(),
    /** This import made it. Otherwise it was in the log already. */
    made: boolean("made").notNull(),
  },
  (t) => [
    uniqueIndex("import_records_identity_idx").on(t.ownerId, t.source, t.type, t.sourceId),
    index("import_records_batch_idx").on(t.batchId),
    check("import_records_type_check", sql`${t.type} in (${inList(IMPORTED_TYPES)})`),
  ],
);

const provenance = () => ({
  source: text("source").notNull().default("manual"),
  sourceId: text("source_id"),
  importBatchId: uuid("import_batch_id").references(() => importBatches.id, { onDelete: "set null" }),
});

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export const things = pgTable(
  "things",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: THING_KINDS }).notNull(),
    name: text("name").notNull(),
    aliases: text("aliases")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    /** Only for a dish: the place it belongs to. Part of the dish's identity. */
    placeId: uuid("place_id").references((): AnyPgColumn => things.id, { onDelete: "restrict" }),
    ...provenance(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("things_owner_kind_idx").on(t.ownerId, t.kind),
    uniqueIndex("things_source_identity_idx")
      .on(t.ownerId, t.source, t.sourceId)
      .where(sql`${t.sourceId} is not null`),
    check("things_kind_check", sql`${t.kind} in (${inList(THING_KINDS)})`),
    check("things_place_only_for_dish", sql`${t.placeId} is null or ${t.kind} = 'dish'`),
  ],
);

export const thingIds = pgTable(
  "thing_ids",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    thingId: uuid("thing_id")
      .notNull()
      .references(() => things.id, { onDelete: "cascade" }),
    /** Which outside catalog: tmdb, isbn13, immich_person and so on. */
    source: text("source").notNull(),
    externalId: text("external_id").notNull(),
  },
  (t) => [
    uniqueIndex("thing_ids_unique_idx").on(t.thingId, t.source, t.externalId),
    index("thing_ids_lookup_idx").on(t.source, t.externalId),
  ],
);

// ---------------------------------------------------------------------------
// Log
// ---------------------------------------------------------------------------

export const entries = pgTable(
  "entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Local date. For month or year precision this is the first day of the period. Empty for something you did without knowing when. */
    day: date("day", { mode: "string" }),
    datePrecision: text("date_precision", { enum: ENTRY_PRECISIONS }).notNull().default("day"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    timezone: text("timezone"),
    title: text("title"),
    body: text("body"),
    /** Only confirmed entries are part of the log. Proposed ones are suggestions. */
    status: text("status", { enum: ENTRY_STATUSES }).notNull().default("confirmed"),
    /**
     * When the assistant last filled it in from a note. As long as nobody changed it since, that is also its
     * `updated_at`. Empty for what you wrote, changed or said is right. The column has the name of the app from before.
     */
    clioAt: timestamp("clio_at", { withTimezone: true }),
    ...provenance(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("entries_owner_day_idx").on(t.ownerId, t.day.desc().nullsLast()),
    index("entries_words_idx").using("gin", entryWords(t)).with(SORTED_AT_ONCE),
    uniqueIndex("entries_source_identity_idx")
      .on(t.ownerId, t.source, t.sourceId)
      .where(sql`${t.sourceId} is not null`),
    check("entries_precision_check", sql`${t.datePrecision} in (${inList(ENTRY_PRECISIONS)})`),
    check("entries_day_check", sql`(${t.day} is null) = (${t.datePrecision} = 'unknown')`),
    check("entries_status_check", sql`${t.status} in (${inList(ENTRY_STATUSES)})`),
  ],
);

export const entryLinks = pgTable(
  "entry_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    thingId: uuid("thing_id")
      .notNull()
      .references(() => things.id, { onDelete: "restrict" }),
    role: text("role", { enum: LINK_ROLES }).notNull(),
    detail: jsonb("detail").$type<LinkDetail>().notNull().default({}),
    position: integer("position").notNull().default(0),
  },
  (t) => [
    index("entry_links_entry_idx").on(t.entryId),
    index("entry_links_thing_idx").on(t.thingId, t.role),
    check("entry_links_role_check", sql`${t.role} in (${inList(LINK_ROLES)})`),
    // A "with" link must say how you were with the person.
    check("entry_links_with_has_medium", sql`${t.role} <> 'with' or ${t.detail} ? 'medium'`),
  ],
);

export const tags = pgTable(
  "tags",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** What it is for, in their own words, which notes are held against. Null when they never said. */
    about: text("about"),
    /** Only the owner puts it on. The assistant never does by itself. */
    byHand: boolean("by_hand").notNull().default(false),
    /** How many entries from before it the last look for ones it fits went through, and when that was over. Null while the assistant is at it, and when it never looked. */
    lookOf: integer("look_of").notNull().default(0),
    lookedAt: timestamp("looked_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  // "Gift" and "gift" are the same tag. The first one written says how it is spelled.
  (t) => [uniqueIndex("tags_owner_name_idx").on(t.ownerId, sql`lower(${t.name})`)],
);

/** What a tag says more about: who a gift is from, who it is for. Chosen once for the tag. */
export const tagDetails = pgTable(
  "tag_details",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind", { enum: DETAIL_KINDS }).notNull(),
    position: integer("position").notNull(),
  },
  (t) => [
    uniqueIndex("tag_details_name_idx").on(t.tagId, sql`lower(${t.name})`),
    check("tag_details_kind_check", sql`${t.kind} in (${inList(DETAIL_KINDS)})`),
  ],
);

export const taggings = pgTable(
  "taggings",
  {
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    targetType: text("target_type", { enum: ["entry", "thing"] }).notNull(),
    targetId: uuid("target_id").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.tagId, t.targetType, t.targetId] }),
    index("taggings_target_idx").on(t.targetType, t.targetId),
  ],
);

/** Entries from before a tag was there, and whether it fits them. One that it does not fit has no row any more once it was looked at. */
export const LOOK_STATES = [
  /** Not looked at yet. */
  "waiting",
  /** It fits, and is offered. */
  "fits",
  /** You said yes, and it has the tag because of that. */
  "yes",
  /** You said no. It is not offered again. */
  "no",
] as const;

/** What is waiting here is the list of work: there is no queue besides it. */
export const tagLooks = pgTable(
  "tag_looks",
  {
    tagId: uuid("tag_id")
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    state: text("state", { enum: LOOK_STATES }).notNull().default("waiting"),
    /** What the entry says for the details of the tag, in its own words. */
    says: jsonb("says").$type<Omit<ReadDetail, "tag">[]>().notNull().default([]),
  },
  (t) => [
    primaryKey({ columns: [t.tagId, t.entryId] }),
    index("tag_looks_entry_idx").on(t.entryId),
    index("tag_looks_waiting_idx").on(t.entryId).where(sql`${t.state} = 'waiting'`),
    check("tag_looks_state_check", sql`${t.state} in (${inList(LOOK_STATES)})`),
  ],
);

/** What an entry says for the details of a tag it has. It goes when the tag is taken off. */
export const taggingValues = pgTable(
  "tagging_values",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tagId: uuid("tag_id").notNull(),
    targetType: text("target_type", { enum: ["entry", "thing"] }).notNull(),
    targetId: uuid("target_id").notNull(),
    detailId: uuid("detail_id")
      .notNull()
      .references(() => tagDetails.id, { onDelete: "cascade" }),
    /** Someone or something from the log. Null for words. */
    thingId: uuid("thing_id").references(() => things.id, { onDelete: "restrict" }),
    words: text("words"),
    /** Which of several things with that tag it is said of, counted from 0. What has the same one goes together: the scarf is from Mom, the record from Theo. */
    set: integer("set").notNull().default(0),
    position: integer("position").notNull(),
  },
  (t) => [
    foreignKey({ name: "tagging_values_tagging_fk", columns: [t.tagId, t.targetType, t.targetId], foreignColumns: [taggings.tagId, taggings.targetType, taggings.targetId] }).onDelete("cascade"),
    index("tagging_values_target_idx").on(t.targetType, t.targetId),
    index("tagging_values_thing_idx").on(t.thingId),
    check("tagging_values_what_check", sql`(${t.thingId} is null) <> (${t.words} is null)`),
  ],
);

// ---------------------------------------------------------------------------
// Lists. A list holds any things, whether or not they were ever logged.
// ---------------------------------------------------------------------------

export const lists = pgTable(
  "lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    /** Its order means something: the first is the best. */
    ranked: boolean("ranked").notNull().default(false),
    /** Things still to do, ticked off when done. */
    ticksOff: boolean("ticks_off").notNull().default(false),
    /** What it is mostly for. Null when that is anything. */
    suggests: jsonb("suggests").$type<ListSuggests>(),
    /** It fills itself with whatever has this tag, and nothing is put on it. */
    tagId: uuid("tag_id").references(() => tags.id, { onDelete: "cascade" }),
    /** Things you do not want on it, as you said when asked. */
    leaveOut: uuid("leave_out")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** The note that asked for it. */
    noteId: uuid("note_id").references(() => notes.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("lists_owner_name_idx").on(t.ownerId, sql`lower(${t.name})`),
    check("lists_tag_check", sql`${t.tagId} is null or not (${t.ranked} or ${t.ticksOff})`),
  ],
);

export const listItems = pgTable(
  "list_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listId: uuid("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    /** Null for plain words, which are in `line`. */
    thingId: uuid("thing_id").references(() => things.id),
    /** Something the log has no use for, such as "Passport" on a packing list. */
    line: text("line"),
    /** Smaller goes first. Only the order means something, not the numbers. */
    position: integer("position").notNull(),
    note: text("note"),
    /** Who suggested it. */
    suggestedBy: uuid("suggested_by").references(() => things.id, { onDelete: "set null" }),
    /** The quick note that asked for it. */
    noteId: uuid("note_id").references(() => notes.id, { onDelete: "set null" }),
    /** Ticked off: when, as exactly as it is known, and the entry that did it. */
    doneOn: date("done_on", { mode: "string" }),
    donePrecision: text("done_precision", { enum: DATE_PRECISIONS }),
    doneEntryId: uuid("done_entry_id").references(() => entries.id, { onDelete: "set null" }),
    /** Entries that did not finish it, as you said when asked. */
    notBy: uuid("not_by")
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /** How you found it, when asked for this list. What an entry says counts more. */
    reaction: text("reaction", { enum: REACTIONS }),
    /** On a ranked list: its position is a guess, from what was answered so far. */
    provisional: boolean("provisional").notNull().default(false),
    /** When its place was last given, kept or put off. */
    placedAt: timestamp("placed_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    /** The same as when it was made for one nothing was done with. Others moving past it does not count. */
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("list_items_once_idx").on(t.listId, t.thingId),
    uniqueIndex("list_items_line_idx").on(t.listId, sql`lower(${t.line})`),
    check("list_items_what_check", sql`(${t.thingId} is null) <> (${t.line} is null)`),
    index("list_items_thing_idx").on(t.thingId),
    index("list_items_done_entry_idx").on(t.doneEntryId),
    check("list_items_done_check", sql`(${t.doneOn} is null) = (${t.donePrecision} is null) and (${t.doneEntryId} is null or ${t.doneOn} is not null)`),
    check("list_items_precision_check", sql`${t.donePrecision} in (${inList(DATE_PRECISIONS)})`),
    check("list_items_reaction_check", sql`${t.reaction} in (${inList(REACTIONS)})`),
  ],
);

/** Which of two was better, as you answered for one ranked list. About the same two only the latest answer is kept. */
export const comparisons = pgTable(
  "comparisons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listId: uuid("list_id")
      .notNull()
      .references(() => lists.id, { onDelete: "cascade" }),
    winnerId: uuid("winner_id")
      .notNull()
      .references(() => things.id, { onDelete: "cascade" }),
    loserId: uuid("loser_id")
      .notNull()
      .references(() => things.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("comparisons_pair_idx").on(t.listId, sql`least(${t.winnerId}, ${t.loserId})`, sql`greatest(${t.winnerId}, ${t.loserId})`),
    check("comparisons_two_check", sql`${t.winnerId} <> ${t.loserId}`),
  ],
);

// ---------------------------------------------------------------------------
// Quick capture. The phone makes up client_id, so a repeated upload of the same
// note or file is recognized and stored once.
// ---------------------------------------------------------------------------

export const notes = pgTable(
  "notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    capturedAt: timestamp("captured_at", { withTimezone: true }).notNull(),
    /** Timezone name where it was captured. */
    timezone: text("timezone").notNull(),
    /** The date it was there at that moment. Worked out once, when the note arrives. */
    day: date("day", { mode: "string" }).notNull(),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    accuracyM: doublePrecision("accuracy_m"),
    text: text("text"),
    status: text("status", { enum: NOTE_STATUSES }).notNull().default("inbox"),
    /** Being filled in: the notes that are waiting are the list of work. */
    readState: text("read_state", { enum: READ_STATES }).notNull().default("off"),
    /** Tries that got an answer nothing could be made of. */
    readAttempts: integer("read_attempts").notNull().default(0),
    /** Not before this time. Also how a try that died mid-way gets picked up again. */
    readNextAt: timestamp("read_next_at", { withTimezone: true }),
    readError: text("read_error"),
    /** Which version of the reading its entries are from, so that a better one can go over them again. 0 for one not read yet. */
    readVersion: integer("read_version").notNull().default(0),
    /** Which version of finding everybody it names its entries are from. 0 for a note read before that was looked for (assist/nameEarlier.ts). */
    namedVersion: integer("named_version").notNull().default(0),
    /** You took it out of an entry it was joined to, so it is not joined to any other on its own. */
    alone: boolean("alone").notNull().default(false),
    /** Tags you took off its entry. The assistant does not put them there again. */
    tagsOff: text("tags_off").array().notNull().default(sql`'{}'`),
    /** Tags you put on all of its entries. They are there however often the assistant makes those anew. */
    tagsOn: text("tags_on").array().notNull().default(sql`'{}'`),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("notes_owner_client_idx").on(t.ownerId, t.clientId),
    index("notes_owner_status_idx").on(t.ownerId, t.status, t.capturedAt),
    index("notes_owner_day_idx").on(t.ownerId, t.day),
    index("notes_words_idx").using("gin", logWords(t.text)).with(SORTED_AT_ONCE),
    index("notes_waiting_idx").on(t.readNextAt).where(sql`${t.readState} = 'waiting'`),
    check("notes_status_check", sql`${t.status} in (${inList(NOTE_STATUSES)})`),
    check("notes_read_state_check", sql`${t.readState} in (${inList(READ_STATES)})`),
    check("notes_location_check", sql`(${t.lat} is null) = (${t.lng} is null)`),
  ],
);

export const media = pgTable(
  "media",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    clientId: uuid("client_id").notNull(),
    /** Uploads are never deleted with their note; the link is just dropped. */
    noteId: uuid("note_id").references(() => notes.id, { onDelete: "set null" }),
    kind: text("kind", { enum: MEDIA_KINDS }).notNull(),
    /** A picture of a screen: the phone said so, going by its name, or Immich has it as one. */
    isScreenshot: boolean("is_screenshot").notNull().default(false),
    mimeType: text("mime_type").notNull(),
    /** Size the phone declared. A file of any other size is refused. */
    byteSize: bigint("byte_size", { mode: "number" }).notNull(),
    /** Checksum the phone declared, when it sent one. */
    declaredSha256: text("declared_sha256"),
    durationMs: integer("duration_ms"),
    /** Order within the note, as the phone listed them. */
    position: integer("position").notNull().default(0),
    /** Set together once the file is safely on disk: checksum, path under the uploads folder, time. */
    sha256: text("sha256"),
    path: text("path"),
    storedAt: timestamp("stored_at", { withTimezone: true }),
    /** The same photo in Immich, once it is found there, with when and where it was taken. A phone does not say where. The upload is kept either way. When a screenshot was taken says nothing, so that is left out. */
    immichAssetId: text("immich_asset_id"),
    takenAt: timestamp("taken_at", { withTimezone: true }),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    /** Recordings only. Set to waiting when the file is stored; the transcription worker takes it from there. */
    transcriptState: text("transcript_state", { enum: TRANSCRIPT_STATES }).notNull().default("none"),
    transcript: text("transcript"),
    /** Tries that reached the speech service and were turned down. */
    transcriptAttempts: integer("transcript_attempts").notNull().default(0),
    /** Not before this time. Also how a try that died mid-way gets picked up again. */
    transcriptNextAt: timestamp("transcript_next_at", { withTimezone: true }),
    transcriptError: text("transcript_error"),
    transcriptModel: text("transcript_model"),
    transcribedAt: timestamp("transcribed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("media_owner_client_idx").on(t.ownerId, t.clientId),
    index("media_note_idx").on(t.noteId),
    index("media_words_idx").using("gin", logWords(t.transcript)).with(SORTED_AT_ONCE),
    index("media_transcript_waiting_idx").on(t.transcriptNextAt).where(sql`${t.transcriptState} = 'waiting'`),
    check("media_kind_check", sql`${t.kind} in (${inList(MEDIA_KINDS)})`),
    check("media_transcript_state_check", sql`${t.transcriptState} in (${inList(TRANSCRIPT_STATES)})`),
    check(
      "media_stored_check",
      sql`(${t.storedAt} is null and ${t.path} is null and ${t.sha256} is null) or (${t.storedAt} is not null and ${t.path} is not null and ${t.sha256} is not null)`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Reviewing. A day has a row only once something was decided about it; no row
// means open. An entry's sources are the notes and files it was built from.
// ---------------------------------------------------------------------------

export const days = pgTable(
  "days",
  {
    /** For what points at a row of any table, as an import does. */
    id: uuid("id").notNull().defaultRandom().unique(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    status: text("status", { enum: DAY_STATUSES }).notNull().default("open"),
    /** When it was last marked reviewed or skipped. Whatever arrives after this is late. */
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    /** What you wrote or said about the day, exactly as you left it. Kept for good. */
    journal: text("journal"),
    /** When the assistant last went over the whole day, after it ended. Whatever changes in its notes after this makes it do so again. */
    goneOverAt: timestamp("gone_over_at", { withTimezone: true }),
    /** When its photos and calendar were last held against its entries, and all of them could be read. Null when that is still to do, or to do again. */
    lookedAroundAt: timestamp("looked_around_at", { withTimezone: true }),
    /** How often since then Immich or a calendar did not answer, and the time before which not to try again. Null when nothing is left to try. */
    lookTries: integer("look_tries").notNull().default(0),
    lookNextAt: timestamp("look_next_at", { withTimezone: true }),
    /** You said that it was part of a trip, or that it was not, so it is not offered as one again. */
    tripSettled: boolean("trip_settled").notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    primaryKey({ columns: [t.ownerId, t.day] }),
    index("days_words_idx").using("gin", logWords(t.journal)).with(SORTED_AT_ONCE),
    check("days_status_check", sql`${t.status} in (${inList(DAY_STATUSES)})`),
  ],
);

export const entrySources = pgTable(
  "entry_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    noteId: uuid("note_id").references(() => notes.id, { onDelete: "cascade" }),
    mediaId: uuid("media_id").references(() => media.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("entry_sources_entry_note_idx")
      .on(t.entryId, t.noteId)
      .where(sql`${t.noteId} is not null`),
    uniqueIndex("entry_sources_entry_media_idx")
      .on(t.entryId, t.mediaId)
      .where(sql`${t.mediaId} is not null`),
    index("entry_sources_note_idx").on(t.noteId),
    index("entry_sources_media_idx").on(t.mediaId),
    check("entry_sources_one_source", sql`num_nonnulls(${t.noteId}, ${t.mediaId}) = 1`),
  ],
);

/**
 * Photos in Immich an entry was built from. They are pointed at, never copied:
 * the picture itself is fetched from Immich when it is shown. When and where it
 * was taken are kept here, so the entry knows them whatever becomes of Immich.
 */
export const entryPhotos = pgTable(
  "entry_photos",
  {
    entryId: uuid("entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    /** The photo's id in Immich. */
    immichId: uuid("immich_id").notNull(),
    kind: text("kind", { enum: PHOTO_KINDS }).notNull(),
    takenAt: timestamp("taken_at", { withTimezone: true }).notNull(),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
  },
  (t) => [
    primaryKey({ columns: [t.entryId, t.immichId] }),
    index("entry_photos_photo_idx").on(t.immichId),
    check("entry_photos_kind_check", sql`${t.kind} in (${inList(PHOTO_KINDS)})`),
    check("entry_photos_location_check", sql`(${t.lat} is null) = (${t.lng} is null)`),
  ],
);

/**
 * Pages you shared. The page itself is a folder of files named after `token`
 * (share/shares.ts), and what takes it down is that those are deleted. No row
 * brings one back: only sharing it does.
 */
export const shares = pgTable(
  "shares",
  {
    id: uuid("id").primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** What it was made of, and what you chose for it. Kept so that it can be changed and shared again. */
    of: jsonb("of").$type<ShareOf>().notNull(),
    choices: jsonb("choices").$type<ShareChoices>().notNull(),
    /** Which page you were shown when you shared it (`versionOf`). Null for one from before that was kept. */
    seen: text("seen"),
    /** What its address ends in. Null when it is not up. A page that was taken down gets another one the next time. */
    token: text("token"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** When it comes down by itself. */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /** How much of each is on what is up, or was. */
    entries: integer("entries").notNull().default(0),
    photos: integer("photos").notNull().default(0),
    /** Photos that could not be put on it. */
    leftOut: integer("left_out").notNull().default(0),
    /** Since when it is being made. What was up before is up until it is done. */
    makingSince: timestamp("making_since", { withTimezone: true }),
    /** Why it could not be made. */
    problem: text("problem"),
    /** Why it is not up any more. */
    ended: text("ended", { enum: SHARE_ENDS }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("shares_owner_idx").on(t.ownerId, t.createdAt),
    uniqueIndex("shares_token_idx").on(t.token),
    check("shares_ended_check", sql`${t.ended} in (${inList(SHARE_ENDS)})`),
    check("shares_up_check", sql`${t.token} is null or (${t.publishedAt} is not null and ${t.ended} is null)`),
  ],
);

export const PHOTO_GROUP_STATES = ["waiting", "done", "skipped"] as const;

/** What the entry of a note about old photos gets from them, next to what your words say. */
export interface ShownInPhotos {
  links: { role: LinkRole; thingId: string; detail: LinkDetail }[];
  tags: string[];
  photos: PhotoRef[];
}

/**
 * Old photos from Immich in groups, to write a few words about one after the
 * other (connect/groups.ts says what a group is). Those that wait are worked out
 * anew whenever the photos are looked through. What was written about or skipped
 * stays, so that it does not come up again.
 */
export const photoGroups = pgTable(
  "photo_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    state: text("state", { enum: PHOTO_GROUP_STATES }).notNull().default("waiting"),
    /** Its place among those that wait. */
    position: integer("position").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    /** When the first and the last were taken, as the clock read there. */
    startsLocal: text("starts_local").notNull(),
    endsLocal: text("ends_local").notNull(),
    /** What is gone through together: an album, or a trip. */
    set: text("set").notNull(),
    album: text("album"),
    /** Where you were away. `key` is the one the photo import knows the town by. */
    town: jsonb("town").$type<{ key: string; name: string; region: string | null; country: string | null; center: { latitude: number; longitude: number } }>(),
    /** Where all of it was taken, when that was one place. */
    spot: jsonb("spot").$type<{ latitude: number; longitude: number }>(),
    /** Whom Immich recognizes, by their id and name there. */
    people: jsonb("people").$type<{ id: string; name: string }[]>().notNull(),
    /** Some of them, to look at and to keep with the entry. */
    photos: jsonb("photos").$type<PhotoRef[]>().notNull(),
    /** The one to look at first. */
    lead: uuid("lead").notNull(),
    /** All of them. */
    photoIds: uuid("photo_ids").array().notNull(),
    videos: integer("videos").notNull().default(0),
    /** You left it for another day. */
    laterAt: timestamp("later_at", { withTimezone: true }),
    /** What you wrote or said about it. */
    noteId: uuid("note_id").references(() => notes.id, { onDelete: "set null" }),
    /** What its entry gets from the photos, once you wrote about them. */
    shown: jsonb("shown").$type<ShownInPhotos>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("photo_groups_waiting_idx").on(t.ownerId, t.position).where(sql`${t.state} = 'waiting'`),
    index("photo_groups_owner_set_idx").on(t.ownerId, t.set),
    uniqueIndex("photo_groups_note_idx").on(t.noteId).where(sql`${t.noteId} is not null`),
    check("photo_groups_state_check", sql`${t.state} in (${inList(PHOTO_GROUP_STATES)})`),
  ],
);

/** Calendar events an entry was built from. What they said is kept, since a calendar can change or go away. */
export const entryEvents = pgTable(
  "entry_events",
  {
    entryId: uuid("entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    /** Worked out from the calendar's own id for it (connect/ical.ts). */
    eventId: text("event_id").notNull(),
    title: text("title").notNull(),
    /** Null when it lasts all day. */
    startsAt: timestamp("starts_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.entryId, t.eventId] }), index("entry_events_event_idx").on(t.eventId)],
);

/** What a question is about: enough to act on the answer, and to act on it again when the note is read anew. */
export interface AskedAbout {
  /** A name that was not settled, as the link it will be. `key` is what an answer to it is kept under. */
  link?: { role: LinkRole; kind: ThingKind; name: string; key: string; placeId: string | null; data: Record<string, unknown>; detail: LinkDetail };
  /** The people of a "how were you with them", or what a "how was it" is about. */
  thingIds?: string[];
  /** The name is only nearly that of the one it may be, so a yes teaches the log that spelling. */
  nearly?: true;
  /** Whom the assistant took the name for. They are on the entries of the note until you say who it is. */
  guess?: string;
  /** The assistant made them for that name, and knows nothing else of them. */
  fresh?: true;
  /** You named them in an answer, and the note does not. */
  typed?: true;
  /** What was eaten or drunk at a place that is not settled yet: a dish belongs to its place. */
  dishes?: { role: LinkRole; name: string; detail: LinkDetail }[];
  /** Something wanted on a list, and whether the note says nothing else. */
  wish?: CheckedWish;
  onlyList?: true;
  /** Several things wanted on one list that is not there. */
  wishes?: CheckedWish[];
  /** The list to make when the answer is "make". */
  make?: AskedList;
  /** What is on a list already, where the name is of who suggested it. */
  item?: { listId: string; itemId: string };
  /** The earlier entry it may be one with, and the notes behind that one. */
  same?: { entryId: string; noteIds: string[] };
  /** Not answered by you: only one of the names was there that day, going by its other entries, your photos or your calendar. */
  fromDay?: true;
  /** Photos that may be of it, or a few that show the face it is about. */
  photos?: PhotoRef[];
  /** The event in the calendar that may be of it. */
  event?: EventRef;
  /** What a yes puts on the entry, and what of that is new to the log. */
  adds?: { links: { role: LinkRole; thingId: string; detail: LinkDetail }[]; newThings: { id: string; kind: ThingKind; name: string }[] };
  /** The place that is where the photos were taken, if they are of it. */
  spot?: string;
  /** Someone Immich recognizes, as they are called there. */
  face?: { immichId: string; name: string };
  birthday?: AskedBirthday;
}

/** A birthday that a note speaks of. */
export interface AskedBirthday {
  /** What is asked: when it is, which of two days is right, whose it is, or whether to add somebody new. Null when it was said outright and nobody had to be asked. */
  ask: "when" | "differs" | "whose" | "new" | null;
  personId: string | null;
  name: string | null;
  /** As it was said, or answered: "03-14" or "1950-03-14". */
  born: string | null;
  /** How old they turn, which gives a date its year. */
  turning: { age: number; on: "last" | "next" | "nearest" } | null;
  /** What the page said before it was put there, and when that was if nobody had changed the page until then. */
  put?: { before: string | null; at: string | null };
}

/** What the assistant was not sure about in an entry it filled in. */
export const asked = pgTable(
  "asked",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    noteId: uuid("note_id")
      .notNull()
      .references(() => notes.id, { onDelete: "cascade" }),
    /** Null when it is only about a list. */
    entryId: uuid("entry_id").references(() => entries.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ASKED_KINDS }).notNull(),
    text: text("text").notNull(),
    choices: jsonb("choices").$type<{ value: string; label: string }[]>().notNull().default([]),
    about: jsonb("about").$type<AskedAbout>().notNull().default({}),
    /** The order they are asked in. */
    position: integer("position").notNull().default(0),
    state: text("state", { enum: ASKED_STATES }).notNull().default("open"),
    answer: text("answer"),
    /** The links the answer came to. */
    made: jsonb("made").$type<{ role: LinkRole; thingId: string; detail: LinkDetail }[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("asked_open_idx").on(t.ownerId).where(sql`${t.state} = 'open'`),
    index("asked_note_idx").on(t.noteId),
    index("asked_entry_idx").on(t.entryId),
    check("asked_kind_check", sql`${t.kind} in (${inList(ASKED_KINDS)})`),
    check("asked_state_check", sql`${t.state} in (${inList(ASKED_STATES)})`),
  ],
);

// ---------------------------------------------------------------------------
// Connections to outside services, each made by its owner and optional.
// ---------------------------------------------------------------------------

/** What the assistant remembers about a connection besides its secret. */
export interface ConnectionData {
  /** Immich: your own user id there, to tell your photos from ones a partner shares with you. */
  userId?: string;
  /** Immich: recognized people never to suggest, such as yourself. */
  leaveOut?: string[];
  /** Immich: when your photos were last put into groups to write about, and whether your albums could be seen then. */
  grouped?: { at: string; albums: boolean };
  /** Calendar: where you were when you connected it, as a timezone name. */
  timezone?: string;
}

export const connectorAccounts = pgTable(
  "connector_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    connector: text("connector", { enum: CONNECTORS }).notNull(),
    /** The key or secret address, encrypted (secrets.ts). It never goes to the app or into a log. */
    secret: text("secret").notNull(),
    /** Whose account it is, as the service calls them. */
    name: text("name"),
    data: jsonb("data").$type<ConnectionData>().notNull().default({}),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("connector_accounts_one_immich_idx")
      .on(t.ownerId)
      .where(sql`${t.connector} = 'immich'`),
    check("connector_accounts_connector_check", sql`${t.connector} in (${inList(CONNECTORS)})`),
  ],
);

// ---------------------------------------------------------------------------
// The assisted session. One row per run of a model on a day; the latest run is
// the one the day shows. Everything sent and received is kept, so a day can be
// worked out again when models improve. (The login table above is "session",
// which is why this one is not simply called "sessions".)
// ---------------------------------------------------------------------------

/** A question as it is stored. What it is about is kept by position in the model's reply. */
export interface StoredQuestion {
  id: string;
  kind: QuestionKind;
  text: string;
  /** Position of the entry in the reply that it is about. Null when it is about the day. */
  entry: number | null;
  choices: { value: string; label: string }[];
  state: "open" | "answered" | "skipped";
  answer: string | null;
  /** For "which": the name it settles, as `resolutions` is keyed. */
  key?: string;
  /** For "medium" and "reaction": positions of the links in that entry the answer goes on. */
  links?: number[];
}

/** One exchange with a model: what was sent, what came back, and what was made of it. */
export interface StoredExchange {
  at: string;
  system: string;
  user: string;
  reply: unknown;
  model: string | null;
  usage: Record<string, unknown> | null;
  problem: string | null;
}

export const daySessions = pgTable(
  "day_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    day: date("day", { mode: "string" }).notNull(),
    status: text("status", { enum: SESSION_STATUSES }).notNull().default("running"),
    provider: text("provider").notNull(),
    /** The model that answered, as the provider named it. */
    model: text("model"),
    /** A catch-up on an older day asks fewer questions. */
    compact: boolean("compact").notNull().default(false),
    /** The narration as it was when this run started. */
    journal: text("journal").notNull().default(""),
    /** The day's quick notes in the order they were numbered for the model. */
    noteIds: jsonb("note_ids").$type<string[]>().notNull().default([]),
    /** The day's photos in the groups they were numbered in for the model. */
    photos: jsonb("photos").$type<PhotoRef[][]>().notNull().default([]),
    /** The day's calendar events, in the order the reply counts them. */
    events: jsonb("events").$type<EventRef[]>().notNull().default([]),
    /** The model's checked reply. Answers to "how" questions are written into it. */
    extraction: jsonb("extraction").$type<CheckedReply>(),
    questions: jsonb("questions").$type<StoredQuestion[]>().notNull().default([]),
    /** Names that were asked about: which thing each one is, or "new". */
    resolutions: jsonb("resolutions").$type<Record<string, string>>().notNull().default({}),
    /** "That's enough": ask nothing more about this day. */
    enough: boolean("enough").notNull().default(false),
    transcript: jsonb("transcript").$type<StoredExchange[]>().notNull().default([]),
    /** Why it failed, in words fit to show. */
    error: text("error"),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("day_sessions_owner_day_idx").on(t.ownerId, t.day, t.createdAt),
    check("day_sessions_status_check", sql`${t.status} in (${inList(SESSION_STATUSES)})`),
  ],
);

/**
 * One row per entry a model proposed. Its id becomes the entry's id when it is
 * accepted. What it says is not stored here: it is worked out from the reply
 * and the log as they are when the day is read, so a suggestion never shows a
 * name as new after that name has joined the log.
 */
export const proposals = pgTable(
  "proposals",
  {
    id: uuid("id").primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => daySessions.id, { onDelete: "cascade" }),
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** Which one of the reply it is: its entries first, then what goes on a list. */
    position: integer("position").notNull(),
    status: text("status", { enum: PROPOSAL_STATUSES }).notNull().default("open"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex("proposals_session_position_idx").on(t.sessionId, t.position),
    check("proposals_status_check", sql`${t.status} in (${inList(PROPOSAL_STATUSES)})`),
  ],
);
