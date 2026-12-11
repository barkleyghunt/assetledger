import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as areas from '../lib/areas.ts';
import * as model from '../app/workflow/workflow-model.ts';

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
    if (name === '@/lib/workflow-store') return { loadHistory: async () => ({ model: model.createModel(), seq: 7 }) };
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { ...exports, sql };
}
const post = (body) => new Request('https://x.test/api/positions', { method: 'POST', body: JSON.stringify(body) });
const areaExists = (t) => (/FROM project_areas/.test(t) ? [{}] : []);

test('an element is placed on an area drawing under the person', async () => {
  const r = route({ answer: areaExists });
  assert.equal((await r.POST(post({ elementId: 'gy-192', areaCode: 's', x: 0.25, y: 0.5 }))).status, 200);
  const save = r.sql.find((s) => /INSERT INTO element_positions/.test(s.text));
  assert.ok(save.values.includes('GY-192') && save.values.includes('S') && save.values.includes('Pat Mason'));
});

test('points off the drawing, bad IDs and unknown areas are refused', async () => {
  for (const body of [{ elementId: 'S-WN-03', areaCode: 'S', x: 1.2, y: 0.5 }, { elementId: 'S WN', areaCode: 'S', x: 0.2, y: 0.5 }, { elementId: 'S-WN-03', areaCode: 'S', x: '0.2', y: 0.5 }]) {
    assert.equal((await route({ answer: areaExists }).POST(post(body))).status, 400, JSON.stringify(body));
  }
  assert.equal((await route().POST(post({ elementId: 'S-WN-03', areaCode: 'S', x: 0.2, y: 0.5 }))).status, 404);
  assert.equal((await route({ who: null }).GET(new Request('https://x.test/api/positions'))).status, 403);
});

test("only existing elements are placed; a contractor can't move what the consultant placed", async () => {
  assert.equal((await route({ answer: areaExists }).POST(post({ elementId: 'S-WN-99', areaCode: 'S', x: 0.2, y: 0.5 }))).status, 404);
  const placedByConsultant = (t) => (/FROM project_areas/.test(t) ? [{}] : /FROM element_positions/.test(t) ? [{ id: 'GY-192', role: 'Consultant' }] : []);
  assert.equal((await route({ answer: placedByConsultant }).POST(post({ elementId: 'GY-192', areaCode: 'S', x: 0.2, y: 0.5 }))).status, 403);
  const dana = { userId: 'u2', name: 'Dana', role: 'Consultant' };
  assert.equal((await route({ who: dana, answer: placedByConsultant }).POST(post({ elementId: 'GY-192', areaCode: 'S', x: 0.2, y: 0.5 }))).status, 200);
});

test('positions can be read for one area; a bad area code is refused', async () => {
  const r = route({ answer: () => [{ elementId: 'GY-192', areaCode: 'S', x: 0.1, y: 0.2 }] });
  const body = await (await r.GET(new Request('https://x.test/api/positions?area=s'))).json();
  assert.equal(body.positions[0].elementId, 'GY-192');
  assert.ok(r.sql[0].values.includes('S'));
  assert.equal((await route().GET(new Request('https://x.test/api/positions?area=S-WN-01'))).status, 400);
});

test('many elements can be placed at once; one unknown element stops the lot', async () => {
  const r = route({ answer: areaExists });
  const ok = await r.POST(post({ areaCode: 'S', placements: [{ elementId: 'GY-192', x: 0.1, y: 0.2 }, { elementId: 'JW-582', x: 0.3, y: 0.4 }] }));
  assert.equal(ok.status, 200);
  assert.equal(r.sql.filter((s) => /INSERT INTO element_positions/.test(s.text)).length, 2);
  const bad = route({ answer: areaExists });
  assert.equal((await bad.POST(post({ areaCode: 'S', placements: [{ elementId: 'GY-192', x: 0.1, y: 0.2 }, { elementId: 'NOPE-1', x: 0.3, y: 0.4 }] }))).status, 404);
  assert.ok(!bad.sql.some((s) => /INSERT/.test(s.text)));
  assert.equal((await route({ answer: areaExists }).POST(post({ areaCode: 'S', placements: [] }))).status, 400);
});
