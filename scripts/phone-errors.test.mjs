import test from 'node:test';
import assert from 'node:assert/strict';
import { errorMessage } from '../mobile/src/lib/errors.ts';

test("Asset Ledger's own messages are shown as they are", () => {
  assert.equal(errorMessage({ error: 'This code has expired or was already used.' }, 410), 'This code has expired or was already used.');
});

test("a hosting login wall is explained, never shown as [object Object]", () => {
  const vercel = { error: { code: '401', message: 'Protected deployment' }, protection: { vercel_auth_enabled: true } };
  const m = errorMessage(vercel, 401);
  assert.match(m, /blocking phones/);
  assert.doesNotMatch(m, /object/i);
});

test('other error objects use their message', () => {
  assert.equal(errorMessage({ error: { message: 'Something else' } }, 500), 'Something else');
});

test('no usable body falls back to the status', () => {
  assert.equal(errorMessage({}, 502), 'Server error 502');
  assert.equal(errorMessage(null, 503), 'Server error 503');
  assert.equal(errorMessage({ error: '' }, 400), 'Server error 400');
});
