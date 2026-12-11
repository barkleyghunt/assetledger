// The project map: areas on the key plan. Pure checks, so they can be tested.
export const areaKinds = ["elevation", "roof", "floor", "zone", "site"] as const;
export type AreaKind = (typeof areaKinds)[number];
export type Box = { x: number; y: number; w: number; h: number }; // fractions of the key plan, 0–1
export type Area = { code: string; name: string; kind: AreaKind; box: Box | null; documentId: string | null; page: number; crop?: Box | null; rotate?: 0 | 90 | 180 | 270; primaryBy?: string | null; primaryAt?: string | null };

// Whether a change touches the drawing itself (which sheet, page, crop or turn), so the
// consultant's confirmation of it as the primary drawing no longer holds.
export function drawingChanged(before: { documentId: string | null; page: number; crop: Box | null; rotate: number }, after: { documentId: string | null; page: number; crop?: Box | null; rotate?: number }): boolean {
  return before.documentId !== after.documentId || before.page !== after.page || (before.rotate ?? 0) !== (after.rotate ?? 0) || JSON.stringify(before.crop ?? null) !== JSON.stringify(after.crop ?? null);
}

export class AreaInputError extends Error {}

// The area code is the Location part of element numbers (S, RF, L2, L2-R204), so it must fit that format.
export function areaCode(v: unknown): string {
  const code = typeof v === "string" ? v.trim().toUpperCase() : "";
  if (!/^[A-Z0-9]{1,6}(?:-[A-Z0-9]{1,6})?$/.test(code)) throw new AreaInputError("Code: 1–6 letters or numbers, optionally two parts (e.g. S, RF, L2, L2-R204).");
  return code;
}

export function areaBox(v: unknown): Box | null {
  if (v == null) return null;
  const b = v as Record<string, unknown>;
  const n = (k: string) => (typeof b[k] === "number" && Number.isFinite(b[k]) ? (b[k] as number) : NaN);
  const box = { x: n("x"), y: n("y"), w: n("w"), h: n("h") };
  if (Object.values(box).some(Number.isNaN) || box.x < 0 || box.y < 0 || box.w < 0.01 || box.h < 0.01 || box.x + box.w > 1.0001 || box.y + box.h > 1.0001) {
    throw new AreaInputError("The box must sit inside the key plan.");
  }
  const r = (x: number) => Math.round(x * 10000) / 10000;
  return { x: r(box.x), y: r(box.y), w: r(box.w), h: r(box.h) };
}

export function areaInput(b: Record<string, unknown>): Area {
  const kind = b.kind as AreaKind;
  if (!areaKinds.includes(kind)) throw new AreaInputError("Choose elevation, roof, floor, zone or site.");
  const name = typeof b.name === "string" ? b.name.trim().replace(/\s+/g, " ") : "";
  if (!name || name.length > 80) throw new AreaInputError("Name is required (max 80 characters).");
  const page = b.page == null ? 1 : Number(b.page);
  if (!Number.isInteger(page) || page < 1 || page > 2000) throw new AreaInputError("Page must be a whole number from 1.");
  const documentId = typeof b.documentId === "string" && b.documentId ? b.documentId : null;
  const rotate = b.rotate == null ? 0 : Number(b.rotate);
  if (rotate !== 0 && rotate !== 90 && rotate !== 180 && rotate !== 270) throw new AreaInputError("Turn must be 0, 90, 180 or 270 degrees.");
  return { code: areaCode(b.code), name, kind, box: areaBox(b.box), documentId, page, crop: areaBox(b.crop), rotate };
}
