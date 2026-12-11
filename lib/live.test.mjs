import { test } from "node:test";
import assert from "node:assert/strict";
import { projectTotals, summarise } from "./live.ts";

const el = (id, light, turn = "Contractor") => ({ id, name: id, light, stage: 1, turn });
const at = (elementId, areaCode) => ({ elementId, areaCode, x: 0.5, y: 0.5 });
const elements = [el("S-WN-01", "red", "Consultant"), el("S-WN-02", "amber"), el("S-WN-03", "green", null), el("RF-RF-01", "green", null), el("X-1", "red")];
const positions = [at("S-WN-01", "S"), at("S-WN-02", "S"), at("S-WN-03", "S"), at("RF-RF-01", "RF"), at("GONE", "S")];

test("an area shows its worst status and counts; an open flag makes it red", () => {
  assert.deepEqual(summarise("S", elements, positions, [], "Consultant"), { red: 1, amber: 1, green: 1, flags: 0, mine: 1, worst: "red" });
  assert.equal(summarise("RF", elements, positions, [], "Contractor").worst, "green");
  const flag = { id: 9, on: "RF", status: "Open", role: "Contractor" };
  const rf = summarise("RF", elements, positions, [flag, { ...flag, id: 10, status: "Closed" }], "Consultant");
  assert.equal(rf.worst, "red");
  assert.equal(rf.flags, 1);
  assert.equal(rf.mine, 1, "a flag the other side raised is waiting on me");
  assert.equal(summarise("RF", elements, positions, [flag], "Contractor").mine, 0);
  assert.equal(summarise("N", elements, positions, [], "Contractor").worst, "none");
});

test("project totals count every element, placed or not, so a stopped one is never hidden", () => {
  const t = projectTotals(elements, positions, [{ id: 1, on: "PLAN", status: "Open", role: "Consultant" }], "Contractor");
  assert.deepEqual(t, { red: 2, amber: 1, green: 2, flags: 1, mine: 3, unplaced: 1, unplacedRed: 1 });
});
