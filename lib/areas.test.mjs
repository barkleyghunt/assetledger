import { test } from "node:test";
import assert from "node:assert/strict";
import { AreaInputError, areaBox, areaCode, areaInput } from "./areas.ts";

test("area codes match the Location part of element numbers", () => {
  assert.equal(areaCode(" s "), "S");
  assert.equal(areaCode("l2-r204"), "L2-R204");
  for (const bad of ["", "SOUTHELEV", "S-WN-01", "S_1", 5]) assert.throws(() => areaCode(bad), AreaInputError, String(bad));
});

test("boxes must sit inside the key plan", () => {
  assert.deepEqual(areaBox({ x: 0.1, y: 0.2, w: 0.3, h: 0.123456 }), { x: 0.1, y: 0.2, w: 0.3, h: 0.1235 });
  assert.equal(areaBox(null), null);
  for (const bad of [{ x: -0.1, y: 0, w: 0.2, h: 0.2 }, { x: 0.9, y: 0, w: 0.2, h: 0.2 }, { x: 0, y: 0, w: 0.005, h: 0.2 }, { x: "0", y: 0, w: 0.2, h: 0.2 }]) {
    assert.throws(() => areaBox(bad), AreaInputError);
  }
});

test("an area needs a kind and a name; page defaults to 1", () => {
  assert.deepEqual(areaInput({ code: "s", name: " South  elevation ", kind: "elevation", documentId: "d1" }),
    { code: "S", name: "South elevation", kind: "elevation", box: null, documentId: "d1", page: 1, crop: null, rotate: 0 });
  assert.throws(() => areaInput({ code: "S", name: "x", kind: "wall" }), /Choose elevation/);
  assert.throws(() => areaInput({ code: "S", name: "", kind: "roof" }), /Name is required/);
  assert.throws(() => areaInput({ code: "S", name: "x", kind: "roof", page: 0 }), /Page/);
});

test("an area can have a crop of its sheet and a turn", () => {
  const a = areaInput({ code: "E", name: "East elevation", kind: "elevation", crop: { x: 0.58, y: 0.03, w: 0.32, h: 0.46 }, rotate: 90 });
  assert.deepEqual(a.crop, { x: 0.58, y: 0.03, w: 0.32, h: 0.46 });
  assert.equal(a.rotate, 90);
  assert.throws(() => areaInput({ code: "E", name: "x", kind: "elevation", rotate: 45 }), /Turn/);
});

test("only a change to the sheet, page, crop or turn needs the drawing confirmed again", async () => {
  const { drawingChanged } = await import("./areas.ts");
  const before = { documentId: "d1", page: 5, crop: { x: 0.04, y: 0.03, w: 0.54, h: 0.46 }, rotate: 0 };
  assert.equal(drawingChanged(before, { ...before }), false);
  assert.equal(drawingChanged(before, { ...before, page: 6 }), true);
  assert.equal(drawingChanged(before, { ...before, crop: { ...before.crop, w: 0.5 } }), true);
  assert.equal(drawingChanged(before, { ...before, rotate: 90 }), true);
  assert.equal(drawingChanged(before, { ...before, documentId: "d2" }), true);
});
