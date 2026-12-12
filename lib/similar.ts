import { elementTypes, parseNumber, sortNumbers } from "./numbering.ts";

// Elements that probably share a scope card with the one shown: linked to the same detail or
// sheet, placed on the same area, or numbered as the same type in the same place.
export type Link = { elementId: string; reference: string; detail: string };
export type Group = { key: string; label: string; ids: string[] };

const norm = (s: string) => s.trim().toUpperCase().replace(/\s+/g, " ");

export function similarGroups(source: string, elementIds: string[], links: Link[], positions: { elementId: string; area: string }[]): Group[] {
  const known = new Set(elementIds.filter((id) => id !== source));
  const groups: Group[] = [];
  const add = (key: string, label: string, ids: Iterable<string>) => {
    const list = sortNumbers([...new Set([...ids].filter((id) => known.has(id)))]);
    if (list.length && !groups.some((g) => g.ids.join() === list.join())) groups.push({ key, label, ids: list });
  };
  const mine = links.filter((l) => l.elementId === source);
  for (const l of mine.filter((l) => l.detail.trim())) {
    add(`detail:${norm(l.reference)}:${norm(l.detail)}`, `Detail ${l.detail.trim()} · ${l.reference}`,
      links.filter((x) => norm(x.reference) === norm(l.reference) && norm(x.detail) === norm(l.detail)).map((x) => x.elementId));
  }
  for (const ref of new Set(mine.map((l) => norm(l.reference)))) {
    const label = mine.find((l) => norm(l.reference) === ref)!.reference;
    add(`sheet:${ref}`, `Linked to ${label}`, links.filter((x) => norm(x.reference) === ref).map((x) => x.elementId));
  }
  const area = positions.find((p) => p.elementId === source)?.area;
  if (area) add(`area:${area}`, `On area ${area}`, positions.filter((p) => p.area === area).map((p) => p.elementId));
  const n = parseNumber(source);
  if (n) {
    add(`type:${n.location}:${n.type}`, `${elementTypes[n.type]} on ${n.location}`, [...known].filter((id) => {
      const m = parseNumber(id);
      return m && m.location === n.location && m.type === n.type;
    }));
  }
  return groups;
}
