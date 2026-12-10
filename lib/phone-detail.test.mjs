import { test } from "node:test";
import assert from "node:assert/strict";
import { phoneDetail } from "./phone-status.ts";
import { createModel } from "../app/workflow/workflow-model.ts";
import { applyOp } from "../app/workflow/workflow-ops.ts";

// Elements built here, so changes to the demo data can't break these checks.
const base = {
  evidenceVersion: 0, id: "T-1", name: "Test", stage: 2, gate: { rule: "Team check", version: 1, hours: 24 }, light: "amber",
  submitted: false, question: false, contractorPassed: false, consultantPassed: false, contractorHold: false,
  consultantHold: false, note: "", evidence: "", location: "Bay 1", events: [],
};
const el = (over) => ({ ...base, ...over });
const model = (e) => ({ ...createModel(), elements: [e], reviews: [] });
const detail = (e, role) => phoneDetail(model(e), e, role);

test("a routine stage can be completed by the contractor, with a next location", () => {
  const d = detail(el({}), "Contractor");
  assert.deepEqual(d.complete, { label: "Complete and continue", needsLocation: true, blockers: [] });
  assert.equal(d.approve, null);
  assert.match(d.criterion, /label/i);
});

test("consultants get no complete action, contractors no approve action", () => {
  assert.equal(detail(el({}), "Consultant").complete, null);
  assert.notEqual(detail(el({}), "Consultant").approve, null);
  assert.equal(detail(el({}), "Contractor").approve, null);
});

test("an open question blocks completion and says whose question it is", () => {
  const d = detail(el({ question: true, questionBy: "Consultant" }), "Contractor");
  assert.match(d.complete.blockers.join(" "), /question from the consultant/);
});

test("a hold point waiting on the consultant blocks the contractor, and the consultant may approve", () => {
  const e = el({ gate: { rule: "Hold point", version: 1, hours: 24 }, submitted: true, contractorPassed: true });
  assert.match(detail(e, "Contractor").complete.blockers.join(" "), /consultant approval/);
  assert.equal(detail(e, "Contractor").complete.label, "Submit for consultant release");
  assert.deepEqual(detail(e, "Consultant").approve.blockers, []);
});

test("the consultant can't approve before the contractor's internal check", () => {
  const e = el({ gate: { rule: "Hold point", version: 1, hours: 24 }, submitted: true });
  assert.match(detail(e, "Consultant").approve.blockers.join(" "), /internal check/);
});

test("the last stage, passed, is complete for the contractor too", () => {
  const e = el({ stage: 7, light: "green", submitted: true, contractorPassed: true });
  assert.match(detail(e, "Contractor").complete.blockers.join(" "), /complete/);
});

test("when the phone says complete is possible, the workflow's own rules accept it", () => {
  let m = createModel();
  for (const e of m.elements) {
    const d = phoneDetail(m, e, "Contractor");
    if (!d.complete || d.complete.blockers.length) continue;
    const op = { op: "transition", type: "complete", id: e.id, text: "Checked on site.", confirmed: true, location: d.complete.needsLocation ? "Crate 9" : undefined };
    m = applyOp(m, op, { role: "Contractor", by: "Test", at: "2026-12-10T10:00:00Z" });
  }
});

test("history is newest first and pending reviews show only to the consultant", () => {
  const e = el({ events: [{ id: 1, at: "a", role: "Contractor", stage: 2, kind: "Comment", text: "first" }, { id: 2, at: "b", role: "Consultant", stage: 2, kind: "Comment", text: "second" }] });
  const m = { ...model(e), reviews: [{ id: 9, element: "T-1", stage: 2, evidence: "photos", at: "c", status: "Pending", evidenceVersion: 1 }] };
  assert.deepEqual(phoneDetail(m, e, "Contractor").events.map((v) => v.text), ["second", "first"]);
  assert.equal(phoneDetail(m, e, "Contractor").reviews.length, 0);
  assert.equal(phoneDetail(m, e, "Consultant").reviews[0].id, 9);
});
