import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as areas from '../lib/areas.ts';

function route({ who = { userId: 'u1', name: 'Pat Mason', role: 'Contractor' }, answer = () => [] } = {}) {
  const source = readFileSync(new URL('../app/api/areas/route.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const sql = [];
  const tag = async (strings, ...values) => { const text = strings.join('?'); sql.push({ text, values }); return answer(text, values); };
  vm.runInNewContext(compiled, { exports, Request, Response, URL, JSON, require(name) {
    if (name === 'next/server') return { connection: async () => {} };
    if (name === '@/lib/auth/roles') return { requireMember: async () => who ?? Response.json({ error: 'no role' }, { status: 403 }) };
    if (name === '@/lib/db') return { getSql: () => tag };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    if (name === '@/lib/areas') return areas;
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { ...exports, sql };
}
const post = (body) => new Request('https://x.test/api/areas', { method: 'POST', body: JSON.stringify(body) });
const docExists = (t) => (/FROM project_documents/.test(t) ? [{}] : []);

test('no role, no map', async () => {
  assert.equal((await route({ who: null }).GET()).status, 403);
});

test('an area is saved by code, with its box and drawing', async () => {
  const r = route({ answer: docExists });
  const res = await r.POST(post({ area: { code: 's', name: 'South elevation', kind: 'elevation', box: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 }, documentId: 'd1', page: 2 } }));
  assert.equal(res.status, 200);
  const save = r.sql.find((s) => /INSERT INTO project_areas/.test(s.text));
  assert.ok(save.values.includes('S') && save.values.includes('d1') && save.values.includes('Pat Mason'));
  assert.match(save.text, /ON CONFLICT \(code\) DO UPDATE/);
});

test('bad areas, unknown drawings and a missing key plan drawing are refused', async () => {
  assert.equal((await route().POST(post({ area: { code: 'S-WN-01', name: 'x', kind: 'elevation' } }))).status, 400);
  assert.equal((await route().POST(post({ area: { code: 'S', name: 'x', kind: 'elevation', documentId: 'nope' } }))).status, 404);
  assert.equal((await route().POST(post({ keyPlan: { documentId: 'nope', page: 1 } }))).status, 404);
  assert.equal((await route().POST(post({ keyPlan: { documentId: '', page: 1 } }))).status, 400);
});

test('the key plan is one saved setting', async () => {
  const r = route({ answer: docExists });
  assert.equal((await r.POST(post({ keyPlan: { documentId: 'd9', page: 3 } }))).status, 200);
  const save = r.sql.find((s) => /INSERT INTO project_settings/.test(s.text));
  assert.ok(save.values.includes(JSON.stringify({ documentId: 'd9', page: 3 })));
});
