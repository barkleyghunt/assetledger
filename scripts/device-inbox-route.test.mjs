import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as model from '../app/workflow/workflow-model.ts';
import * as ops from '../app/workflow/workflow-ops.ts';
import * as status from '../lib/phone-status.ts';

// The inbox route with the real rules and an in-memory history.
function handler(role, name = 'Pat Mason') {
  let state = { model: model.createModel(), seq: 7 };
  const saves = [];
  const source = readFileSync(new URL('../app/api/device/inbox/route.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports, Request, Response, URL, require(mod) {
    if (mod === 'next/server') return { connection: async () => {} };
    if (mod === '@/lib/auth/device') return { deviceUserRole: async () => (role ? { userId: 'u1', role, device: 'iPhone', name } : null), unauthorized: () => Response.json({ error: 'no' }, { status: 401 }) };
    if (mod === '@/lib/db-error') return { logDbError: () => {} };
    if (mod === '@/lib/workflow-store') return {
      loadHistory: async () => state,
      saveOp: async (who, opInput, seq, allow) => {
        const op = ops.parseOp(opInput);
        if (seq !== state.seq) return { ok: false, status: 409, error: 'stale', latest: state };
        const refused = allow(op, state.model);
        if (refused) return { ok: false, status: 422, error: refused };
        state = { model: ops.applyOp(state.model, op, { role: who.role, by: who.name, at: '2026-12-10T10:00:00Z' }), seq: state.seq + 1 };
        saves.push({ who, op });
        return { ok: true, ...state };
      },
    };
    if (mod === '@/lib/phone-status') return status;
    if (mod === '@/app/workflow/workflow-ops') return ops;
    throw new Error(`Unexpected import: ${mod}`);
  } });
  return { ...exports, saves };
}
const get = () => new Request('https://x.test/api/device/inbox');
const post = (body) => new Request('https://x.test/api/device/inbox', { method: 'POST', body: JSON.stringify(body) });

test('no token, no inbox', async () => {
  const { GET, POST } = handler(null);
  assert.equal((await GET(get())).status, 401);
  assert.equal((await POST(post({ seq: 7, ids: [5] }))).status, 401);
});

test("each role sees only its own notifications, with the element's name", async () => {
  const seed = model.createModel();
  for (const role of ['Contractor', 'Consultant']) {
    const body = await (await handler(role).GET(get())).json();
    const mine = seed.notices.filter((n) => n.recipient === role);
    assert.deepEqual(body.notices.map((n) => n.id), mine.map((n) => n.id));
    assert.equal(body.unread, mine.filter((n) => !n.read).length);
    const first = body.notices[0];
    assert.equal(first.elementName, seed.elements.find((e) => e.id === first.element)?.name ?? '');
  }
});

test('marking read is saved under the person and returns the updated inbox', async () => {
  const h = handler('Contractor');
  const mine = model.createModel().notices.filter((n) => n.recipient === 'Contractor' && !n.read);
  const res = await h.POST(post({ seq: 7, ids: [mine[0].id] }));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.unread, mine.length - 1);
  assert.equal(body.seq, 8);
  assert.equal(h.saves[0].who.name, 'Pat Mason');
});

test("another role's notification can't be marked from the phone", async () => {
  const h = handler('Contractor');
  const theirs = model.createModel().notices.find((n) => n.recipient === 'Consultant');
  const res = await h.POST(post({ seq: 7, ids: [theirs.id] }));
  assert.equal(res.status, 422);
  assert.equal(h.saves.length, 0);
});

test('out of date: 409 with the latest inbox; a nameless phone must sign in again', async () => {
  const id = model.createModel().notices.find((n) => n.recipient === 'Contractor').id;
  const stale = await handler('Contractor').POST(post({ seq: 3, ids: [id] }));
  assert.equal(stale.status, 409);
  assert.equal((await stale.json()).seq, 7);
  assert.equal((await handler('Contractor', '').POST(post({ seq: 7, ids: [id] }))).status, 403);
});

test('bad requests are refused before anything is saved', async () => {
  const h = handler('Contractor');
  assert.equal((await h.POST(new Request('https://x.test/api/device/inbox', { method: 'POST', body: 'not json' }))).status, 400);
  for (const ids of ['5', ['x'], []]) {
    const res = await h.POST(post({ seq: 7, ids })).catch((e) => e);
    assert.ok(res instanceof Error || res.status >= 400, JSON.stringify(ids));
  }
  assert.equal(h.saves.length, 0);
});
