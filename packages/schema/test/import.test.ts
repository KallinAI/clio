import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatEntryDate, formatPartialDate, parseEntryDate, parseImportText, parsePartialDate } from "../src/index.ts";

const HEADER = '{"type":"header","format":1,"source":"t"}';
const GRANDMA = '{"type":"thing","id":"p:g","kind":"person","name":"Grandma Jo"}';
const errorsOf = (...lines: string[]) => parseImportText(lines.join("\n")).errors;

describe("partial dates", () => {
  it("keeps the precision it was given", () => {
    expect(parsePartialDate("2014")).toEqual({ date: "2014-01-01", precision: "year" });
    expect(parsePartialDate("2014-06")).toEqual({ date: "2014-06-01", precision: "month" });
    expect(parsePartialDate("2014-06-21")).toEqual({ date: "2014-06-21", precision: "day" });
  });

  it("never shows more precision than is known", () => {
    expect(formatPartialDate("2019-05-01", "month")).toBe("2019-05");
    expect(formatPartialDate("2019-01-01", "year")).toBe("2019");
    expect(formatPartialDate("2019-05-14", "day")).toBe("2019-05-14");
  });

  it("rejects impossible dates", () => {
    for (const bad of ["2014-13", "2014-02-30", "2023-02-29", "14-06-21", "2014/06/21", "June 2014", ""]) {
      expect(parsePartialDate(bad), bad).toBeNull();
    }
    expect(parsePartialDate("2024-02-29")).not.toBeNull();
  });
});

describe("the date of an entry", () => {
  it("can be unknown, which is not the same as left out", () => {
    expect(parseEntryDate("unknown")).toEqual({ day: null, datePrecision: "unknown" });
    expect(parseEntryDate("2019-05")).toEqual({ day: "2019-05-01", datePrecision: "month" });
    for (const bad of ["", "Unknown", "sometime", "2019-13"]) expect(parseEntryDate(bad), bad).toBeNull();
    for (const date of ["unknown", "2019", "2019-05", "2019-05-14"]) {
      const when = parseEntryDate(date);
      expect(when && formatEntryDate(when.day, when.datePrecision)).toBe(date);
    }
    expect(errorsOf(HEADER, '{"type":"entry","id":"e:1","date":"unknown","title":"Read Dune"}')).toEqual([]);
    expect(errorsOf(HEADER, '{"type":"entry","id":"e:1","title":"Read Dune"}').map(({ line }) => line)).toEqual([2]);
  });

  it("is always known for something ticked off a list", () => {
    const errors = errorsOf(HEADER, GRANDMA, '{"type":"list","id":"l","name":"To see","items":[{"thing":"p:g","done":"unknown"}]}');
    expect(errors.map(({ line }) => line)).toEqual([3]);
  });
});

describe("backfill format", () => {
  it("accepts the sample fixture", () => {
    const text = readFileSync(new URL("../../../fixtures/sample.jsonl", import.meta.url), "utf8");
    const parsed = parseImportText(text);
    expect(parsed.errors).toEqual([]);
    expect(parsed.header?.source).toBe("sample");
    expect(parsed.things).toHaveLength(6);
    expect(parsed.entries).toHaveLength(3);
  });

  it('requires a "with" link to say how you were with the person', () => {
    const errors = errorsOf(
      HEADER,
      GRANDMA,
      '{"type":"entry","id":"e:1","date":"2019-05","links":[{"thing":"p:g","role":"with"}]}',
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]?.line).toBe(3);
    expect(errors[0]?.message).toContain("detail.medium");
  });

  it("accepts unknown as a medium, kept distinct from in person", () => {
    expect(
      errorsOf(HEADER, GRANDMA, '{"type":"entry","id":"e:1","date":"2019","links":[{"thing":"p:g","role":"with","detail":{"medium":"unknown"}}]}'),
    ).toEqual([]);
  });

  it("rejects a medium on anything but a with link", () => {
    const errors = errorsOf(
      HEADER,
      '{"type":"thing","id":"pl:j","kind":"place","name":"Joe\'s"}',
      '{"type":"entry","id":"e:1","date":"2019","links":[{"thing":"pl:j","role":"at","detail":{"medium":"in_person"}}]}',
    );
    expect(errors.map((e) => e.line)).toEqual([3]);
  });

  it("rejects unknown fields with the line number", () => {
    const errors = errorsOf(HEADER, '{"type":"thing","id":"p:g","kind":"person","name":"Grandma Jo","nickname":"G"}');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.line).toBe(2);
  });

  it("rejects fields that do not belong to the kind", () => {
    const errors = errorsOf(HEADER, '{"type":"thing","id":"p:g","kind":"person","name":"Grandma Jo","data":{"cuisine":"Thai"}}');
    expect(errors.map((e) => e.line)).toEqual([2]);
  });

  it("requires the header first and only once", () => {
    expect(errorsOf(GRANDMA).some((e) => e.message.includes("first line must be the header"))).toBe(true);
    expect(errorsOf(HEADER, HEADER).some((e) => e.message.includes("Only one header"))).toBe(true);
    expect(errorsOf("").some((e) => e.message.includes("first line must be the header"))).toBe(true);
  });

  it("requires an id on every record", () => {
    const errors = errorsOf(HEADER, '{"type":"entry","date":"2019"}');
    expect(errors.map((e) => e.line)).toEqual([2]);
  });

  it("reports a repeated id", () => {
    const errors = errorsOf(HEADER, GRANDMA, GRANDMA);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.line).toBe(3);
    expect(errors[0]?.message).toContain("Duplicate");
  });

  it("reports broken JSON and records it does not know, without throwing", () => {
    const errors = errorsOf(HEADER, "{not json", '{"type":"gift","id":"g:1","description":"Wool blanket"}');
    expect(errors.map((e) => e.line)).toEqual([2, 3]);
    expect(errors[1]?.message).toBe('There is no record of type "gift"');
  });

  it("holds what an entry says for a tag against its tags", () => {
    const gift = (more: object) => JSON.stringify({ type: "entry", id: "g", date: "2019-12-25", ...more });
    const said = [{ tag: "Gift", detail: "What it is", words: "wool blanket" }];
    expect(errorsOf(HEADER, gift({ tags: ["gift"], tagDetails: said }))).toEqual([]);
    expect(errorsOf(HEADER, gift({ tagDetails: said }))).toEqual([{ line: 2, message: 'tagDetails.0: "Gift" is not one of its tags' }]);
    expect(errorsOf(HEADER, gift({ tags: ["gift"], tagDetails: [{ tag: "gift", detail: "To" }] }))[0]?.message).toContain("Either a thing or words");
  });

  it("wants one record for a tag, and each detail once", () => {
    const tag = (id: string, name: string, details?: object[]) => JSON.stringify({ type: "tag", id, name, ...(details ? { details } : {}) });
    expect(errorsOf(HEADER, tag("a", "hike", [{ name: "Trail", kind: "place" }, { name: "Miles", kind: "words" }]))).toEqual([]);
    expect(errorsOf(HEADER, tag("a", "hike"), tag("b", "Hike"))).toEqual([{ line: 3, message: '"Hike" is the same tag as on line 2' }]);
    expect(errorsOf(HEADER, tag("a", "hike", [{ name: "Trail", kind: "words" }, { name: "trail", kind: "words" }]))[0]?.message).toContain('Two details are called "trail"');
    // Not what the app would let you call one, but what is in a log has to come in again.
    expect(errorsOf(HEADER, tag("a", "hike, long"))).toEqual([]);
  });

  it("puts nothing on a list that fills itself", () => {
    const list = (more: object) => JSON.stringify({ type: "list", id: "l", name: "Gifts", tag: "gift", ...more });
    expect(errorsOf(HEADER, list({}))).toEqual([]);
    for (const more of [{ items: [{ line: "Socks" }] }, { ranked: true }, { ticksOff: true }]) expect(errorsOf(HEADER, list(more))[0]?.message).toContain("fills itself");
  });

  it("ignores blank lines and keeps real line numbers", () => {
    const errors = errorsOf(HEADER, "", "", '{"type":"thing","id":"x","kind":"planet","name":"Mars"}');
    expect(errors.map((e) => e.line)).toEqual([4]);
  });
});
