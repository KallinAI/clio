/** Something that several things on a list have in common, such as being in Chicago, to narrow the list down by. */
export interface Trait {
  /** What it is about: only one of each group can be picked. */
  group: string;
  value: string;
  label: string;
  /** Goes by time: the latest is offered first, and not the most common. */
  latestFirst?: true;
}

export interface Facet extends Trait {
  count: number;
}

export interface FacetGroup {
  group: string;
  facets: Facet[];
}

/** What a list can be narrowed down by, from the traits of each thing on it. What everything has in common is left out. */
export function groupFacets(all: readonly (readonly Trait[])[]): FacetGroup[] {
  const groups = new Map<string, Map<string, Facet>>();
  for (const trait of all.flat()) {
    const group = groups.get(trait.group) ?? new Map<string, Facet>();
    groups.set(trait.group, group);
    const known = group.get(trait.value);
    if (known) known.count++;
    else group.set(trait.value, { ...trait, count: 1 });
  }
  return [...groups]
    .map(([group, facets]) => ({
      group,
      facets: [...facets.values()].filter(({ count }) => count < all.length).sort((a, b) => (a.latestFirst ? b.value.localeCompare(a.value) : b.count - a.count || a.label.localeCompare(b.label))),
    }))
    .filter(({ facets }) => facets.length > 0);
}

const isSame = (a: Trait, b: Trait) => a.group === b.group && a.value === b.value;

export const hasAll = (its: readonly Trait[], picked: readonly Trait[]) => picked.every((want) => its.some((trait) => isSame(trait, want)));

/** Picks one, in place of another of its group, or lets go of it. */
export const toggled = (picked: Facet[], facet: Facet): Facet[] => [...picked.filter(({ group }) => group !== facet.group), ...(picked.some((one) => isSame(one, facet)) ? [] : [facet])];

/** Without accents and capitals, so "cafe" finds "Café". */
const plainText = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/** Whether every word that was typed is in what something says. */
export function saysAll(said: readonly (string | null | undefined)[], typed: string): boolean {
  const text = plainText(said.filter(Boolean).join(" "));
  return plainText(typed)
    .split(/\s+/)
    .every((word) => text.includes(word));
}
