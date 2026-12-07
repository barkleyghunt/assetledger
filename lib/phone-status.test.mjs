import { test } from "node:test";
import assert from "node:assert/strict";
import { phoneStatus } from "./phone-status.ts";
import { createModel } from "../app/workflow/workflow-model.ts";

const el = (id) => createModel().elements.find((e) => e.id === id);

test("a consultant hold reads as waiting for the contractor and as the consultant's turn", () => {
  assert.deepEqual(phoneStatus(el("GY-192"), "Contractor"), { status: "On hold · consultant", yourTurn: false });
  assert.deepEqual(phoneStatus(el("GY-192"), "Consultant"), { status: "On hold · your action", yourTurn: true });
});

test("a consultant's question is the contractor's to answer", () => {
  assert.deepEqual(phoneStatus(el("JW-582"), "Contractor"), { status: "Question to answer", yourTurn: true });
  assert.deepEqual(phoneStatus(el("JW-582"), "Consultant"), { status: "Question sent · waiting", yourTurn: false });
});

test("an element at the last stage that passed is complete", () => {
  const done = { ...el("UB-038"), stage: 7, light: "green" };
  assert.deepEqual(phoneStatus(done, "Contractor"), { status: "Complete", yourTurn: false });
});
