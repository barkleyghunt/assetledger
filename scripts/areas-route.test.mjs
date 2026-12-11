import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as areas from '../lib/areas.ts';
import * as documents from '../lib/documents.ts';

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
    if (name === '@/lib/documents') return documents;
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { ...exports, sql };
}
const post = (body) => new Request('https://x.test/api/areas', { method: 'POST', body: JSON.stringify(body) });
const docExists = (t) => (/FROM project_documents/.test(t) ? [{}] : []);

test('no role, no map', async () => {
  assert.equal((await route({ who: null }).GET()).status, 403);
});

const area = { code: 's', name: 'South elevation', kind: 'elevation', box: { x: 0.1, y: 0.1, w: 0.3, h: 0.2 }, documentId: 'd1', page: 2 };
const dana = { userId: 'u2', name: 'Dana', role: 'Consultant' };

test('a new area is added; a taken code is refused instead of replaced', async () => {
  const r = route({ answer: (t) => (/FROM project_documents/.test(t) ? [{}] : /INSERT INTO project_areas/.test(t) ? [{ code: 'S' }] : []) });
  assert.equal((await r.POST(post({ area, create: true }))).status, 201);
  const save = r.sql.find((s) => /INSERT INTO project_areas/.test(s.text));
  assert.ok(save.values.includes('S') && save.values.includes('d1') && save.values.includes('Pat Mason'));
  assert.match(save.text, /DO NOTHING/);
  assert.equal((await route({ answer: docExists }).POST(post({ area, create: true }))).status, 409);
});

test("an area is updated by code; a contractor can't change or remove the consultant's", async () => {
  const byConsultant = (t) => (/FROM project_documents/.test(t) ? [{}] : /FROM project_areas WHERE code/.test(t) ? [{ role: 'Consultant' }] : []);
  assert.equal((await route({ answer: byConsultant }).POST(post({ area }))).status, 403);
  assert.equal((await route({ answer: byConsultant }).DELETE(new Request('https://x.test/api/areas?code=S', { method: 'DELETE' }))).status, 403);
  const ok = route({ who: dana, answer: byConsultant });
  assert.equal((await ok.POST(post({ area }))).status, 200);
  assert.ok(ok.sql.some((s) => /UPDATE project_areas/.test(s.text)));
  const del = route({ who: dana, answer: byConsultant });
  assert.equal((await del.DELETE(new Request('https://x.test/api/areas?code=S', { method: 'DELETE' }))).status, 200);
  const withElements = (t) => (/SELECT role FROM project_areas/.test(t) ? [{ role: 'Consultant' }] : /count\(\*\)/.test(t) ? [{ n: 3 }] : []);
  const blocked = await route({ who: dana, answer: withElements }).DELETE(new Request('https://x.test/api/areas?code=S', { method: 'DELETE' }));
  assert.equal(blocked.status, 409);
  assert.equal((await route({ answer: docExists }).POST(post({ area }))).status, 404);
});

test('the map loads with its key plan and areas', async () => {
  const r = route({ answer: (t) => (/project_settings/.test(t) ? [{ value: { documentId: 'd9', page: 1 } }] : [{ code: 'S', name: 'South', kind: 'elevation', box: null, documentId: null, page: 1, role: 'Consultant' }]) });
  const body = await (await r.GET()).json();
  assert.deepEqual(body.keyPlan, { documentId: 'd9', page: 1 });
  assert.equal(body.areas[0].code, 'S');
});

test('bad areas, unknown drawings and a missing key plan drawing are refused', async () => {
  assert.equal((await route().POST(post({ area: { code: 'S-WN-01', name: 'x', kind: 'elevation' } }))).status, 400);
  assert.equal((await route().POST(post({ area: { code: 'S', name: 'x', kind: 'elevation', documentId: 'nope' } }))).status, 404);
  assert.equal((await route().POST(post({ keyPlan: { documentId: 'nope', page: 1 } }))).status, 404);
  assert.equal((await route().POST(post({ keyPlan: { documentId: '', page: 1 } }))).status, 400);
});

test("the key plan is one saved setting; a contractor can't change the consultant's", async () => {
  const r = route({ answer: docExists });
  assert.equal((await r.POST(post({ keyPlan: { documentId: 'd9', page: 3 } }))).status, 200);
  const save = r.sql.find((s) => /INSERT INTO project_settings/.test(s.text));
  assert.ok(save.values.includes(JSON.stringify({ documentId: 'd9', page: 3 })) && save.values.includes('Contractor'));
  const set = (t) => (/FROM project_documents/.test(t) ? [{}] : /FROM project_settings/.test(t) ? [{ role: 'Consultant' }] : []);
  assert.equal((await route({ answer: set }).POST(post({ keyPlan: { documentId: 'd9', page: 1 } }))).status, 403);
  assert.equal((await route({ answer: docExists }).POST(post({ keyPlan: { documentId: 'd9', page: 0 } }))).status, 400);
});

test("the consultant confirms the primary drawing; anyone else's change to the drawing clears it", async () => {
  const pat = { userId: 'u1', name: 'Pat', role: 'Contractor' };
  assert.equal((await route({ who: pat }).POST(post({ confirmPrimary: 'S' }))).status, 403);
  const ok = route({ who: dana, answer: (t) => (/UPDATE project_areas SET primary_by/.test(t) ? [{ code: 'S' }] : []) });
  assert.equal((await ok.POST(post({ confirmPrimary: 's' }))).status, 200);
  assert.equal((await route({ who: dana }).POST(post({ confirmPrimary: 'S' }))).status, 409, 'no drawing yet');

  const current = { role: 'Contractor', documentId: 'd1', page: 2, crop: null, rotate: 0, primaryBy: 'Dana', primaryAt: '2026-12-11T10:00:00Z' };
  const rows = (t) => (/FROM project_documents/.test(t) ? [{}] : /FROM project_areas WHERE code/.test(t) ? [current] : []);
  const save = (r) => r.sql.find((s) => /UPDATE project_areas SET name/.test(s.text));
  const renamed = route({ who: pat, answer: rows });
  await renamed.POST(post({ area: { ...area, name: 'South elevation (Dundas)' } }));
  assert.ok(save(renamed).values.includes('Dana'), 'renaming keeps the confirmation');
  const moved = route({ who: pat, answer: rows });
  await moved.POST(post({ area: { ...area, page: 5 } }));
  assert.ok(!save(moved).values.includes('Dana'), 'a new page clears it');
  const byConsultant = route({ who: dana, answer: rows });
  await byConsultant.POST(post({ area: { ...area, page: 5 } }));
  assert.ok(save(byConsultant).values.includes('Dana'), "the consultant's own save confirms it");
});

test('areas on a superseded drawing move to the new revision; a contractor move needs confirming again', async () => {
  const docs = [{ id: 'old', kind: 'drawing', reference: '', uploadedAt: '2026-09-04', replaces: null }, { id: 'new', kind: 'drawing', reference: '', uploadedAt: '2026-11-01', replaces: 'old' }];
  const answer = (t) => (/SELECT id, kind, reference/.test(t) ? docs : /SELECT code, role, document_id/.test(t) ? [{ code: 'S', role: 'Contractor', documentId: 'old' }, { code: 'E', role: 'Consultant', documentId: 'old' }, { code: 'W', role: 'Contractor', documentId: 'new' }] : []);
  const r = route({ answer });
  const body = await (await r.POST(post({ switchDrawing: '*' }))).json();
  assert.deepEqual(body.switched, ['S']);
  assert.equal(body.skipped, 1, "the consultant's area isn't moved by a contractor");
  const move = r.sql.find((s) => /UPDATE project_areas SET document_id/.test(s.text));
  assert.ok(move.values.includes('new') && move.values.includes(null), 'moved, and the confirmation cleared');
  const c = route({ who: dana, answer });
  assert.deepEqual((await (await c.POST(post({ switchDrawing: '*' }))).json()).switched, ['S', 'E']);
});
