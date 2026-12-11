import { test } from "node:test";
import assert from "node:assert/strict";
import { findLabels } from "./drawing-labels.ts";

const items = [
  { str: "S08", x: 0.2, y: 0.1 }, { str: "2 / HS-8", x: 0.2, y: 0.11 },
  { str: "S09", x: 0.3, y: 0.1 }, { str: "3/HS-8", x: 0.3, y: 0.112 },
  { str: "S08", x: 0.8, y: 0.8 }, // the same panel in another view
  { str: "W310", x: 0.4, y: 0.4 },
  { str: "HS-5", x: 0.5, y: 0.5 }, { str: "1800mm ±", x: 0.21, y: 0.105 }, { str: "NOTE", x: 0.1, y: 0.1 },
  { str: "N01", x: 0.95, y: 0.95 },
];

test("finds panel labels with their place on the sheet and their detail reference", () => {
  const found = findLabels(items, null);
  assert.deepEqual(found.map((f) => f.label), ["S08", "S09", "W310", "N01"]);
  assert.equal(found[0].detail, "2/HS-8");
  assert.equal(found[1].detail, "3/HS-8");
  assert.equal(found[2].detail, "");
  assert.equal(found[0].repeats, 1, "the second S08 is a repeat, not a new panel");
  assert.deepEqual([found[0].x, found[0].y], [0.2, 0.1]);
});

test("only labels inside the crop are read", () => {
  const found = findLabels(items, { x: 0, y: 0, w: 0.5, h: 0.5 });
  assert.deepEqual(found.map((f) => f.label), ["S08", "S09", "W310"]);
  assert.equal(found[0].repeats, 0, "the repeat is outside the crop");
});
