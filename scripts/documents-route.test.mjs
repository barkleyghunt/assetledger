import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as documents from '../lib/documents.ts';

// Loads a route with a fake member, database and file storage.
function route(path, { who = { userId: 'u1', name: 'Pat Mason', role: 'Contractor' }, size = 1000, rows = [] } = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const sql = [];
  const tag = async (strings, ...values) => { sql.push({ text: strings.join('?'), values }); return rows; };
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
const doc = { id: 'abc123', fileName: 'A-301.pdf', kind: 'drawing', title: 'South elevation', reference: 'A-301', revision: '3' };

test('no role, no documents', async () => {
  const r = route('../app/api/documents/route.ts', { who: null });
  assert.equal((await r.POST(json('/api/documents', doc))).status, 403);
  assert.equal((await r.GET(new Request('https://x.test/api/documents'))).status, 403);
});

test('a document is registered only once its file is in storage, under the person', async () => {
  const ok = route('../app/api/documents/route.ts');
  assert.equal((await ok.POST(json('/api/documents', doc))).status, 201);
  const insert = ok.sql.find((s) => /INSERT INTO project_documents/.test(s.text));
  assert.ok(insert.values.includes('Pat Mason') && insert.values.includes('Contractor') && insert.values.includes('documents/abc123/file.pdf'));
  const missing = route('../app/api/documents/route.ts', { size: null });
  assert.equal((await missing.POST(json('/api/documents', doc))).status, 409);
  assert.ok(!missing.sql.some((s) => /INSERT/.test(s.text)));
});

test('too big, wrong type or bad details are refused', async () => {
  assert.equal((await route('../app/api/documents/route.ts', { size: 300 * 1024 * 1024 }).POST(json('/api/documents', doc))).status, 413);
  assert.equal((await route('../app/api/documents/route.ts').POST(json('/api/documents', { ...doc, fileName: 'x.exe' }))).status, 400);
  assert.equal((await route('../app/api/documents/route.ts').POST(json('/api/documents', { ...doc, kind: 'photo' }))).status, 400);
  assert.equal((await route('../app/api/documents/upload/route.ts').POST(json('/api/documents/upload', { fileName: 'x.exe' }))).status, 400);
});

test('upload links are made only for allowed files', async () => {
  const res = await route('../app/api/documents/upload/route.ts').POST(json('/api/documents/upload', { fileName: 'Specs.PDF' }));
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.match(body.url, /^https:\/\/r2\.test\/documents\/[a-f0-9]+\/file\.pdf/);
});

test('links need a real document; removing one keeps it on record', async () => {
  const none = route('../app/api/documents/links/route.ts', { rows: [] });
  assert.equal((await none.POST(json('/api/documents/links', { elementId: 'GY-192', documentId: 'nope' }))).status, 404);
  const found = route('../app/api/documents/links/route.ts', { rows: [{ id: 'x' }] });
  assert.equal((await found.POST(json('/api/documents/links', { elementId: 'GY-192', documentId: 'abc123', detail: 'detail 5' }))).status, 201);
  assert.ok(found.sql.some((s) => /INSERT INTO element_document_links/.test(s.text) && s.values.includes('detail 5')));
  const del = await found.DELETE(new Request('https://x.test/api/documents/links?id=x', { method: 'DELETE' }));
  assert.equal(del.status, 200);
  assert.ok(found.sql.some((s) => /UPDATE element_document_links SET removed_at/.test(s.text)));
  assert.ok(!found.sql.some((s) => /DELETE FROM/.test(s.text)));
});
