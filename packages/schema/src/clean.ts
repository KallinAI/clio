/** A name as part of a pattern, whatever is in it: "O'Brien", "Florence + The Machine". */
export const literally = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** The first words of something, to tell it by. */
export const firstWords = (words: string): string => (words.length > 60 ? `${words.slice(0, 60).replace(/\s+\S*$/, "")}…` : words);

/** Without what says nothing: null, "", [] and {}. */
export const withoutEmpty = <T extends object>(record: T): T =>
  Object.fromEntries(Object.entries(record).filter(([, value]) => value !== null && value !== undefined && value !== "" && !(typeof value === "object" && Object.keys(value).length === 0))) as T;
