import { test } from "node:test";
import assert from "node:assert/strict";
import { phoneStatus } from "./phone-status.ts";
import { nextReviewer } from "../app/workflow/workflow-model.ts";

// Built here rather than taken from the demo data, so a change to the demo data can't break these.
const base = {
  evidenceVersion: 0, id: "T-1", name: "Test", stage: 2, gate: { rule: "Team check", version: 1, hours: 24 }, light: "amber",
  submitted: false, question: false, contractorPassed: false, consultantPassed: false, contractorHold: false,
  consultantHold: false, note: "", evidence: "", location: "", events: [],
};
const el = (over) => ({ ...base, ...over });
const both = (e) => [phoneStatus(e, "Contractor"), phoneStatus(e, "Consultant")];

test("exactly one role has the turn, and it is the workflow's next reviewer", () => {
  const cases = [
    el({}),
    el({ submitted: true, contractorPassed: true, gate: { rule: "Hold point", version: 1, hours: 24 } }),
    el({ light: "red", contractorHold: true }),
    el({ light: "red", submitted: true, contractorPassed: true, consultantHold: true }),
    el({ question: true, questionBy: "Consultant", submitted: true, contractorPassed: true }),
    el({ question: true, questionBy: "Contractor" }),
    el({ light: "red", consultantHold: true }),
  ];
  for (const e of cases) {
    const [c, k] = both(e);
    assert.notEqual(c.yourTurn, k.yourTurn);
    assert.equal(c.yourTurn ? "Contractor" : "Consultant", nextReviewer(e));
  }
});

test("routine work reads as your turn or waiting", () => {
  assert.deepEqual(both(el({})), [{ status: "Your turn", yourTurn: true }, { status: "Waiting on contractor", yourTurn: false }]);
});

test("a consultant hold after the internal check is the consultant's action", () => {
  const e = el({ light: "red", submitted: true, contractorPassed: true, consultantHold: true });
  assert.deepEqual(both(e), [{ status: "On hold · consultant", yourTurn: false }, { status: "On hold · your action", yourTurn: true }]);
});

test("a consultant Full-Stop before the internal check is redone is the contractor's turn", () => {
  const e = el({ light: "red", consultantHold: true, submitted: false, contractorPassed: false });
  assert.deepEqual(both(e), [{ status: "On hold · your action", yourTurn: true }, { status: "On hold · contractor", yourTurn: false }]);
});

test("a contractor Full-Stop is the contractor's action", () => {
  const e = el({ light: "red", contractorHold: true });
  assert.deepEqual(both(e), [{ status: "On hold · your action", yourTurn: true }, { status: "On hold · contractor", yourTurn: false }]);
});

test("a consultant question stays with the consultant once the contractor has checked", () => {
  const e = el({ question: true, questionBy: "Consultant", submitted: true, contractorPassed: true });
  assert.deepEqual(both(e), [{ status: "Question · waiting on consultant", yourTurn: false }, { status: "Question · your action", yourTurn: true }]);
});

test("an element at the last stage that passed is complete for everyone", () => {
  const e = el({ stage: 7, light: "green", submitted: true, contractorPassed: true });
  assert.deepEqual(both(e), [{ status: "Complete", yourTurn: false }, { status: "Complete", yourTurn: false }]);
});
