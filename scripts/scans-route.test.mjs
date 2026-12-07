import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function handler({ connection = async () => {}, member = async () => null, sql = () => { throw new Error('Unexpected database access'); }, storage = false } = {}) {
  const source = readFileSync(new URL('../app/api/scans/route.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, Request, Response, URL, require(name) {
    if (name === 'next/server') return { connection };
    if (name === '@/lib/auth/roles') return { currentUserRole: member };
    if (name === '@/lib/db') return { getSql: () => sql };
    if (name === '@/lib/r2') return { r2Configured: () => storage, signedDownloadUrl: async (key) => { if (!storage) throw new Error('Unexpected storage access'); return `https://files.test/${key}`; } };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    throw new Error(`Unexpected import: ${name}`);
  } });
  return exports.GET;
}

test('scans waits for the request boundary before reading the session', async () => {
  let release;
  let sessionCalls = 0;
  const waiting = new Promise(resolve => { release = resolve; });
  const GET = handler({ connection: () => waiting, member: async () => { sessionCalls++; return null; } });
  const response = GET(new Request('http://localhost/api/scans?elementId=GY-192'));
  await Promise.resolve();
  assert.equal(sessionCalls, 0);
  release();
  assert.equal((await response).status, 401);
  assert.equal(sessionCalls, 1);
});

test('prerender boundary errors propagate without entering Neon', async () => {
  const boundary = new Error('request boundary');
  let sessionCalls = 0;
  const GET = handler({ connection: async () => { throw boundary; }, member: async () => { sessionCalls++; return null; } });
  await assert.rejects(GET(new Request('http://localhost/api/scans')), error => error === boundary);
  assert.equal(sessionCalls, 0);
});

test('authenticated scans still validates elementId before querying', async () => {
  const GET = handler({ member: async () => ({ role: 'Contractor' }) });
  assert.equal((await GET(new Request('http://localhost/api/scans'))).status, 400);
});

test('authenticated scans returns empty collections without needing file storage', async () => {
  let queries = 0;
  const GET = handler({ member: async () => ({ role: 'Consultant' }), sql: async () => { queries++; return []; } });
  const response = await GET(new Request('http://localhost/api/scans?elementId=GY-192'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { scans: [], defects: [], filesAvailable: false });
  assert.equal(queries, 2);
});

test('records still load without file storage, with no file links', async () => {
  const rows = [
    [{ id: 'SCN-1', filePrefix: 'elements/GY-192/scans/SCN-1/', fileNames: ['SCN-1.obj'], measurements: [] }],
    [{ id: 'DEF-1', photoKey: 'elements/GY-192/defects/DEF-1.jpg' }],
  ];
  const GET = handler({ member: async () => ({ role: 'Consultant' }), sql: async () => rows.shift() });
  const body = await (await GET(new Request('http://localhost/api/scans?elementId=GY-192'))).json();
  assert.equal(body.filesAvailable, false);
  assert.deepEqual(body.scans[0].files, [{ name: 'SCN-1.obj', url: null }]);
  assert.equal(body.scans[0].filePrefix, undefined);
  assert.deepEqual(body.scans[0].fileNames, ['SCN-1.obj']);
  assert.equal(body.defects[0].hasPhoto, true);
  assert.equal(body.defects[0].photoUrl, null);
  assert.equal(body.defects[0].photoKey, undefined);
});

test('with file storage set up, files get signed links', async () => {
  const rows = [
    [{ id: 'SCN-1', filePrefix: 'elements/GY-192/scans/SCN-1/', fileNames: ['SCN-1.obj'], measurements: [] }],
    [{ id: 'DEF-1', photoKey: null }],
  ];
  const GET = handler({ member: async () => ({ role: 'Consultant' }), sql: async () => rows.shift(), storage: true });
  const body = await (await GET(new Request('http://localhost/api/scans?elementId=GY-192'))).json();
  assert.equal(body.scans[0].files[0].url, 'https://files.test/elements/GY-192/scans/SCN-1/SCN-1.obj');
  assert.equal(body.defects[0].hasPhoto, false);
});
