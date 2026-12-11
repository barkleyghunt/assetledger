import { test } from "node:test";
import assert from "node:assert/strict";
import { checkNumbers, formatNumber, nextNumber, parseNumber, sortNumbers } from "./numbering.ts";

test("any kind of element: windows, doors in rooms, stone on a grid, broken pieces", () => {
  assert.deepEqual(parseNumber("s-wn-3"), { location: "S", type: "WN", bay: null, course: null, number: 3, suffix: "" });
  assert.equal(formatNumber(parseNumber("s-wn-3")), "S-WN-03");
  assert.equal(formatNumber(parseNumber("l2-r204-dr-1")), "L2-R204-DR-01");
  assert.equal(formatNumber(parseNumber("s-st-b4-c12-3a")), "S-ST-B04-C12-03A");
  assert.equal(formatNumber(parseNumber("RF-RF-B02-C15-0231")), "RF-RF-B02-C15-231");
  for (const bad of ["GY-192", "S-XX-01", "S-ST-B0-C1-1", "S-WN-0", "S-WN", "", "S-WN-01AB"]) assert.equal(parseNumber(bad), null, bad);
});

test("sorts in drawing order", () => {
  assert.deepEqual(sortNumbers(["S-ST-B10-C01-01", "S-ST-B02-C02-01", "S-ST-B02-C01-02", "S-ST-B02-C01-01A", "S-ST-B02-C01-01", "L10-DR-01", "L2-DR-01", "GY-192"]),
    ["L2-DR-01", "L10-DR-01", "S-ST-B02-C01-01", "S-ST-B02-C01-01A", "S-ST-B02-C01-02", "S-ST-B02-C02-01", "S-ST-B10-C01-01", "GY-192"]);
});

test("next number goes after the highest used in that group, so numbers are never reused", () => {
  assert.equal(nextNumber([], { location: "S", type: "WN", bay: null, course: null }), "S-WN-01");
  assert.equal(nextNumber(["S-WN-01", "S-WN-04", "N-WN-09", "S-DR-07"], { location: "S", type: "WN", bay: null, course: null }), "S-WN-05");
  assert.equal(nextNumber(["S-ST-B04-C12-02", "S-ST-B04-C11-09"], { location: "S", type: "ST", bay: 4, course: 12 }), "S-ST-B04-C12-03");
});

test("finds duplicates, bad numbers and gaps", () => {
  const r = checkNumbers(["S-WN-01", "s-wn-1", "S-WN-03", "S-ST-B01-C01-02", "GY-192"]);
  assert.deepEqual(r.duplicates, ["S-WN-01"]);
  assert.deepEqual(r.invalid, ["GY-192"]);
  assert.deepEqual(r.gaps, ["S-WN-02", "S-ST-B01-C01-01"]);
});

test("a grid needs both bay and course", () => {
  assert.throws(() => nextNumber([], { location: "S", type: "ST", bay: 4, course: null }), /both a bay and a course/);
});
