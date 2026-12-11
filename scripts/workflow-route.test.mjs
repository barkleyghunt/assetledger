import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// The website's save route with a fake member, database and save.
function route({ areas = ['S'] } = {}) {
  const source = readFileSync(new URL('../app/api/workflow/route.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const saved = [];
  vm.runInNewContext(compiled, { exports, Request, Response, URL, JSON, require(name) {
    if (name === '@/lib/db') return { getSql: () => async (strings, ...values) => (areas.includes(values[0]) ? [{}] : []) };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    if (name === '@/lib/auth/roles') return { requireMember: async () => ({ userId: 'u1', name: 'Pat', role: 'Contractor' }) };
    if (name === '@/app/workflow/workflow-ops') return { HistoryError: class extends Error {} };
    if (name === '@/lib/workflow-store') return { loadHistory: async () => ({}), saveOp: async (who, op, seq) => (saved.push(op), { ok: true, model: {}, seq: seq + 1 }) };
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { ...exports, saved };
}
const post = (op) => new Request('https://x.test/api/workflow', { method: 'POST', body: JSON.stringify({ seq: 3, op }) });
const flag = (on) => ({ op: 'raiseFlag', on, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, text: 'Cracking' });

test('a flag must be on the key plan or an area on the project map', async () => {
  const r = route();
  assert.equal((await r.POST(post(flag('NOPE')))).status, 422);
  assert.equal(r.saved.length, 0);
  assert.equal((await r.POST(post(flag('s')))).status, 200);
  assert.equal((await r.POST(post(flag('plan')))).status, 200);
  assert.equal(r.saved.length, 2);
});
