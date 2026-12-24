import { type DetailKind, type ImportEntry, type ImportList, type ImportTag, TAG_STARTERS } from "@forget-me-not/schema";

/**
 * Tags in an import: what each one that a file speaks of is in the log, and
 * where what an entry says for their details goes.
 *
 * A tag goes by its name. One out of an export is also known by its id, so a
 * new name it got since is followed, and so is that of a detail.
 */

export interface MyDetail {
  id: string;
  name: string;
  kind: DetailKind;
}
export interface MyTag {
  id: string;
  name: string;
  details: MyDetail[];
}

const norm = (name: string) => name.trim().toLowerCase();
/** What some tags come with when nobody says anything about them. */
const usualDetails = (name: string): NonNullable<ImportTag["details"]> => (TAG_STARTERS.find((starter) => starter.name === norm(name))?.details ?? []).map((detail) => ({ name: detail.name, kind: detail.kind }));

/** `newId` gives something new its id, which is the one from the file where that can be. */
export function tagsOf(mine: readonly MyTag[], inFile: readonly ImportTag[], isExport: boolean, newId: (fileId: string) => string) {
  const byName = new Map(mine.map((tag) => [norm(tag.name), { ...tag, details: [...tag.details] }]));
  const records = new Map(inFile.map((record) => [norm(record.name), record]));
  /** Those of the file that are known by their ids, by their names there. */
  const known = new Map<string, MyTag>();
  /** What has to be made: tags, and details of tags that are there. */
  const made: { tag: MyTag; record: ImportTag | undefined }[] = [];
  const added: { tag: MyTag; detail: MyDetail }[] = [];

  const find = (name: string) => known.get(norm(name)) ?? byName.get(norm(name));

  /** The tag of this name in the file, made when there is none. */
  function called(name: string): MyTag {
    const here = find(name);
    if (here) return here;
    const record = records.get(norm(name));
    // An export leaves out what there is none of. Anyone else may just not know that a gift has details.
    const details = record?.details ?? (isExport && record ? [] : usualDetails(name));
    const tag = { id: newId(record?.id ?? ""), name: record?.name ?? name.trim(), details: details.map((detail) => ({ id: newId(detail.id ?? ""), name: detail.name, kind: detail.kind })) };
    byName.set(norm(name), tag);
    made.push({ tag, record });
    return tag;
  }

  /** What the file says a detail is, or what it usually is, and the one it is here. */
  function detailCalled(tag: MyTag, tagName: string, name: string) {
    const isIt = (one: { name: string }) => norm(one.name) === norm(name);
    const inFile = records.get(norm(tagName))?.details?.find(isIt) ?? usualDetails(tagName).find(isIt);
    return { inFile, here: tag.details.find(({ id }) => id === inFile?.id) ?? tag.details.find(isIt) };
  }

  return {
    made,
    added,
    find,
    called,
    /** Says that a tag of the file is one of the log. */
    know(record: ImportTag, id: string | undefined) {
      const tag = [...byName.values()].find((one) => one.id === id);
      if (tag) known.set(norm(record.name), tag);
    },
    /** A detail of a tag. One that the tag does not have here is added, as long as anything says what it is. */
    detailOf(tagName: string, name: string): { tag: MyTag; detail: MyDetail } | undefined {
      const tag = called(tagName);
      const { here, inFile } = detailCalled(tag, tagName, name);
      if (here) return { tag, detail: here };
      if (!inFile) return undefined;
      const detail = { id: newId(inFile.id ?? ""), name: inFile.name, kind: inFile.kind };
      tag.details.push(detail);
      added.push({ tag, detail });
      return { tag, detail };
    },
    /** A record of an export with the names its tags and their details have here by now, to be held against what the log says. */
    withNamesHere<T extends object>(record: T): T {
      const { tags, tagDetails, tag, suggests } = record as Pick<ImportEntry, "tags" | "tagDetails"> & Partial<Pick<ImportList, "tag" | "suggests">>;
      const nameOf = (name: string) => find(name)?.name ?? name;
      const detailNow = (tagName: string, name: string) => {
        const its = find(tagName);
        return (its && detailCalled(its, tagName, name).here?.name) ?? name;
      };
      return {
        ...record,
        ...(tags && { tags: tags.map(nameOf) }),
        ...(tagDetails && { tagDetails: tagDetails.map((one) => ({ ...one, tag: nameOf(one.tag), detail: detailNow(one.tag, one.detail) })) }),
        ...(tag !== undefined && { tag: nameOf(tag) }),
        // Here it may be written in another way than the tag, and it may be no tag at all.
        ...(suggests?.tag !== undefined && norm(nameOf(suggests.tag)) !== norm(suggests.tag) && { suggests: { ...suggests, tag: nameOf(suggests.tag) } }),
      };
    },
  };
}
