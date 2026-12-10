import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as model from '../app/workflow/workflow-model.ts';
import * as ops from '../app/workflow/workflow-ops.ts';
import * as status from '../lib/phone-status.ts';

function handler({ device = async () => null, history = async () => ({ model: model.createModel(), seq: 0 }) } = {}) {
  const source = readFileSync(new URL('../app/api/device/elements/route.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, Request, Response, require(name) {
    if (name === 'next/server') return { connection: async () => {} };
    if (name === '@/lib/auth/device') return { deviceUserRole: device, unauthorized: () => Response.json({ error: 'not authorised' }, { status: 401 }) };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    if (name === '@/lib/workflow-store') return { loadHistory: history };
    if (name === '@/app/workflow/workflow-model') return model;
    if (name === '@/app/workflow/workflow-ops') return ops;
    if (name === '@/lib/phone-status') return status;
    throw new Error(`Unexpected import: ${name}`);
  } });
  return exports.GET;
}
const req = () => new Request('http://localhost/api/device/elements', { headers: { authorization: 'Bearer x' } });

test('a missing, unknown or revoked token gets 401 and no workflow data', async () => {
  let loaded = 0;
  const GET = handler({ history: async () => { loaded++; return { model: model.createModel(), seq: 0 }; } });
  assert.equal((await GET(req())).status, 401);
  assert.equal(loaded, 0);
});

test('statuses use the role from the token, never from the request', async () => {
  const asContractor = await (await handler({ device: async () => ({ userId: 'u1', role: 'Contractor', device: 'p' }) })(req())).json();
  const asConsultant = await (await handler({ device: async () => ({ userId: 'u2', role: 'Consultant', device: 'p' }) })(req())).json();
  assert.equal(asContractor.role, 'Contractor');
  const gy = (list) => list.elements.find((e) => e.id === 'GY-192');
  assert.equal(gy(asContractor).yourTurn, !gy(asConsultant).yourTurn);
  assert.deepEqual(Object.keys(gy(asContractor)).sort(), ['id', 'light', 'location', 'name', 'stage', 'stageName', 'status', 'yourTurn']);
});

test('a database outage gives 503', async () => {
  const GET = handler({ device: async () => { throw new Error('db down'); } });
  assert.equal((await GET(req())).status, 503);
  const GET2 = handler({ device: async () => ({ userId: 'u', role: 'Contractor', device: 'p' }), history: async () => { throw new Error('db down'); } });
  assert.equal((await GET2(req())).status, 503);
});

test('unreadable history is reported as such, not as an outage', async () => {
  const GET = handler({ device: async () => ({ userId: 'u', role: 'Contractor', device: 'p' }), history: async () => { throw new ops.HistoryError('History could not be read.'); } });
  const res = await GET(req());
  assert.equal(res.status, 500);
  assert.match((await res.json()).error, /history is intact/);
});
