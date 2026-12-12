import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as documents from '../lib/documents.ts';

// Loads a route with a fake member, database and file storage.
function route(path, { who = { userId: 'u1', name: 'Dana Weir', role: 'Consultant' }, size = 1000, rows = [], answer } = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const sql = [];
  const tag = async (strings, ...values) => { const text = strings.join('?'); sql.push({ text, values }); return answer ? answer(text, values) : rows; };
  vm.runInNewContext(compiled, { exports, Request, Response, URL, JSON, require(name) {
    if (name === 'next/server') return { connection: async () => {} };
    if (name === 'node:crypto') return { randomUUID: () => '11111111-2222-3333-4444-555555555555' };
        if (name === '@/lib/auth/roles') return { requireMember: async () => who ?? Response.json({ error: 'no role' }, { status: 403 }) };
    if (name === '@/lib/db') return { getSql: () => tag };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    if (name === '@/lib/documents') return documents;
    if (name === '@/lib/r2') return {
      documentKey: (id, f) => (/^[A-Za-z0-9_-]+$/.test(id) && /\.pdf$/i.test(f) ? `documents/${id}/file.pdf` : null),
      objectSize: async () => size, r2Configured: () => true, signedUploadUrl: async (k) => `https://r2.test/${k}?sig`,
      documentTypes: { pdf: 'application/pdf' }, signedDownloadUrl: async (k, t) => `https://r2.test/${k}?type=${t}`,
    };
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { ...exports, sql };
}
const json = (url, body, method = 'POST') => new Request(`https://x.test${url}`, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const mine = documents.uploadId('u1', '11111111222233334444555555555555');
const doc = { id: mine, fileName: 'A-301.pdf', kind: 'drawing', title: 'South elevation', reference: 'A-301', revision: '3' };
// The register answers: no existing revisions; the insert returns the new row.
const fresh = (text) => (/INSERT INTO project_documents/.test(text) ? [{ id: mine }] : []);

test('no role, no documents', async () => {
  const r = route('../app/api/documents/route.ts', { who: null });
  assert.equal((await r.POST(json('/api/documents', doc))).status, 403);
  assert.equal((await r.GET(new Request('https://x.test/api/documents'))).status, 403);
});

test('a document is registered only once its file is in storage, under the person', async () => {
  const ok = route('../app/api/documents/route.ts', { answer: fresh });
  assert.equal((await ok.POST(json('/api/documents', doc))).status, 201);
  const insert = ok.sql.find((s) => /INSERT INTO project_documents/.test(s.text));
  assert.ok(insert.values.includes('Dana Weir') && insert.values.includes('Consultant') && insert.values.includes(`documents/${mine}/file.pdf`));
  const missing = route('../app/api/documents/route.ts', { size: null, answer: fresh });
  assert.equal((await missing.POST(json('/api/documents', doc))).status, 409);
  assert.ok(!missing.sql.some((s) => /INSERT/.test(s.text)));
});

test('too big, wrong type or bad details are refused', async () => {
  assert.equal((await route('../app/api/documents/route.ts', { size: 300 * 1024 * 1024, answer: fresh }).POST(json('/api/documents', doc))).status, 413);
  assert.equal((await route('../app/api/documents/route.ts').POST(json('/api/documents', { ...doc, fileName: 'x.exe' }))).status, 400);
  assert.equal((await route('../app/api/documents/route.ts').POST(json('/api/documents', { ...doc, kind: 'photo' }))).status, 400);
  assert.equal((await route('../app/api/documents/upload/route.ts').POST(json('/api/documents/upload', { fileName: 'x.exe' }))).status, 400);
});

test('upload links are made only for allowed files', async () => {
  const res = await route('../app/api/documents/upload/route.ts').POST(json('/api/documents/upload', { fileName: 'Specs.PDF' }));
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.match(body.url, /^https:\/\/r2\.test\/documents\/[a-f0-9]+\/file\.pdf/);
  assert.ok(documents.ownsUpload('u1', body.id) && !documents.ownsUpload('u2', body.id));
});

test("someone else's upload can't be registered; a repeat registration is refused", async () => {
  const other = route('../app/api/documents/route.ts', { who: { userId: 'u2', name: 'Sam', role: 'Consultant' }, answer: fresh });
  assert.equal((await other.POST(json('/api/documents', doc))).status, 400);
  const again = route('../app/api/documents/route.ts', { answer: () => [] });
  assert.equal((await again.POST(json('/api/documents', doc))).status, 409);
});

test('only the consultant issues drawings and specs; a contractor can upload reports', async () => {
  const pat = { userId: 'u1', name: 'Pat Mason', role: 'Contractor' };
  for (const kind of ['drawing', 'specification']) {
    const r = route('../app/api/documents/route.ts', { who: pat, answer: fresh });
    const res = await r.POST(json('/api/documents', { ...doc, kind }));
    assert.equal(res.status, 403);
    assert.match((await res.json()).error, /Only the consultant/);
    assert.ok(!r.sql.some((q) => /INSERT/.test(q.text)), 'nothing registered');
  }
  assert.equal((await route('../app/api/documents/route.ts', { who: pat, answer: fresh }).POST(json('/api/documents', { ...doc, kind: 'report' }))).status, 201);
  assert.equal((await route('../app/api/documents/route.ts', { answer: fresh }).POST(json('/api/documents', doc))).status, 201);
});

test('links: real, current documents only, no duplicates; removal is recorded, never deleted', async () => {
  const at = '2026-12-01T00:00:00Z';
  const none = route('../app/api/documents/links/route.ts', { answer: () => [] });
  assert.equal((await none.POST(json('/api/documents/links', { elementId: 'GY-192', documentId: 'nope' }))).status, 404);
  const current = (dup) => (text) => /FROM project_documents WHERE id/.test(text) ? [{ id: 'd2', kind: 'drawing', reference: 'A-301', uploadedAt: at }]
    : /SELECT id, kind, reference, uploaded_at AS "uploadedAt", replaces FROM project_documents/.test(text) ? [{ id: 'd1', kind: 'drawing', reference: 'A-301', uploadedAt: '2026-11-01T00:00:00Z' }, { id: 'd2', kind: 'drawing', reference: 'A-301', uploadedAt: at }]
    : /SELECT 1 FROM element_document_links/.test(text) ? (dup ? [{}] : []) : [];
  const ok = route('../app/api/documents/links/route.ts', { answer: current(false) });
  assert.equal((await ok.POST(json('/api/documents/links', { elementId: 'GY-192', documentId: 'd2', detail: 'detail 5' }))).status, 201);
  assert.ok(ok.sql.some((s) => /INSERT INTO element_document_links/.test(s.text) && s.values.includes('detail 5') && s.values.includes('u1')));
  assert.equal((await route('../app/api/documents/links/route.ts', { answer: current(true) }).POST(json('/api/documents/links', { elementId: 'GY-192', documentId: 'd2', detail: 'detail 5' }))).status, 409);
  const old = (text) => (/FROM project_documents WHERE id/.test(text) ? [{ id: 'd1', kind: 'drawing', reference: 'A-301', uploadedAt: '2026-11-01T00:00:00Z' }] : current(false)(text));
  assert.equal((await route('../app/api/documents/links/route.ts', { answer: old }).POST(json('/api/documents/links', { elementId: 'GY-192', documentId: 'd1' }))).status, 409);

  const contractorLink = route('../app/api/documents/links/route.ts', { answer: (t) => (/SELECT l.role/.test(t) ? [{ role: 'Contractor', removed: null }] : []) });
  assert.equal((await contractorLink.DELETE(new Request('https://x.test/api/documents/links?id=x', { method: 'DELETE' }))).status, 200);
  assert.ok(contractorLink.sql.some((s) => /INSERT INTO element_document_link_removals/.test(s.text)));
  assert.ok(!contractorLink.sql.some((s) => /UPDATE|DELETE FROM/.test(s.text)));
  const consultantLink = route('../app/api/documents/links/route.ts', { who: { userId: 'u1', name: 'Pat Mason', role: 'Contractor' }, answer: (t) => (/SELECT l.role/.test(t) ? [{ role: 'Consultant', removed: null }] : []) });
  assert.equal((await consultantLink.DELETE(new Request('https://x.test/api/documents/links?id=x', { method: 'DELETE' }))).status, 403);
});

test("a new revision records what it replaces; a contractor can't replace the consultant's drawing", async () => {
  const answer = (role) => (text) => (/SELECT kind, role FROM project_documents WHERE id/.test(text) ? [{ kind: 'drawing', role }] : fresh(text));
  const ok = route('../app/api/documents/route.ts', { answer: answer('Contractor') });
  assert.equal((await ok.POST(json('/api/documents', { ...doc, replaces: 'old1' }))).status, 201);
  assert.ok(ok.sql.find((s) => /INSERT INTO project_documents/.test(s.text)).values.includes('old1'));
  const pat = { userId: 'u1', name: 'Pat Mason', role: 'Contractor' };
  assert.equal((await route('../app/api/documents/route.ts', { who: pat, answer: answer('Consultant') }).POST(json('/api/documents', { ...doc, replaces: 'old1' }))).status, 403);
  assert.equal((await route('../app/api/documents/route.ts', { answer: fresh }).POST(json('/api/documents', { ...doc, replaces: 'nope' }))).status, 404);
});
