// Reads element labels the drawing already has (e.g. Facet's panel numbers S08, W310, N201)
// from a PDF page's text, with where each sits on the sheet and the detail it points to
// (e.g. "2 / HS-8"). Positions are sheet fractions (0–1), as everything else on drawings.

export type TextItem = { str: string; x: number; y: number }; // centre of the text on the sheet
export type FoundLabel = { label: string; x: number; y: number; detail: string; repeats: number };

// Panel-style labels: 1–2 letters then 2–4 digits, optionally a letter (S08, W310, N201, E05A).
export const defaultLabelPattern = /^[A-Z]{1,2}\d{2,4}[A-Z]?$/;
const detailPattern = /^(\d{1,3})\s*\/\s*([A-Z]{1,4}-?\d{1,3})$/;

// Finds labels inside the given part of the sheet. When the same label shows twice (e.g. on an
// elevation and in a callout), the first is kept and the count of repeats is reported.
export function findLabels(items: TextItem[], within: { x: number; y: number; w: number; h: number } | null, pattern = defaultLabelPattern): FoundLabel[] {
  const inside = (i: TextItem) => !within || (i.x >= within.x && i.x <= within.x + within.w && i.y >= within.y && i.y <= within.y + within.h);
  const clean = items.map((i) => ({ ...i, str: i.str.trim().toUpperCase().replace(/\s+/g, " ") })).filter((i) => i.str && inside(i));
  const details = clean.filter((i) => detailPattern.test(i.str));
  const found = new Map<string, FoundLabel>();
  for (const i of clean) {
    if (!pattern.test(i.str)) continue;
    const seen = found.get(i.str);
    if (seen) {
      seen.repeats++;
      continue;
    }
    // The detail reference printed with the label: the nearest one just below or beside it.
    let best: { d: number; text: string } | null = null;
    for (const d of details) {
      const dx = d.x - i.x, dy = d.y - i.y;
      if (dy < -0.004 || dy > 0.02 || Math.abs(dx) > 0.03) continue;
      const dist = Math.hypot(dx, dy);
      if (!best || dist < best.d) best = { d: dist, text: d.str.replace(detailPattern, "$1/$2") };
    }
    found.set(i.str, { label: i.str, x: i.x, y: i.y, detail: best?.text ?? "", repeats: 0 });
  }
  return [...found.values()];
}
