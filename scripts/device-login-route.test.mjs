import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { createHash } from 'node:crypto';
import * as pairing from '../lib/device-pairing.ts';

const sha = (s) => createHash('sha256').update(s).digest('hex');

function load({ auth, sql = () => { throw new Error('no db expected'); }, env = { NEON_AUTH_BASE_URL: 'https://auth.test/neondb/auth' } }) {
  const source = readFileSync(new URL('../app/api/device/login/route.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const calls = { auth: [], sql: [] };
  const tag = (strings, ...values) => { calls.sql.push({ text: strings.join('?'), values }); return sql(strings.join('?'), values); };
  vm.runInNewContext(compiled, {
    exports, Request, Response, URL, JSON, console: { error() {} }, process: { env },
    fetch: async (url, init) => { calls.auth.push({ url, init }); return auth(url, init); },
    require(name) {
      if (name === '@/lib/db') return { getSql: () => tag };
      if (name === '@/lib/db-error') return { logDbError: () => {} };
      if (name === '@/lib/auth/device') return { hashToken: sha };
      if (name === '@/lib/device-pairing') return pairing;
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return { POST: exports.POST, calls };
}
const post = (body) => new Request('https://ledger.example.com/api/device/login', { method: 'POST', body: JSON.stringify(body) });
const ok = (user) => async () => Response.json({ user, token: 'session' });

test('missing email or password is refused without calling Neon Auth', async () => {
  const { POST, calls } = load({ auth: ok({ id: 'u1' }) });
  assert.equal((await POST(post({ email: 'a@b.c' }))).status, 400);
  assert.equal((await POST(post({ password: 'x' }))).status, 400);
  assert.equal(calls.auth.length, 0);
});

test('a wrong password gets 401 and no token', async () => {
  const { POST, calls } = load({ auth: async () => Response.json({ message: 'Invalid email or password' }, { status: 401 }) });
  const res = await POST(post({ email: 'a@b.c', password: 'wrong' }));
  assert.equal(res.status, 401);
  assert.equal((await res.json()).token, undefined);
  assert.equal(calls.sql.length, 0);
});

test("the password goes only to Neon Auth, from the app's own address", async () => {
  let rows = [{ role: 'Contractor' }];
  const { POST, calls } = load({ auth: ok({ id: 'u1' }), sql: async () => rows });
  const res = await POST(post({ email: ' a@b.c ', password: 'secret123', device: 'Site iPhone' }));
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(calls.auth[0].url, 'https://auth.test/neondb/auth/sign-in/email');
  assert.equal(calls.auth[0].init.headers.origin, 'https://ledger.example.com');
  assert.deepEqual(JSON.parse(calls.auth[0].init.body), { email: 'a@b.c', password: 'secret123' });
  // The database sees only the token's hash, never the token or the password.
  const values = calls.sql.flatMap((c) => c.values);
  assert.ok(values.includes(sha(body.token)) && !values.includes(body.token) && !values.includes('secret123'));
  assert.ok(values.includes('u1') && values.includes('Site iPhone'));
  assert.equal(body.role, 'Contractor');
});

test('an account without an Asset Ledger role gets no token', async () => {
  const { POST } = load({ auth: ok({ id: 'u2' }), sql: async () => [] });
  const res = await POST(post({ email: 'a@b.c', password: 'secret123' }));
  assert.equal(res.status, 403);
  assert.equal((await res.json()).token, undefined);
});

test('Neon Auth being down is reported as unavailable, not as a wrong password', async () => {
  const { POST } = load({ auth: async () => { throw new Error('network'); } });
  assert.equal((await POST(post({ email: 'a@b.c', password: 'secret123' }))).status, 503);
  const { POST: P2 } = load({ auth: async () => Response.json({ message: 'Invalid origin' }, { status: 403 }) });
  assert.equal((await P2(post({ email: 'a@b.c', password: 'secret123' }))).status, 503);
});
