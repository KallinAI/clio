import type { EntryLinkDTO, ThingDTO } from "@clio/schema";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2019" stays "2019", "2019-05" becomes "May 2019", "2019-05-14" becomes "May 14, 2019". */
export function formatDate(date: string): string {
  const [year, month, day] = date.split("-");
  const monthName = month ? MONTHS[Number(month) - 1] : undefined;
  if (!year || !monthName) return date;
  return day ? `${monthName} ${Number(day)}, ${year}` : `${monthName} ${year}`;
}

const ROLE_WORDS: Record<EntryLinkDTO["role"], string> = {
  at: "at",
  with: "with",
  ate: "ate",
  drank: "drank",
  watched: "watched",
  read: "read",
  listened: "listened to",
  played: "played",
  mentioned: "mentioned",
};

const MEDIUM_WORDS: Record<string, string> = {
  in_person: "in person",
  call: "call",
  video: "video call",
  message: "message",
};

/** A short phrase for one link, such as "with Grandma Jo · in person" or "ate Short rib · loved". */
export function describeLink(link: EntryLinkDTO): string {
  const extras = [link.detail.medium ? MEDIUM_WORDS[link.detail.medium] : undefined, link.detail.reaction].filter(
    (part): part is string => Boolean(part),
  );
  return [`${ROLE_WORDS[link.role]} ${link.thing.name}`, ...extras].join(" · ");
}

export const KIND_HEADINGS: Record<ThingDTO["kind"], string> = {
  person: "People",
  place: "Places",
  dish: "Dishes",
  work: "Books, films and shows",
};
