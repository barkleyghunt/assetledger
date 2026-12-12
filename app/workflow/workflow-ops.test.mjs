import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOp, applyOp, replay, replayLegacy, HistoryError } from './workflow-ops.ts';
import { createModel } from './workflow-model.ts';

const at = '2026-11-16T10:00:00Z';
const contractor = { role: 'Contractor', by: 'Casey (contractor)', at };
const consultant = { role: 'Consultant', by: 'Morgan (consultant)', at };
const get = (m, id) => m.elements.find(e => e.id === id);

test('parseOp keeps only known fields and ignores a role sent by the browser', () => {
  const op = parseOp({ op: 'transition', type: 'pass', id: 'GY-192', text: 'ok', role: 'Consultant', at: '1999-01-01' });
  assert.deepEqual(op, { op: 'transition', type: 'pass', id: 'GY-192', text: 'ok' });
});

test('parseOp rejects unknown operations, actions and oversized text', () => {
  assert.throws(() => parseOp({ op: 'deleteEverything' }), /Unknown operation/);
  assert.throws(() => parseOp({ op: 'transition', type: 'approve-all', id: 'GY-192', text: 'x' }), /Unknown action/);
  assert.throws(() => parseOp({ op: 'transition', type: 'comment', id: 'GY-192', text: 'x'.repeat(2001) }), /max 2000/);
  assert.throws(() => parseOp({ op: 'revisePlan', plan: [{ rule: 'Skip all', hours: 8 }], reason: 'x' }), /rule/);
  assert.throws(() => parseOp(null), /JSON object/);
});

test('the signed-in role decides what is allowed: a contractor cannot release a consultant hold', () => {
  const op = parseOp({ op: 'transition', type: 'pass', id: 'GY-192', text: 'Release please' });
  assert.throws(() => applyOp(createModel(), op, contractor), /cannot release/);
  const m = applyOp(createModel(), op, consultant);
  assert.equal(get(m, 'GY-192').light, 'green');
});

test('every event records the person who acted', () => {
  const m = applyOp(createModel(), parseOp({ op: 'transition', type: 'pass', id: 'GY-192', text: 'Released' }), consultant);
  const last = get(m, 'GY-192').events.at(-1);
  assert.equal(last.by, 'Morgan (consultant)');
  assert.equal(last.role, 'Consultant');
});

test('plan changes and decisions record who made them', () => {
  let m = applyOp(createModel(), parseOp({ op: 'proposePlan', plan: createModel().plan, reason: 'Trial' }), contractor);
  assert.equal(m.proposals[0].by, 'Casey (contractor)');
  m = applyOp(m, parseOp({ op: 'decideProposal', id: m.proposals[0].id, approve: false, reason: 'Not yet' }), consultant);
  assert.equal(m.proposals[0].decidedBy, 'Morgan (consultant)');
  m = applyOp(m, parseOp({ op: 'revisePlan', plan: m.plan, reason: 'Tighten' }), consultant);
  assert.match(m.planHistory[0], /by Morgan \(consultant\)/);
});

test('a role can only mark its own notifications as read', () => {
  const m0 = createModel();
  const all = m0.notices.map(n => n.id);
  const m = applyOp(m0, parseOp({ op: 'markRead', ids: all }), contractor);
  for (const n of m.notices) assert.equal(n.read, n.recipient === 'Contractor');
});

test('replaying saved history rebuilds the same state', () => {
  const history = [
    { ...consultant, op: parseOp({ op: 'transition', type: 'pass', id: 'GY-192', text: 'Released' }) },
    { ...contractor, op: parseOp({ op: 'transition', type: 'advance', id: 'GY-192', text: '', location: 'Crate 7' }) },
  ];
  const step = history.reduce((m, { op, ...actor }) => applyOp(m, op, actor), createModel());
  assert.deepEqual(replay(history), step);
  assert.equal(get(replay(history), 'GY-192').stage, 2);
});

test('replayLegacy rebuilds valid history and names the problem when the rules now forbid a saved change', () => {
  const ok = [{ ...contractor, op: { op: 'transition', type: 'comment', id: 'HY-142', text: 'Noted on site.' } }];
  assert.deepEqual(replayLegacy(ok), replay(ok));
  const broken = [{ ...contractor, op: { op: 'transition', type: 'comment', id: 'NO-SUCH', text: 'x' } }];
  assert.throws(() => replayLegacy(broken), (e) => e instanceof HistoryError && /could not be rebuilt: Element not found/.test(e.message));
});

test("a new element is registered once, at Identification, under the person; numbers are never reused", async () => {
  const { applyOp, parseOp } = await import("./workflow-ops.ts");
  const { createModel } = await import("./workflow-model.ts");
  const assertMod = (await import("node:assert/strict")).default;
  const actor = { role: "Contractor", by: "Pat Mason", at: "2026-12-10T10:00:00Z" };
  const op = parseOp({ op: "addElement", id: "s-wn-03", name: "Window, south elevation", location: "South elevation", extra: "dropped" });
  assertMod.deepEqual(op, { op: "addElement", id: "s-wn-03", name: "Window, south elevation", location: "South elevation" });
  const m = applyOp(createModel(), op, actor);
  const e = m.elements.at(-1);
  assertMod.equal(e.id, "S-WN-03");
  assertMod.equal(e.stage, 0);
  assertMod.equal(e.events[0].by, "Pat Mason");
  assertMod.throws(() => applyOp(m, { ...op, id: "S-WN-03" }, actor), /never reused/);
  assertMod.throws(() => applyOp(m, { ...op, id: "S WN 04" }, actor), /letters, numbers and dashes/);
  assertMod.throws(() => applyOp(m, { ...op, id: "S-WN-04", name: " " }, actor), /Describe/);
});

test("a registered element takes the plan's first stage rule (e.g. a hold point) and may have no location", () => {
  const actor = { role: "Consultant", by: "Dana", at: "2026-12-10T10:00:00Z" };
  const start = createModel();
  start.plan = start.plan.map((g, i) => (i === 0 ? { ...g, rule: "Hold point" } : g));
  const op = parseOp({ op: "addElement", id: "N-DR-01", name: "Front door" });
  assert.equal(op.location, "");
  const e = applyOp(start, op, actor).elements.at(-1);
  assert.equal(e.gate.rule, "Hold point");
  assert.equal(e.events[0].role, "Consultant");
});

test("area flags: raised by one side, the other is told in red; closed with a note, the raiser is told", () => {
  const raise = parseOp({ op: "raiseFlag", on: "s", box: { x: 0.1, y: 0.2, w: 0.3, h: 0.1 }, text: "Cracking above windows 3-6" });
  const m1 = applyOp(createModel(), raise, { role: "Contractor", by: "Pat", at: "2026-12-11T10:00:00Z" });
  const flag = m1.flags.at(-1);
  assert.equal(flag.on, "S");
  assert.equal(flag.status, "Open");
  assert.equal(m1.notices[0].recipient, "Consultant");
  assert.equal(m1.notices[0].type, "stop");
  assert.match(m1.notices[0].text, /Area S/);
  assert.throws(() => applyOp(m1, parseOp({ op: "closeFlag", id: flag.id, note: " " }), { role: "Consultant", by: "Dana", at: "x" }), /dealt with/);
  const m2 = applyOp(m1, parseOp({ op: "closeFlag", id: flag.id, note: "Inspected; hairline, monitor" }), { role: "Consultant", by: "Dana", at: "2026-12-11T11:00:00Z" });
  assert.equal(m2.flags.at(-1).status, "Closed");
  assert.equal(m2.flags.at(-1).closedBy, "Dana");
  assert.equal(m2.notices[0].recipient, "Contractor");
  assert.throws(() => applyOp(m2, parseOp({ op: "closeFlag", id: flag.id, note: "again" }), { role: "Consultant", by: "Dana", at: "x" }), /no longer open/);
  assert.throws(() => applyOp(createModel(), parseOp({ op: "raiseFlag", on: "plan", box: { x: 0.9, y: 0, w: 0.3, h: 0.1 }, text: "x" }), { role: "Consultant", at: "x" }), /inside the drawing/);
  assert.throws(() => applyOp(createModel(), parseOp({ op: "raiseFlag", on: "S-WN-01", box: { x: 0, y: 0, w: 0.3, h: 0.1 }, text: "x" }), { role: "Consultant", at: "x" }), /key plan or an area/);
  const ids = new Set([...m2.notices.map((n) => n.id), ...m2.flags.map((f) => f.id)]);
  assert.equal(ids.size, m2.notices.length + m2.flags.length, "flag and notice ids don't collide");
});

test("flags: only the consultant closes the consultant's; flags never change element status; bad flags are refused", () => {
  const box = { x: 0.1, y: 0.2, w: 0.3, h: 0.1 };
  const start = createModel();
  const m = applyOp(start, parseOp({ op: "raiseFlag", on: "PLAN", box, text: "Check before rigging" }), { role: "Consultant", by: "Dana", at: "t" });
  const id = m.flags.at(-1).id;
  assert.deepEqual(JSON.parse(JSON.stringify(m.elements)), JSON.parse(JSON.stringify(start.elements)), "flags don't touch elements");
  assert.throws(() => applyOp(m, parseOp({ op: "closeFlag", id, note: "Done" }), { role: "Contractor", by: "Pat", at: "t" }), /Only the consultant/);
  assert.equal(applyOp(m, parseOp({ op: "closeFlag", id, note: "Checked" }), { role: "Consultant", by: "Dana", at: "t" }).flags.at(-1).status, "Closed");
  for (const bad of [{ op: "raiseFlag", on: "S", box: { x: 0.1, y: 0.1, w: 0.2 }, text: "x" }, { op: "raiseFlag", on: "S", box: { ...box, h: NaN }, text: "x" }, { op: "raiseFlag", on: "S".repeat(20), box, text: "x" }, { op: "raiseFlag", on: "S", box }]) {
    assert.throws(() => parseOp(bad), Error, JSON.stringify(bad));
  }
});

test("several elements can be registered in one change, all or nothing", () => {
  const actor = { role: "Contractor", by: "Pat", at: "t" };
  const op = parseOp({ op: "addElements", elements: [{ id: "S01", name: "Panel S01 · detail 2/HS-8", location: "South elevation" }, { id: "S02", name: "Panel S02", location: "South elevation" }] });
  const m = applyOp(createModel(), op, actor);
  assert.deepEqual(m.elements.slice(-2).map((e) => e.id), ["S01", "S02"]);
  assert.throws(() => applyOp(m, parseOp({ op: "addElements", elements: [{ id: "S03", name: "x" }, { id: "S01", name: "x" }] }), actor), /never reused/);
  assert.throws(() => parseOp({ op: "addElements", elements: "S01" }), /list/);
  assert.throws(() => applyOp(m, parseOp({ op: "addElements", elements: [] }), actor), /at least one/);
});

test("scope cards: drafted by anyone, confirmed only by the consultant; a change needs confirming again", () => {
  const pat = { role: "Contractor", by: "Pat", at: "t1" }, dana = { role: "Consultant", by: "Dana", at: "t2" };
  const lines = [{ topic: "Repair", requirement: "Lime mortar repair only; no replacement stone", ref: "Spec 04 43 00 §3.4" }, { topic: "", requirement: " ", ref: "" }];
  const m1 = applyOp(createModel(), parseOp({ op: "setScope", id: "GY-192", lines, note: "", aiAssisted: true }), pat);
  const e1 = m1.elements.find((e) => e.id === "GY-192");
  assert.equal(e1.scope.status, "Draft");
  assert.equal(e1.scope.lines.length, 1, "empty lines are dropped");
  assert.equal(e1.scope.aiAssisted, true);
  assert.equal(m1.notices[0].recipient, "Consultant");
  assert.throws(() => applyOp(m1, parseOp({ op: "confirmScope", id: "GY-192" }), pat), /Only the consultant/);
  const m2 = applyOp(m1, parseOp({ op: "confirmScope", id: "GY-192" }), dana);
  assert.equal(m2.elements.find((e) => e.id === "GY-192").scope.status, "Confirmed");
  assert.equal(m2.notices[0].recipient, "Contractor");
  assert.throws(() => applyOp(m2, parseOp({ op: "confirmScope", id: "GY-192" }), dana), /already confirmed/);
  const m3 = applyOp(m2, parseOp({ op: "setScope", id: "GY-192", lines: lines.slice(0, 1), note: "added", aiAssisted: false }), pat);
  assert.equal(m3.elements.find((e) => e.id === "GY-192").scope.status, "Draft", "a change goes back to draft");
  assert.throws(() => applyOp(m3, parseOp({ op: "setScope", id: "GY-192", lines: [{ requirement: " " }], note: "" }), pat), /at least one/);
});

test('a scope card can be copied to similar elements and confirmed together', () => {
  const pat = { role: 'Contractor', by: 'Pat', at: 't1' }, dana = { role: 'Consultant', by: 'Dana', at: 't2' };
  const lines = [{ topic: 'Repair', requirement: 'Remove panel per detail 2/HS-8', ref: '2/HS-8' }];
  let m = applyOp(createModel(), parseOp({ op: 'setScope', id: 'GY-192', lines, note: 'n', aiAssisted: false }), pat);
  assert.throws(() => applyOp(m, parseOp({ op: 'copyScope', from: 'JW-582', to: ['UB-038'] }), pat), /no scope card/);
  assert.throws(() => applyOp(m, parseOp({ op: 'copyScope', from: 'GY-192', to: ['GY-192'] }), pat), /at least one/);
  assert.throws(() => applyOp(m, parseOp({ op: 'copyScope', from: 'GY-192', to: ['NOPE'] }), pat), /not found: NOPE/);
  assert.throws(() => parseOp({ op: 'copyScope', from: 'GY-192', to: Array(501).fill('X') }), /up to 500/);
  const before = m.notices.length;
  m = applyOp(m, parseOp({ op: 'copyScope', from: 'GY-192', to: ['JW-582', 'UB-038', 'JW-582'] }), pat);
  for (const id of ['JW-582', 'UB-038']) {
    const s = get(m, id).scope;
    assert.equal(s.status, 'Draft');
    assert.equal(s.copiedFrom, 'GY-192');
    assert.deepEqual(s.lines, lines);
    assert.match(get(m, id).events.at(-1).text, /copied from GY-192/);
  }
  assert.equal(m.notices.length, before + 1, 'one notice for the whole copy');
  assert.equal(m.notices[0].recipient, 'Consultant');
  assert.match(m.notices[0].text, /2 elements to confirm: JW-582, UB-038/);
  const ids = new Set([...m.elements.flatMap((e) => e.events.map((v) => v.id)), ...m.notices.map((n) => n.id)]);
  assert.ok(![...ids].some((id) => id >= m.sequence), 'ids stay below the sequence');

  assert.throws(() => applyOp(m, parseOp({ op: 'confirmScopes', ids: ['JW-582'] }), pat), /Only the consultant/);
  assert.throws(() => applyOp(m, parseOp({ op: 'confirmScopes', ids: ['HY-142'] }), dana), /HY-142 has no scope/);
  m = applyOp(m, parseOp({ op: 'confirmScopes', ids: ['JW-582', 'UB-038'] }), dana);
  assert.equal(get(m, 'JW-582').scope.status, 'Confirmed');
  assert.equal(get(m, 'UB-038').scope.confirmedBy, 'Dana');
  assert.equal(m.notices[0].recipient, 'Contractor');
  assert.throws(() => applyOp(m, parseOp({ op: 'confirmScopes', ids: ['UB-038'] }), dana), /already confirmed/);

  // A contractor cannot overwrite confirmed cards; the consultant copying a confirmed card confirms the copies.
  assert.throws(() => applyOp(m, parseOp({ op: 'copyScope', from: 'GY-192', to: ['UB-038'] }), pat), /UB-038 already has a confirmed scope/);
  m = applyOp(m, parseOp({ op: 'confirmScope', id: 'GY-192' }), dana);
  m = applyOp(m, parseOp({ op: 'copyScope', from: 'GY-192', to: ['HY-142'] }), dana);
  assert.equal(get(m, 'HY-142').scope.status, 'Confirmed');
  assert.equal(get(m, 'HY-142').scope.confirmedBy, 'Dana');
  assert.equal(m.notices[0].recipient, 'Contractor');
});
