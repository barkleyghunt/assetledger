import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function handler({ connection = async () => {}, member = async () => null, sql = () => { throw new Error('Unexpected database access'); } } = {}) {
  const source = readFileSync(new URL('../app/api/scans/route.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, Request, Response, URL, require(name) {
    if (name === 'next/server') return { connection };
    if (name === '@/lib/auth/roles') return { currentUserRole: member };
    if (name === '@/lib/db') return { getSql: () => sql };
    if (name === '@/lib/r2') return { signedDownloadUrl: async () => { throw new Error('Unexpected storage access'); } };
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
  assert.deepEqual(await response.json(), { scans: [], defects: [] });
  assert.equal(queries, 2);
});
