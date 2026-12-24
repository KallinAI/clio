import { describe, expect, it } from "vitest";
import type { ImmichPhoto } from "../src/connect/immich.ts";
import { type NoteFile, sortOut } from "../src/connect/onNotes.ts";

/** Which photo in Immich a file on a note is. All here are exactly as long, or there would be nothing to tell apart. */

const DAY = "2026-04-22";
const before = (day: string, days = 1) => new Date(Date.parse(`${day}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
const after = (day: string, days = 1) => before(day, -days);
/** By the clock in Chicago in April, five hours behind London. */
const moment = (clock: string, day = DAY, hours = 5) => new Date(Date.parse(`${day}T${clock}:00Z`) + hours * 3_600_000).toISOString();

/** One in Immich, called by its time. */
const photo = (clock: string, some: Partial<ImmichPhoto> = {}, day = DAY): ImmichPhoto => ({
  id: day === DAY ? clock : `${day} ${clock}`,
  kind: "photo",
  takenAt: moment(clock, day),
  takenLocal: `${day}T${clock}:00`,
  latitude: 41.9,
  longitude: -87.6,
  area: null,
  town: null,
  isFromCamera: true,
  people: [],
  byteSize: 2048,
  app: null,
  ...some,
});
/** One on a note, called by when that was written. What is in it is its own, unless it says otherwise. */
const file = (clock: string, some: Partial<NoteFile> = {}, day = DAY): NoteFile => {
  const id = `note ${day === DAY ? "" : `${day} `}${clock}`;
  return { id, noteId: id, day, capturedAt: new Date(moment(clock, day)), timezone: "America/Chicago", kind: "photo", byteSize: 2048, sha256: id, immichId: null, takenAt: null, lat: null, lng: null, ...some };
};
/** What it was taken for before. */
const known = ({ id, takenAt, latitude, longitude }: ImmichPhoto): Partial<NoteFile> => ({ immichId: id, takenAt: new Date(takenAt), lat: latitude, lng: longitude });

function* orders<T>(all: readonly T[]): Generator<T[]> {
  if (all.length === 0) yield [];
  for (const [at, one] of all.entries()) for (const rest of orders(all.filter((_, other) => other !== at))) yield [one, ...rest];
}
/** What each file is, whatever the order they come in: the photo's name, null for one in doubt, and nothing for one that is left alone. */
const whichAre = (files: readonly NoteFile[], photos: readonly ImmichPhoto[]) => {
  const answers = new Set<string>();
  for (const some of orders(files)) {
    for (const its of orders(photos)) {
      const found = sortOut(some, its);
      answers.add(JSON.stringify(files.flatMap(({ id }) => (found.has(id) ? [[id, found.get(id)?.map((one) => one.id) ?? null]] : []))));
    }
  }
  expect([...answers]).toHaveLength(1);
  return Object.fromEntries(JSON.parse([...answers][0] ?? "[]") as [string, string[] | null][]);
};

describe("a file on a note", () => {
  it("is the only one of its length, on that day or the one before", () => {
    expect(whichAre([file("21:00")], [photo("10:00")])).toEqual({ "note 21:00": ["10:00"] });
    expect(whichAre([file("09:00")], [photo("22:00", {}, before(DAY))])).toEqual({ "note 09:00": [`${before(DAY)} 22:00`] });
    // Written a week later for that day.
    expect(whichAre([file("09:00", { capturedAt: new Date(moment("09:00", after(DAY, 7))) })], [photo("22:00")])).toEqual({ "note 09:00": ["22:00"] });
    // A camera of which the clock is wrong.
    expect(whichAre([file("09:00")], [photo("15:00")])).toEqual({ "note 09:00": ["15:00"] });
  });

  it("can be a screenshot, for which a note has no other word", () => {
    expect(whichAre([file("21:00")], [photo("10:00", { kind: "screenshot", isFromCamera: false, latitude: null, longitude: null }), photo("11:00", { kind: "video" })])).toEqual({ "note 21:00": ["10:00"] });
  });

  it("is none of another length or kind, or of two days before", () => {
    expect(whichAre([file("21:00")], [photo("10:00", { byteSize: 2049 }), photo("11:00", { byteSize: null }), photo("12:00", { kind: "video" }), photo("13:00", {}, before(DAY, 2))])).toEqual({});
  });

  it("is never the same photo as another one", () => {
    expect(whichAre([file("10:00"), file("21:00")], [photo("10:00"), photo("21:00")])).toEqual({ "note 10:00": ["10:00"], "note 21:00": ["21:00"] });
    // The one left over, though it was taken hours before.
    expect(whichAre([file("10:05"), file("21:00")], [photo("10:00"), photo("15:00")])).toEqual({ "note 10:05": ["10:00"], "note 21:00": ["15:00"] });
    expect(whichAre([file("12:00"), file("18:00")], [photo("09:00"), photo("15:00")])).toEqual({ "note 12:00": ["09:00"], "note 18:00": ["15:00"] });
  });

  it("is the one that was taken just before it was written", () => {
    expect(whichAre([file("21:00")], [photo("10:00"), photo("20:55")])).toEqual({ "note 21:00": ["20:55"] });
    expect(whichAre([file("00:05")], [photo("23:58", {}, before(DAY)), photo("00:02", { byteSize: 1 }), photo("15:00", {}, before(DAY))])).toEqual({ "note 00:05": [`${before(DAY)} 23:58`] });
    // The other one is not in Immich.
    expect(whichAre([file("10:03"), file("21:00")], [photo("10:00")])).toEqual({ "note 10:03": ["10:00"] });
    // One after the other, each with its note.
    expect(whichAre([file("10:01"), file("10:05"), file("10:09")], [photo("10:00"), photo("10:04"), photo("10:08")])).toEqual({ "note 10:01": ["10:00"], "note 10:05": ["10:04"], "note 10:09": ["10:08"] });
  });

  it("is not one that was taken after it was written, when there is another", () => {
    expect(whichAre([file("12:00")], [photo("10:00"), photo("15:00")])).toEqual({ "note 12:00": ["10:00"] });
    expect(whichAre([file("12:00"), file("18:00")], [photo("15:00")])).toEqual({ "note 18:00": ["15:00"] });
    expect(whichAre([file("09:00")], [photo("10:00"), photo("15:00")])).toEqual({});
    // Nor when all others are taken.
    expect(whichAre([file("12:00"), file("10:05")], [photo("10:00"), photo("15:00")])).toEqual({ "note 10:05": ["10:00"] });
    // The two clocks are not the same to the second.
    expect(whichAre([file("12:00")], [photo("12:01"), photo("10:00")])).toEqual({ "note 12:00": ["12:01"] });
  });

  it("is one of its own day before one of the day before", () => {
    expect(whichAre([file("21:00")], [photo("10:00"), photo("22:00", {}, before(DAY))])).toEqual({ "note 21:00": ["10:00"] });
  });

  it("stays open when nothing tells", () => {
    expect(whichAre([file("21:00")], [photo("10:00"), photo("14:00")])).toEqual({});
    expect(whichAre([file("21:00"), file("22:00")], [photo("10:00")])).toEqual({});
    expect(whichAre([file("21:00"), file("22:00")], [photo("10:00"), photo("14:00")])).toEqual({});
    expect(whichAre([file("21:00")], [photo("20:55"), photo("20:58")])).toEqual({});
    // One of the evening before that was written about today could be on either note.
    expect(whichAre([file("21:00"), file("09:00", {}, after(DAY))], [photo("10:00")])).toEqual({});
    expect(whichAre([file("21:00"), file("21:00", { id: "another", sha256: "another" })], [photo("20:55"), photo("20:58")])).toEqual({});
  });

  it("is on every note that has the same file", () => {
    expect(whichAre([file("21:00", { sha256: "same" }), file("22:00", { sha256: "same" })], [photo("10:00")])).toEqual({ "note 21:00": ["10:00"], "note 22:00": ["10:00"] });
    // It was there when the first of them was written.
    expect(whichAre([file("12:00", { sha256: "same" }), file("22:00", { sha256: "same" })], [photo("10:00"), photo("21:55")])).toEqual({ "note 12:00": ["10:00"], "note 22:00": ["10:00"] });
    // Two days later it is not looked for.
    expect(whichAre([file("21:00", { sha256: "same" }), file("21:00", { sha256: "same" }, after(DAY, 2))], [photo("10:00"), photo("10:00", { byteSize: 1 }, after(DAY, 2))])).toEqual({ "note 21:00": ["10:00"] });
  });
});

describe("a copy in Immich", () => {
  // Without where it was, Immich may not know the timezone either, and then only one of the two clocks is the same.
  const lost = { latitude: null, longitude: null };
  it("is the same photo, and the one that says where it was comes first", () => {
    const copies = [photo("10:00", { id: "elsewhere", takenAt: moment("10:00", DAY, 0), ...lost }), photo("10:00"), photo("15:00", { id: "in London", takenAt: moment("10:00"), ...lost })];
    for (const its of orders(copies)) {
      const [first, ...others] = sortOut([file("21:00")], its).get("note 21:00")?.map(({ id }) => id) ?? [];
      expect(first).toBe("10:00");
      expect(others.sort()).toEqual(["elsewhere", "in London"]);
      // That one also says when it was: just before this note, unlike another one.
      expect(sortOut([file("10:05")], [...its, photo("08:00")]).get("note 10:05")?.[0]?.id).toBe("10:00");
    }
  });

  it("is not told apart from the one it was known as", () => {
    const [one, other] = [photo("10:00", { id: "one" }), photo("10:00", { id: "other" })];
    for (const its of orders([one, other])) {
      expect(sortOut([file("21:00", known(one))], its).get("note 21:00")?.[0]?.id).toBe("one");
      expect(sortOut([file("21:00", known(other))], its).get("note 21:00")?.[0]?.id).toBe("other");
      // One that says where it was is better than one that does not.
      expect(sortOut([file("21:00", known(other))], its.map((photo) => (photo === other ? { ...photo, ...lost } : photo))).get("note 21:00")?.[0]?.id).toBe("one");
    }
  });
});

describe("a file that was known already", () => {
  const morning = photo("10:00");

  it("stays what it was when another photo or another file comes", () => {
    const its = file("21:00", known(morning));
    expect(whichAre([its], [morning, photo("14:00")])).toEqual({ "note 21:00": ["10:00"] });
    expect(whichAre([its, file("22:00")], [morning])).toEqual({ "note 21:00": ["10:00"] });
    expect(whichAre([its, file("22:00")], [morning, photo("14:00")])).toEqual({ "note 21:00": ["10:00"], "note 22:00": ["14:00"] });
    // This one could be nothing else, and that is no reason to say something else about the other.
    expect(whichAre([its, file("12:00")], [morning, photo("14:00")])).toEqual({ "note 21:00": ["10:00"] });
    // It was the only one, taken with a camera of which the clock is wrong.
    const early = file("09:00", known(morning));
    expect(whichAre([early], [morning, photo("22:00", {}, before(DAY))])).toEqual({ "note 09:00": [`${before(DAY)} 22:00`] });
    expect(whichAre([early, file("21:00")], [morning, photo("14:00")])).toEqual({ "note 09:00": ["10:00"], "note 21:00": ["14:00"] });
    const [night, noon] = [file("21:00", known(morning)), file("22:00", known(photo("14:00")))];
    expect(whichAre([night, noon, file("15:00")], [morning, photo("14:00"), photo("18:00")])).toEqual({ "note 21:00": ["10:00"], "note 22:00": ["14:00"] });
  });

  it("is found again when Immich calls it something else now", () => {
    expect(whichAre([file("21:00", { ...known(morning), immichId: "before" })], [morning, photo("14:00")])).toEqual({ "note 21:00": ["10:00"] });
  });

  it("is left alone when that one is gone, or of a day that is not looked at", () => {
    expect(whichAre([file("21:00", known(morning))], [photo("14:00")])).toEqual({});
    expect(whichAre([file("21:00", known(photo("22:00", {}, before(DAY))))], [photo("22:30", {}, after(DAY))])).toEqual({});
    expect(whichAre([file("09:00", known(photo("08:00")))], [photo("22:00", {}, before(DAY))])).toEqual({});
  });

  it("gives way to a photo that goes with it better and came later", () => {
    expect(whichAre([file("21:00", known(morning))], [morning, photo("20:55")])).toEqual({ "note 21:00": ["20:55"] });
    const lastNight = photo("22:00", {}, before(DAY));
    expect(whichAre([file("21:00", known(lastNight))], [lastNight, morning])).toEqual({ "note 21:00": ["10:00"] });
    // The day before was looked at first.
    expect(whichAre([file("21:00", known(photo("22:00", {}, before(DAY))))], [morning])).toEqual({ "note 21:00": ["10:00"] });
    expect(whichAre([file("21:00", known(photo("22:00", {}, before(DAY))))], [morning, photo("14:00")])).toEqual({});
  });

  it("gives way to a file that goes with the photo better and came later", () => {
    expect(whichAre([file("21:00", known(morning)), file("10:03")], [morning])).toEqual({ "note 21:00": null, "note 10:03": ["10:00"] });
    expect(whichAre([file("21:00", known(morning)), file("10:03")], [morning, photo("14:00")])).toEqual({ "note 21:00": ["14:00"], "note 10:03": ["10:00"] });
  });

  it("is in doubt when two different ones were taken for the same photo", () => {
    const [one, other] = [file("21:00", known(morning)), file("22:00", known(morning))];
    expect(whichAre([one, other], [morning, photo("14:00")])).toEqual({ "note 21:00": null, "note 22:00": null });
    expect(whichAre([one, other], [morning, photo("21:55")])).toEqual({ "note 21:00": ["10:00"], "note 22:00": ["21:55"] });
    expect(whichAre([one, file("12:00", known(morning))], [morning, photo("14:00")])).toEqual({ "note 21:00": ["14:00"], "note 12:00": ["10:00"] });
    expect(whichAre([one, { ...other, sha256: one.sha256 }], [morning])).toEqual({ "note 21:00": ["10:00"], "note 22:00": ["10:00"] });
  });
});
