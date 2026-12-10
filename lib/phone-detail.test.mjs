import { test } from "node:test";
import assert from "node:assert/strict";
import { phoneDetail, phoneInbox } from "./phone-status.ts";
import { createModel, lightFor } from "../app/workflow/workflow-model.ts";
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
  assert.match(d.complete.blockers.join(" "), /consultant asked a question/);
});

test("a hold point waiting on the consultant blocks the contractor, and the consultant may approve", () => {
  const e = el({ gate: { rule: "Hold point", version: 1, hours: 24 }, submitted: true, evidence: "Photos", contractorPassed: true });
  assert.match(detail(e, "Contractor").complete.blockers.join(" "), /consultant approval/);
  assert.equal(detail(e, "Contractor").complete.label, "Submit for consultant release");
  assert.deepEqual(detail(e, "Consultant").approve.blockers, []);
});

test("the consultant can't approve before the contractor's internal check", () => {
  const e = el({ gate: { rule: "Hold point", version: 1, hours: 24 }, submitted: true, evidence: "Photos" });
  assert.match(detail(e, "Consultant").approve.blockers.join(" "), /internal check/);
});

test("the last stage, passed, is complete for the contractor too", () => {
  const e = el({ stage: 7, light: "green", submitted: true, contractorPassed: true });
  assert.match(detail(e, "Contractor").complete.blockers.join(" "), /complete/);
});

// Every reachable combination of stage state, for both roles: the phone offers an action
// exactly when the workflow's own rules would accept it and change something.
function* states() {
  const rules = ["Record only", "Team check", "Consultant review", "Hold point"];
  const questions = [{ question: false }, { question: true, questionBy: "Contractor" }, { question: true, questionBy: "Consultant" }];
  for (const rule of rules) for (const stage of [2, 7]) for (const q of questions)
    for (const [submitted, contractorPassed, consultantPassed] of [[false, false, false], [true, false, false], [true, true, false], [true, true, true]])
      for (const [contractorHold, consultantHold] of [[false, false], [true, false], [false, true]]) {
        if ((contractorHold || consultantHold) && submitted) continue; // a Full-Stop clears the submission
        const e = el({ gate: { rule, version: 1, hours: 24 }, stage, ...q, submitted, contractorPassed, consultantPassed, contractorHold, consultantHold, evidence: submitted ? "Photos" : "" });
        e.light = lightFor(e);
        yield e;
      }
}
const at = { at: "2026-12-10T10:00:00Z", by: "Test" };
const accepted = (m, op, role) => {
  try {
    const next = applyOp(m, op, { ...at, role });
    return JSON.stringify(next.elements) !== JSON.stringify(m.elements);
  } catch {
    return false;
  }
};

test("complete: the phone offers it exactly when the workflow accepts it", () => {
  let n = 0;
  for (const e of states()) {
    const m = model(e);
    const d = phoneDetail(m, e, "Contractor");
    const op = { op: "transition", type: "complete", id: e.id, text: "Checked on site.", confirmed: true, location: d.complete.needsLocation ? "Crate 9" : undefined };
    assert.equal(d.complete.blockers.length === 0, accepted(m, op, "Contractor"), JSON.stringify({ e, blockers: d.complete.blockers }));
    n++;
  }
  assert.ok(n > 100);
});

test("complete: when a next location is asked for, the stage really moves on", () => {
  for (const e of states()) {
    const m = model(e);
    const d = phoneDetail(m, e, "Contractor");
    if (d.complete.blockers.length) continue;
    const op = { op: "transition", type: "complete", id: e.id, text: "Checked on site.", confirmed: true, location: "Crate 9" };
    const next = applyOp(m, op, { ...at, role: "Contractor" }).elements[0];
    assert.equal(next.stage > e.stage, d.complete.needsLocation, JSON.stringify(e));
  }
});

test("approve: the phone offers it exactly when the workflow accepts it", () => {
  for (const e of states()) {
    const m = model(e);
    const d = phoneDetail(m, e, "Consultant");
    const op = { op: "transition", type: "pass", id: e.id, text: "Seen on site." };
    assert.equal(d.approve.blockers.length === 0, accepted(m, op, "Consultant"), JSON.stringify({ e, blockers: d.approve.blockers }));
  }
});

test("inbox: only the role's notices, newest first, at most 100, blank name for plan notices", () => {
  const notices = Array.from({ length: 150 }, (_, i) => ({ id: 1000 - i, recipient: i % 2 ? "Consultant" : "Contractor", element: i === 0 ? "" : "T-1", text: `n${i}`, at: "2026-12-10T10:00:00Z", read: i > 10 }));
  const box = phoneInbox({ ...model(el({})), notices }, "Contractor");
  assert.equal(box.notices.length, 75);
  assert.ok(box.notices.every((n, i) => i === 0 || n.id < box.notices[i - 1].id));
  assert.equal(box.notices[0].elementName, "");
  assert.equal(box.notices[1].elementName, "Test");
  assert.equal(box.unread, 6);
  const big = phoneInbox({ ...model(el({})), notices: notices.map((n) => ({ ...n, recipient: "Contractor" })) }, "Contractor");
  assert.equal(big.notices.length, 100);
  assert.equal(big.unread, 11);
});

test("notification colours: only Full-Stop, hold point and question stand out", async () => {
  const { noticeType } = await import("../app/workflow/workflow-model.ts");
  const at = { at: "2026-12-10T10:00:00Z", by: "Test" };
  const typeAfter = (e, type, role, extra = {}) => {
    const m = applyOp(model(e), { op: "transition", type, id: "T-1", text: "On site.", ...extra }, { ...at, role });
    return noticeType(m.notices[0]);
  };
  const submitted = el({ submitted: true, evidence: "Photos", gate: { rule: "Hold point", version: 1, hours: 24 } });
  assert.equal(typeAfter(el({}), "hold", "Consultant"), "stop");
  assert.equal(typeAfter(el({}), "hold", "Contractor"), "stop");
  assert.equal(typeAfter(el({}), "require-review", "Consultant"), "hold");
  assert.equal(typeAfter(el({}), "question", "Consultant"), "question");
  assert.equal(typeAfter(el({}), "comment", "Contractor"), "other");
  assert.equal(typeAfter(el({}), "evidence", "Contractor"), "other");
  assert.equal(typeAfter(submitted, "pass", "Contractor"), "other"); // a contractor check is not an approval
  assert.equal(typeAfter({ ...submitted, contractorPassed: true }, "pass", "Consultant"), "other");
  // Plan notices
  const planned = applyOp(model(el({})), { op: "proposePlan", plan: createModel().plan, reason: "Tighter checks" }, { ...at, role: "Contractor" });
  assert.equal(noticeType(planned.notices[0]), "other");
  // Older notices: only the workflow's own fixed wording counts, never a person's text.
  const old = (text) => noticeType({ id: 1, recipient: "Contractor", element: "T-1", text, at: "", read: false });
  assert.equal(old("Removal & salvage · Consultant Full-Stop — cracked bed joint"), "stop");
  assert.equal(old("Removal & salvage · Consultant added a current-stage hold point — check anchors"), "hold");
  assert.equal(old("Removal & salvage · Consultant approval / hold release — no Full-Stop needed"), "other");
  assert.equal(old("Removal & salvage · Please add evidence of the hold point"), "other");
  assert.equal(phoneInbox(applyOp(model(el({})), { op: "transition", type: "hold", id: "T-1", text: "x" }, { ...at, role: "Consultant" }), "Contractor").notices[0].type, "stop");
  // The older-wording rules still match what the workflow writes today.
  for (const [type, expected] of [["hold", "stop"], ["require-review", "hold"]]) {
    const n = applyOp(model(el({})), { op: "transition", type, id: "T-1", text: "x" }, { ...at, role: "Consultant" }).notices[0];
    assert.equal(noticeType({ ...n, type: undefined }), expected, type);
  }
  // An issue raised on an evidence review is a Full-Stop.
  const reviewed = { ...model(el({})), reviews: [{ evidenceVersion: 1, id: 50, element: "T-1", stage: 2, evidence: "Photos", at: "2026-12-10T09:00:00Z", status: "Pending" }] };
  const issue = applyOp(reviewed, { op: "decideReview", id: 50, accept: false, reason: "Joint cracked" }, { ...at, role: "Consultant" });
  assert.equal(noticeType(issue.notices[0]), "stop");
});
