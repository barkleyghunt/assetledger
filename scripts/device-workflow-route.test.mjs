import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as model from '../app/workflow/workflow-model.ts';
import * as ops from '../app/workflow/workflow-ops.ts';
import * as status from '../lib/phone-status.ts';

// Runs the route with a fake token check and a fake store that records what it was asked to save.
function handler({ device = async () => ({ userId: 'u1', role: 'Contractor', device: 'iPhone', name: 'Pat Mason' }), saved = (who, op, seq, allow) => {
  const refused = allow(ops.parseOp(op), model.createModel());
  return refused ? { ok: false, status: 422, error: refused } : { ok: true, model: model.createModel(), seq: seq + 1 };
} } = {}) {
  const source = readFileSync(new URL('../app/api/device/workflow/route.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const calls = [];
  vm.runInNewContext(compiled, { exports, Request, Response, URL, require(name) {
    if (name === 'next/server') return { connection: async () => {} };
    if (name === '@/lib/auth/device') return { deviceUserRole: device, unauthorized: () => Response.json({ error: 'not authorised' }, { status: 401 }) };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    if (name === '@/lib/workflow-store') return {
      loadHistory: async () => ({ model: model.createModel(), seq: 7 }),
      saveOp: async (...args) => { calls.push(args); return saved(...args); },
    };
    if (name === '@/lib/phone-status') return status;
    if (name === '@/app/workflow/workflow-ops') return ops;
    if (name === '@/app/workflow/workflow-model') return model;
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { ...exports, calls };
}
const post = (body) => new Request('https://x.test/api/device/workflow', { method: 'POST', headers: { authorization: 'Bearer ' + 'a'.repeat(43) }, body: JSON.stringify(body) });

test('no token, no workflow', async () => {
  const { GET, POST, calls } = handler({ device: async () => null });
  assert.equal((await GET(new Request('https://x.test/api/device/workflow?element=GY-192'))).status, 401);
  assert.equal((await POST(post({ seq: 7, element: 'GY-192', op: { op: 'transition', type: 'comment', id: 'GY-192', text: 'hi' } }))).status, 401);
  assert.equal(calls.length, 0);
});

test("the element comes back as the phone shows it, for the token's role", async () => {
  const { GET } = handler();
  const res = await GET(new Request('https://x.test/api/device/workflow?element=GY-192'));
  const body = await res.json();
  assert.equal(body.seq, 7);
  assert.deepEqual(body.me, { name: 'Pat Mason', role: 'Contractor' });
  assert.equal(body.element.id, 'GY-192');
  assert.ok(body.element.complete);
  assert.equal((await GET(new Request('https://x.test/api/device/workflow?element=NOPE'))).status, 404);
});

test('actions are saved as the token owner, never as a role or name sent by the phone', async () => {
  const { POST, calls } = handler();
  const res = await POST(post({ seq: 7, element: 'GY-192', role: 'Consultant', by: 'Someone else', op: { op: 'transition', type: 'comment', id: 'GY-192', text: 'Checked.' } }));
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0][0])), { userId: 'u1', name: 'Pat Mason', role: 'Contractor' });
  assert.equal(calls[0][2], 7);
});

test('oversight-plan changes are refused from a phone', async () => {
  const { POST } = handler();
  const res = await POST(post({ seq: 7, element: 'GY-192', op: { op: 'revisePlan', plan: [], reason: 'x' } }));
  assert.equal(res.status, 422);
  assert.match((await res.json()).error, /website/);
});

test('a conflict answers with the latest version of the element', async () => {
  const { POST } = handler({ saved: () => ({ ok: false, status: 409, error: 'Someone else updated the workflow.', latest: { model: model.createModel(), seq: 9 } }) });
  const res = await POST(post({ seq: 7, element: 'GY-192', op: { op: 'transition', type: 'comment', id: 'GY-192', text: 'x' } }));
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.equal(body.seq, 9);
  assert.equal(body.element.id, 'GY-192');
});

// The route with the real save rules and an in-memory history, so the whole path is checked.
function realHandler(role, name = 'Pat Mason') {
  let state = { model: model.createModel(), seq: 7 };
  const saves = [];
  const h = handler({
    device: async () => ({ userId: 'u1', role, device: 'iPhone', name }),
    saved: (who, opInput, seq, allow) => {
      const op = ops.parseOp(opInput);
      const refused = allow(op, state.model);
      if (refused) return { ok: false, status: 422, error: refused };
      if (seq !== state.seq) return { ok: false, status: 409, error: 'stale', latest: state };
      try {
        state = { model: ops.applyOp(state.model, op, { role: who.role, by: who.name, at: '2026-12-10T10:00:00Z' }), seq: state.seq + 1 };
      } catch (error) {
        return { ok: false, status: 422, error: error.message };
      }
      saves.push({ who, op });
      return { ok: true, ...state };
    },
  });
  return { ...h, saves, state: () => state };
}
const transitionOp = (type, id, extra = {}) => ({ op: 'transition', type, id, text: 'On site.', ...extra });

test('a consultant can release a hold point from the phone', async () => {
  const r = realHandler('Consultant', 'Dana Reviewer');
  const before = model.createModel().elements.find((e) => e.id === 'GY-192');
  assert.equal(status.phoneDetail(model.createModel(), before, 'Consultant').approve.blockers.length, 0);
  const res = await r.POST(post({ seq: 7, element: 'GY-192', op: transitionOp('pass', 'GY-192') }));
  assert.equal(res.status, 200);
  assert.equal(r.saves[0].who.role, 'Consultant');
  assert.equal(r.state().model.elements.find((e) => e.id === 'GY-192').consultantPassed, true);
});

test('a contractor cannot release a consultant hold from the phone', async () => {
  const r = realHandler('Contractor');
  const res = await r.POST(post({ seq: 7, element: 'GY-192', op: transitionOp('pass', 'GY-192') }));
  assert.equal(res.status, 422);
  assert.equal(r.saves.length, 0);
});

test('Full-Stop, comment and question go through from the phone; marking read waits for the phone inbox', async () => {
  const r = realHandler('Contractor');
  for (const op of [transitionOp('comment', 'GY-192'), transitionOp('question', 'GY-192'), transitionOp('hold', 'GY-192')]) {
    const res = await r.POST(post({ seq: r.state().seq, element: 'GY-192', op }));
    assert.equal(res.status, 200, op.type);
  }
  const res = await r.POST(post({ seq: r.state().seq, element: 'GY-192', op: { op: 'markRead', ids: [6] } }));
  assert.equal(res.status, 422);
  assert.equal(r.saves.length, 3);
});

test('evidence, submit, advance and hold-point changes stay on the website', async () => {
  const r = realHandler('Consultant', 'Dana Reviewer');
  for (const type of ['evidence', 'submit', 'advance', 'require-review']) {
    const res = await r.POST(post({ seq: 7, element: 'GY-192', op: transitionOp(type, 'GY-192', { location: 'Bay 2' }) }));
    assert.equal(res.status, 422, type);
    assert.match((await res.json()).error, /website/);
  }
  assert.equal(r.saves.length, 0);
});

test('a phone with no recorded name must sign in again before acting', async () => {
  const r = realHandler('Contractor', '');
  const res = await r.POST(post({ seq: 7, element: 'GY-192', op: transitionOp('comment', 'GY-192') }));
  assert.equal(res.status, 403);
  assert.match((await res.json()).error, /sign in again/i);
  assert.equal(r.calls.length, 0);
});

test('an action for a different element than the one shown is refused', async () => {
  const r = realHandler('Consultant', 'Dana Reviewer');
  const res = await r.POST(post({ seq: 7, element: 'GY-192', op: transitionOp('comment', 'JW-582') }));
  assert.equal(res.status, 422);
  assert.match((await res.json()).error, /match this element/);
  assert.equal(r.saves.length, 0);
});

test('a review decision is only allowed for a review of the element shown', async () => {
  const withReview = { ...model.createModel(), reviews: [{ evidenceVersion: 1, id: 99, element: 'JW-582', stage: 3, evidence: 'Photos', at: '2026-11-01T13:00:00Z', status: 'Pending' }] };
  let refusal;
  const { POST } = handler({
    device: async () => ({ userId: 'u2', role: 'Consultant', device: 'iPhone', name: 'Dana Reviewer' }),
    saved: (who, op, seq, allow) => { refusal = allow(ops.parseOp(op), withReview); return refusal ? { ok: false, status: 422, error: refusal } : { ok: true, model: withReview, seq: seq + 1 }; },
  });
  const decide = { op: 'decideReview', id: 99, accept: true, reason: 'Fine.' };
  assert.equal((await POST(post({ seq: 7, element: 'GY-192', op: decide }))).status, 422);
  assert.match(refusal, /isn't for this element/);
  assert.equal((await POST(post({ seq: 7, element: 'JW-582', op: decide }))).status, 200);
});
