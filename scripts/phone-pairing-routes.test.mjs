import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createHash } from 'node:crypto';
import * as pairing from '../lib/device-pairing.ts';

const sha = (s) => createHash('sha256').update(s).digest('hex');

// Loads a route with fake dependencies. `sql` receives each query's text and values.
function load(path, { sql, member = async () => ({ userId: 'me', name: 'Me', role: 'Contractor' }) }) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const tag = (strings, ...values) => sql(strings.join('?'), values);
  vm.runInNewContext(compiled, { exports, Request, Response, URL, require(name) {
    if (name === '@/lib/db') return { getSql: () => tag };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    if (name === '@/lib/auth/device') return { hashToken: sha };
    if (name === '@/lib/auth/roles') return { requireMember: member };
    if (name === '@/lib/device-pairing') return pairing;
    throw new Error(`Unexpected import: ${name}`);
  } });
  return exports;
}
const post = (url, body) => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const code = 'c'.repeat(43);

test('pair rejects anything that is not a code, without touching the database', async () => {
  const { POST } = load('../app/api/device/pair/route.ts', { sql: () => { throw new Error('no db expected'); } });
  assert.equal((await POST(post('https://x.test/api/device/pair', { code: 'bad' }))).status, 400);
  assert.equal((await POST(post('https://x.test/api/device/pair', {}))).status, 400);
});

test('an expired or used code gets 410 and no token', async () => {
  const { POST } = load('../app/api/device/pair/route.ts', { sql: async () => [] });
  const res = await POST(post('https://x.test/api/device/pair', { code }));
  assert.equal(res.status, 410);
  assert.equal((await res.json()).token, undefined);
});

test('a valid code is looked up by hash, used once, and returns a new token stored only as a hash', async () => {
  let seen;
  const { POST } = load('../app/api/device/pair/route.ts', { sql: async (text, values) => { seen = { text, values }; return [{ label: 'Site phone', role: 'Contractor' }]; } });
  const res = await POST(post('https://x.test/api/device/pair', { code }));
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.match(body.token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(seen.text, /used_at IS NULL AND expires_at > now\(\)/);
  assert.ok(seen.values.includes(sha(code)) && !seen.values.includes(code));
  assert.ok(seen.values.includes(sha(body.token)) && !seen.values.includes(body.token));
});

test('making a code stores only its hash, for the signed-in person, and returns an assetledger link', async () => {
  let seen;
  const { POST } = load('../app/api/phones/route.ts', { sql: async (text, values) => { seen = values; return [{ expiresAt: '2026-12-07T23:00:00Z' }]; } });
  const res = await POST(post('https://ledger.example.com/api/phones', { label: '  Site   phone ' }));
  assert.equal(res.status, 201);
  const body = await res.json();
  const link = new URL(body.link);
  assert.equal(link.protocol, 'assetledger:');
  assert.equal(link.searchParams.get('server'), 'https://ledger.example.com');
  const sent = link.searchParams.get('code');
  assert.equal(body.pairing, sha(sent));
  assert.equal(link.searchParams.get('for'), 'Me');
  assert.ok(seen.includes(sha(sent)) && !seen.includes(sent));
  assert.ok(seen.includes('me') && seen.includes('Site phone'));
});

test('you can only disconnect your own phones', async () => {
  let seen;
  const { DELETE } = load('../app/api/phones/route.ts', { sql: async (text, values) => { seen = { text, values }; return []; } });
  const res = await DELETE(new Request('https://x.test/api/phones', { method: 'DELETE', body: JSON.stringify({ id: '0b7c6f1e-2a3d-4c5b-8e9f-0123456789ab' }) }));
  assert.equal(res.status, 404);
  assert.match(seen.text, /user_id = \?/);
  assert.ok(seen.values.includes('me'));
});

test('signed-out or role-less users get the role check response', async () => {
  const denied = Response.json({ error: 'no role' }, { status: 403 });
  const { GET, POST } = load('../app/api/phones/route.ts', { sql: () => { throw new Error('no db expected'); }, member: async () => denied });
  assert.equal((await GET()).status, 403);
  assert.equal((await POST(post('https://x.test/api/phones', { label: 'x' }))).status, 403);
});

test('a token hash is never accepted as a phone id', async () => {
  const { DELETE } = load('../app/api/phones/route.ts', { sql: () => { throw new Error('no db expected'); } });
  const res = await DELETE(new Request('https://x.test/api/phones', { method: 'DELETE', body: JSON.stringify({ id: 'a'.repeat(64) }) }));
  assert.equal(res.status, 400);
});

test('code status and cancelling only reach your own codes', async () => {
  const calls = [];
  const { GET, DELETE } = load('../app/api/phones/route.ts', { sql: async (text, values) => { calls.push({ text, values }); return [{ used: true, expired: false }]; } });
  const id = 'b'.repeat(64);
  const res = await GET(new Request(`https://x.test/api/phones?pairing=${id}`));
  assert.deepEqual(await res.json(), { used: true, expired: false });
  await DELETE(new Request('https://x.test/api/phones', { method: 'DELETE', body: JSON.stringify({ pairing: id }) }));
  for (const c of calls) {
    assert.match(c.text, /user_id = \?/);
    assert.ok(c.values.includes('me') && c.values.includes(id));
  }
  assert.match(calls[1].text, /used_at IS NULL/);
});
