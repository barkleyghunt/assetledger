import { test } from "node:test";
import assert from "node:assert/strict";
import { reportPhotos, reportSignOffs, reportStatus } from "./report.ts";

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

test("a hold point is never 'clear' until the consultant approves, and an open hold or question blocks it", () => {
  const hold = { rule: "Hold point", version: 1, hours: 24 };
  assert.equal(reportStatus(el({ gate: hold, submitted: true, contractorPassed: true })).state, "Waiting");
  assert.equal(reportStatus(el({ gate: hold, submitted: true, contractorPassed: true, consultantPassed: true })).state, "Clear to continue");
  assert.equal(reportStatus(el({ submitted: true, contractorPassed: true, question: true, questionBy: "Consultant" })).state, "Waiting");
  assert.equal(reportStatus(el({ submitted: true, contractorPassed: true, consultantPassed: true, consultantHold: true })).state, "Stopped");
});

test("report photos: photo sets only, JPEG with a link only, at most six", () => {
  const f = (name, url = "u") => ({ name, url });
  const scans = [
    { method: "lidar-surface", files: [f("scan.obj"), f("x.jpg")] },
    { method: "photo-set", files: [f("1.jpg"), f("2.JPEG"), f("3.jpg", null), f("notes.txt")] },
    { method: "photo-set", files: Array.from({ length: 8 }, (_, i) => f(`p${i}.jpg`)) },
  ];
  const names = reportPhotos(scans).map((p) => p.name);
  assert.deepEqual(names, ["1.jpg", "2.JPEG", "p0.jpg", "p1.jpg", "p2.jpg", "p3.jpg"]);
});
