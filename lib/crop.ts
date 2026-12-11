// Crop views: an area can show just part of a sheet, optionally turned 90°/180°/270°.
// Everything placed on a drawing (element dots, flags) is stored in sheet coordinates
// (fractions of the whole page, 0–1), so changing the crop later never moves them on the sheet.
// These functions convert between the sheet and what's on screen (the view).

export type Box = { x: number; y: number; w: number; h: number };
export type Rotation = 0 | 90 | 180 | 270;
export type Point = { x: number; y: number };
const whole: Box = { x: 0, y: 0, w: 1, h: 1 };

export function rotation(v: unknown): Rotation {
  return v === 90 || v === 180 || v === 270 ? v : 0;
}

// A point on the sheet → where it shows in the view (0–1 of the view). Can fall outside 0–1.
export function pageToView(p: Point, crop: Box | null, rotate: Rotation): Point {
  const c = crop ?? whole;
  const u = (p.x - c.x) / c.w, v = (p.y - c.y) / c.h;
  switch (rotate) {
    case 90: return { x: 1 - v, y: u };
    case 180: return { x: 1 - u, y: 1 - v };
    case 270: return { x: v, y: 1 - u };
    default: return { x: u, y: v };
  }
}

// A point in the view → the same point on the sheet.
export function viewToPage(q: Point, crop: Box | null, rotate: Rotation): Point {
  const c = crop ?? whole;
  let u: number, v: number;
  switch (rotate) {
    case 90: u = q.y; v = 1 - q.x; break;
    case 180: u = 1 - q.x; v = 1 - q.y; break;
    case 270: u = 1 - q.y; v = q.x; break;
    default: u = q.x; v = q.y;
  }
  return { x: c.x + u * c.w, y: c.y + v * c.h };
}

function boxFrom(a: Point, b: Point): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}
export const boxPageToView = (b: Box, crop: Box | null, r: Rotation) => boxFrom(pageToView({ x: b.x, y: b.y }, crop, r), pageToView({ x: b.x + b.w, y: b.y + b.h }, crop, r));
export const boxViewToPage = (b: Box, crop: Box | null, r: Rotation) => boxFrom(viewToPage({ x: b.x, y: b.y }, crop, r), viewToPage({ x: b.x + b.w, y: b.y + b.h }, crop, r));

export const inView = (q: Point) => q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1;

// Width ÷ height of the view, from the sheet's own width ÷ height.
export function viewAspect(pageAspect: number, crop: Box | null, rotate: Rotation): number {
  const c = crop ?? whole;
  const a = (c.w * pageAspect) / c.h;
  return rotate === 90 || rotate === 270 ? 1 / a : a;
}
