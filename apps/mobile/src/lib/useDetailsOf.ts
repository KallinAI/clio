import { TAG_STARTERS, type TagDetailDTO } from "@forget-me-not/schema";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { norm } from "./draftThing";

/** What a tag can say more about, by its name. One you never used before has the details it starts with, if it has any. */
export function useDetailsOf(): (tag: string) => readonly Pick<TagDetailDTO, "name" | "kind">[] {
  const { data: known } = useQuery({ queryKey: ["log", "tags"], queryFn: api.tags });
  return (tag) => (known && (known.find(({ name }) => norm(name) === norm(tag)) ?? TAG_STARTERS.find(({ name }) => name === norm(tag)))?.details) ?? [];
}
