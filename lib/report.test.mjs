import { test } from "node:test";
import assert from "node:assert/strict";
import { reportSignOffs, reportStatus } from "./report.ts";

const base = {
  evidenceVersion: 0, id: "T-1", name: "Test", stage: 2, gate: { rule: "Team check", version: 1, hours: 24 }, light: "amber",
  submitted: false, question: false, contractorPassed: false, consultantPassed: false, contractorHold: false,
  consultantHold: false, note: "", evidence: "", location: "Bay 1", events: [],
};
const el = (over) => ({ ...base, ...over });

test("status in plain words", () => {
  assert.equal(reportStatus(el({})).state, "Waiting");
  assert.equal(reportStatus(el({})).stageNumber, 3);
  assert.equal(reportStatus(el({ submitted: true, contractorPassed: true })).state, "Clear to continue");
  assert.equal(reportStatus(el({ consultantHold: true })).state, "Stopped");
  assert.deepEqual(reportStatus(el({ consultantHold: true, question: true, questionBy: "Consultant" })).open, ["Consultant hold", "Open question from the consultant"]);
  assert.equal(reportStatus(el({ stage: 7, light: "green", submitted: true, contractorPassed: true })).state, "Journey complete");
  assert.equal(reportStatus(el({ gate: { rule: "Hold point", version: 1, hours: 24 } })).consultantApproval, "Required, not yet given");
});

test("sign-offs are decisions and progress only, oldest first", () => {
  const events = [
    { id: 1, at: "2026-11-01T10:00:00Z", role: "Contractor", by: "Pat", stage: 1, kind: "Progress", text: "Started" },
    { id: 2, at: "2026-11-01T11:00:00Z", role: "Contractor", by: "Pat", stage: 1, kind: "Comment", text: "Note" },
    { id: 3, at: "2026-11-01T12:00:00Z", role: "Consultant", stage: 1, kind: "Decision", text: "Approved" },
  ];
  const s = reportSignOffs(el({ events }));
  assert.deepEqual(s.map((x) => x.text), ["Started", "Approved"]);
  assert.equal(s[1].by, "");
  assert.equal(s[0].stage, "Removal & salvage");
});
