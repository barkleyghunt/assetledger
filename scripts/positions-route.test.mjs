import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as areas from '../lib/areas.ts';

function route({ who = { userId: 'u1', name: 'Pat Mason', role: 'Contractor' }, answer = () => [] } = {}) {
  const source = readFileSync(new URL('../app/api/positions/route.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const sql = [];
  const tag = async (strings, ...values) => { const text = strings.join('?'); sql.push({ text, values }); return answer(text, values); };
  vm.runInNewContext(compiled, { exports, Request, Response, URL, JSON, Number, require(name) {
    if (name === 'next/server') return { connection: async () => {} };
    if (name === '@/lib/auth/roles') return { requireMember: async () => who ?? Response.json({ error: 'no role' }, { status: 403 }) };
    if (name === '@/lib/db') return { getSql: () => tag };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    if (name === '@/lib/areas') return areas;
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { ...exports, sql };
}
const post = (body) => new Request('https://x.test/api/positions', { method: 'POST', body: JSON.stringify(body) });
const areaExists = (t) => (/FROM project_areas/.test(t) ? [{}] : []);

test('an element is placed on an area drawing under the person', async () => {
  const r = route({ answer: areaExists });
  assert.equal((await r.POST(post({ elementId: 's-wn-03', areaCode: 's', x: 0.25, y: 0.5 }))).status, 200);
  const save = r.sql.find((s) => /INSERT INTO element_positions/.test(s.text));
  assert.ok(save.values.includes('S-WN-03') && save.values.includes('S') && save.values.includes('Pat Mason'));
});

test('points off the drawing, bad IDs and unknown areas are refused', async () => {
  for (const body of [{ elementId: 'S-WN-03', areaCode: 'S', x: 1.2, y: 0.5 }, { elementId: 'S WN', areaCode: 'S', x: 0.2, y: 0.5 }, { elementId: 'S-WN-03', areaCode: 'S', x: '0.2', y: 0.5 }]) {
    assert.equal((await route({ answer: areaExists }).POST(post(body))).status, 400, JSON.stringify(body));
  }
  assert.equal((await route().POST(post({ elementId: 'S-WN-03', areaCode: 'S', x: 0.2, y: 0.5 }))).status, 404);
  assert.equal((await route({ who: null }).GET(new Request('https://x.test/api/positions'))).status, 403);
});
