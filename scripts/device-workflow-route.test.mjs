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
  const refused = allow(ops.parseOp(op));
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
