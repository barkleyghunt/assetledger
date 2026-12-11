import { test } from "node:test";
import assert from "node:assert/strict";
import { scanSize } from "./scan-size.ts";

test("size of a scan in mm, from metres", () => {
  const box = [0, 0, 0, 1.2, 0.5, 0.3, 0.6, 0.25, 0.15];
  assert.deepEqual(scanSize(box), { widthMm: 1200, heightMm: 500, depthMm: 300, corrected: false });
});

test("a scale check corrects the size", () => {
  const s = scanSize([0, 0, 0, 1, 1, 1], 1010, 1000);
  assert.deepEqual(s, { widthMm: 1010, heightMm: 1010, depthMm: 1010, corrected: true });
});

test("no points, or broken values, give no size", () => {
  assert.equal(scanSize([]), null);
  assert.equal(scanSize([NaN, NaN, NaN]), null);
  assert.equal(scanSize([0, NaN, 0, 1, NaN, 1]), null); // no usable height at all
  assert.deepEqual(scanSize([0, 0, 0, NaN, 2, 0, 1, 0, 0]), { widthMm: 1000, heightMm: 2000, depthMm: 0, corrected: false });
});
