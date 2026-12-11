import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as model from '../app/workflow/workflow-model.ts';
import * as ops from '../app/workflow/workflow-ops.ts';

function route({ who = { userId: 'u1', name: 'Pat Mason', role: 'Contractor' }, state = model.createModel() } = {}) {
  const source = readFileSync(new URL('../app/api/live/route.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const tag = async (strings) => {
    const text = strings.join('?');
    if (/project_settings/.test(text)) return [{ value: { documentId: 'd1', page: 1 } }];
    if (/project_areas/.test(text)) return [{ code: 'S', name: 'South', kind: 'elevation', box: { x: 0, y: 0, w: 0.5, h: 0.5 }, documentId: 'd2', page: 1 }];
    if (/project_documents/.test(text)) return [{ id: 'd1', fileName: 'key.pdf' }, { id: 'd2', fileName: 'south.pdf' }];
    if (/element_positions/.test(text)) return [{ elementId: 'GY-192', areaCode: 'S', x: 0.2, y: 0.3 }];
    return [];
  };
  vm.runInNewContext(compiled, { exports, Request, Response, URL, JSON, Object, Promise, require(name) {
    if (name === 'next/server') return { connection: async () => {} };
    if (name === '@/lib/auth/roles') return { requireMember: async () => who ?? Response.json({ error: 'no role' }, { status: 403 }) };
    if (name === '@/lib/db') return { getSql: () => tag };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    if (name === '@/lib/workflow-store') return { loadHistory: async () => ({ model: state, seq: 12 }) };
    if (name === '@/app/workflow/workflow-ops') return ops;
    if (name === '@/app/workflow/workflow-model') return model;
    throw new Error(`Unexpected import: ${name}`);
  } });
  return exports;
}

test('no role, no live view', async () => {
  assert.equal((await route({ who: null }).GET()).status, 403);
});

test('one request gives the key plan, areas, files, element statuses with whose turn it is, positions and flags', async () => {
  const state = ops.applyOp(model.createModel(), { op: 'raiseFlag', on: 'S', box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, text: 'Cracking' }, { role: 'Consultant', by: 'Dana', at: '2026-12-11T10:00:00Z' });
  const body = await (await route({ state }).GET()).json();
  assert.equal(body.seq, 12);
  assert.deepEqual(body.keyPlan, { documentId: 'd1', page: 1 });
  assert.equal(body.files.d2, 'south.pdf');
  const gy = body.elements.find((e) => e.id === 'GY-192');
  assert.ok(['Contractor', 'Consultant'].includes(gy.turn));
  assert.ok(!('events' in gy), 'only what the view needs is sent');
  assert.equal(body.flags.length, 1);
  assert.equal(body.me.role, 'Contractor');
});
