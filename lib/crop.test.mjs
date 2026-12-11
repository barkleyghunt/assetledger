import { test } from "node:test";
import assert from "node:assert/strict";
import { boxPageToView, boxViewToPage, inView, pageToView, viewAspect, viewToPage } from "./crop.ts";

const close = (a, b) => assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9, `${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
const crop = { x: 0.5, y: 0.1, w: 0.4, h: 0.5 };

test("no crop, no turn: the view is the sheet", () => {
  close(pageToView({ x: 0.3, y: 0.7 }, null, 0), { x: 0.3, y: 0.7 });
});

test("a crop maps its corners to the view's corners", () => {
  close(pageToView({ x: 0.5, y: 0.1 }, crop, 0), { x: 0, y: 0 });
  close(pageToView({ x: 0.9, y: 0.6 }, crop, 0), { x: 1, y: 1 });
  assert.equal(inView(pageToView({ x: 0.2, y: 0.2 }, crop, 0)), false, "outside the crop");
});

test("turning: the sheet's top-left goes to the view's top-right at 90°", () => {
  close(pageToView({ x: 0.5, y: 0.1 }, crop, 90), { x: 1, y: 0 });
  close(pageToView({ x: 0.5, y: 0.1 }, crop, 180), { x: 1, y: 1 });
  close(pageToView({ x: 0.5, y: 0.1 }, crop, 270), { x: 0, y: 1 });
});

test("sheet → view → sheet comes back exactly, for every turn; boxes too", () => {
  for (const r of [0, 90, 180, 270]) {
    const p = { x: 0.61, y: 0.37 };
    close(viewToPage(pageToView(p, crop, r), crop, r), p);
    const b = { x: 0.6, y: 0.2, w: 0.1, h: 0.05 };
    const back = boxViewToPage(boxPageToView(b, crop, r), crop, r);
    for (const k of ["x", "y", "w", "h"]) assert.ok(Math.abs(back[k] - b[k]) < 1e-9, `${r} ${k}`);
  }
});

test("view shape follows the crop and the turn", () => {
  assert.equal(viewAspect(1.5, null, 0), 1.5);
  assert.equal(viewAspect(1.5, { x: 0, y: 0, w: 0.5, h: 0.5 }, 0), 1.5);
  assert.ok(Math.abs(viewAspect(1.5, { x: 0, y: 0, w: 0.5, h: 0.25 }, 90) - 1 / 3) < 1e-9);
});
