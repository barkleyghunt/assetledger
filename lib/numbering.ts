// Element numbers for any kind of heritage element, read off the drawings:
//   Location-Type-Number                e.g. S-WN-03      south elevation, window 3
//   Location-Type-Bay-Course-Number     e.g. S-ST-B04-C12-03  stone in bay 4, course 12 (masonry, cladding, slate)
//   Location can be two parts           e.g. L2-R204-DR-01   level 2, room 204, door 1
//   A suffix marks a piece broken in two: S-ST-B04-C12-03A, 03B.
// Ordering: on an elevation, left to right as you face it from outside, courses bottom up;
// inside, clockwise around the room from its entry door; on a roof, by slope, then eaves up.
// Numbers are never reused: always take the next number from the full list for the project.

export const elementTypes: Record<string, string> = {
  ST: "Stone", BR: "Brick", TC: "Terracotta", CS: "Cast stone", WN: "Window", DR: "Door", RF: "Roofing",
  MT: "Metalwork", WD: "Woodwork / millwork", PL: "Plaster", GL: "Glass / stained glass", FX: "Fixture / fitting", OT: "Other",
};

export type ElementNumber = { location: string; type: string; bay: number | null; course: number | null; number: number; suffix: string };

const seg = "[A-Z0-9]{1,6}";
const pattern = new RegExp(`^(${seg}(?:-${seg})?)-([A-Z]{2})-(?:B(\\d{1,3})-C(\\d{1,3})-)?(\\d{1,4})([A-Z]?)$`);

export function parseNumber(text: string): ElementNumber | null {
  const m = pattern.exec(text.trim().toUpperCase());
  if (!m || !elementTypes[m[2]]) return null;
  const n: ElementNumber = { location: m[1], type: m[2], bay: m[3] ? Number(m[3]) : null, course: m[4] ? Number(m[4]) : null, number: Number(m[5]), suffix: m[6] };
  return n.number > 0 && n.bay !== 0 && n.course !== 0 ? n : null;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function formatNumber(n: ElementNumber): string {
  if ((n.bay == null) !== (n.course == null)) throw new Error("A grid number needs both a bay and a course.");
  const grid = n.bay != null && n.course != null ? `B${pad(n.bay)}-C${pad(n.course)}-` : "";
  return `${n.location}-${n.type}-${grid}${pad(n.number)}${n.suffix}`;
}

// Drawing order: location, type, bay, course (bottom up), then number (left to right).
export function compareNumbers(a: ElementNumber, b: ElementNumber): number {
  return a.location.localeCompare(b.location, undefined, { numeric: true }) || a.type.localeCompare(b.type)
    || (a.bay ?? 0) - (b.bay ?? 0) || (a.course ?? 0) - (b.course ?? 0) || a.number - b.number || a.suffix.localeCompare(b.suffix);
}

export function sortNumbers(texts: string[]): string[] {
  const parsed = texts.map((t) => ({ t, n: parseNumber(t) }));
  return parsed.sort((x, y) => (x.n && y.n ? compareNumbers(x.n, y.n) : x.n ? -1 : y.n ? 1 : x.t.localeCompare(y.t))).map((x) => x.t);
}

// The group a number belongs to (same location, type, bay and course).
const group = (n: ElementNumber) => formatNumber({ ...n, number: 0, suffix: "" }).replace(/-00$/, "");

// The next free number in a group: after the highest used, so numbers are never reused.
export function nextNumber(existing: string[], at: Omit<ElementNumber, "number" | "suffix">): string {
  const key = group({ ...at, number: 0, suffix: "" });
  const used = existing.map(parseNumber).filter((n): n is ElementNumber => !!n && group(n) === key);
  return formatNumber({ ...at, number: used.reduce((max, n) => Math.max(max, n.number), 0) + 1, suffix: "" });
}

// Problems worth fixing before labels are printed: duplicates, numbers that don't follow the
// format, and missing numbers in a group (a gap may be an element not yet tagged).
export function checkNumbers(texts: string[]): { duplicates: string[]; invalid: string[]; gaps: string[] } {
  const seen = new Map<string, number>();
  const invalid: string[] = [];
  const groups = new Map<string, Set<number>>();
  for (const t of texts) {
    const n = parseNumber(t);
    if (!n) {
      invalid.push(t);
      continue;
    }
    const key = formatNumber(n);
    seen.set(key, (seen.get(key) ?? 0) + 1);
    if (!groups.has(group(n))) groups.set(group(n), new Set());
    groups.get(group(n))!.add(n.number);
  }
  const gaps: string[] = [];
  for (const [g, numbers] of groups) {
    const max = Math.max(...numbers);
    for (let i = 1; i < max; i++) if (!numbers.has(i)) gaps.push(`${g}-${pad(i)}`);
  }
  return { duplicates: [...seen].filter(([, c]) => c > 1).map(([k]) => k), invalid, gaps };
}
