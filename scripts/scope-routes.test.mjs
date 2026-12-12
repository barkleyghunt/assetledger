import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as model from '../app/workflow/workflow-model.ts';
import * as ops from '../app/workflow/workflow-ops.ts';
import * as scopeAi from '../lib/scope-ai.ts';
import * as similar from '../lib/similar.ts';

class AiError extends Error { constructor(m, s) { super(m); this.status = s; } }

function route(path, { who = { userId: 'u1', name: 'Pat', role: 'Contractor' }, state = model.createModel(), answer = '{"verdict":"outside","findings":[{"text":"Replacement stone not allowed","ref":"§3.4"}]}', settings = { enabled: false, monthlyCapUsd: 50 }, sqlAnswer = () => [] } = {}) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const asked = [];
  const sql = [];
  vm.runInNewContext(compiled, { exports, Request, Response, URL, JSON, Number, Math, require(name) {
    if (name === 'next/server') return { connection: async () => {} };
    if (name === '@/lib/auth/roles') return { requireMember: async () => who ?? Response.json({ error: 'no role' }, { status: 403 }) };
    if (name === '@/lib/db') return { getSql: () => async (strings, ...values) => { const text = strings.join('?'); sql.push({ text, values }); return sqlAnswer(text, values); } };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    if (name === '@/lib/workflow-store') return { loadHistory: async () => ({ model: state, seq: 3 }) };
    if (name === '@/lib/scope-ai') return scopeAi;
    if (name === '@/lib/similar') return similar;
    if (name === '@/lib/doc-text') return { documentText: async () => ({ title: 'Spec 04 43 00', text: 'Lime mortar repair only.', truncated: false }) };
    if (name === '@/lib/ai') return {
      AiError, aiKeySet: () => true, aiModel: 'claude-sonnet-5-5', aiSettings: async () => settings, spentThisMonth: async () => 1.5,
      askAi: async (...args) => { asked.push(args); return answer; }, jsonFrom: (t) => JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)),
    };
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { ...exports, asked, sql };
}
const post = (url, body) => new Request(`https://x.test${url}`, { method: 'POST', body: JSON.stringify(body) });
const withScope = (status) => {
  const m = ops.applyOp(model.createModel(), { op: 'setScope', id: 'GY-192', lines: [{ topic: 'Repair', requirement: 'Lime mortar only', ref: '§3.4' }], note: '', aiAssisted: false }, { role: 'Contractor', by: 'Pat', at: 't' });
  return status === 'Confirmed' ? ops.applyOp(m, { op: 'confirmScope', id: 'GY-192' }, { role: 'Consultant', by: 'Dana', at: 't' }) : m;
};

test('a check needs a confirmed scope, and sends the scope and the entry to the AI', async () => {
  assert.equal((await route('../app/api/scope/check/route.ts', { state: withScope('Draft') }).POST(post('/api/scope/check', { elementId: 'GY-192', text: 'Dutchman repair' }))).status, 409);
  const r = route('../app/api/scope/check/route.ts', { state: withScope('Confirmed') });
  const res = await r.POST(post('/api/scope/check', { elementId: 'GY-192', text: 'Dutchman repair' }));
  assert.equal(res.status, 200);
  assert.equal((await res.json()).verdict, 'outside');
  assert.match(r.asked[0][4], /Lime mortar only \[§3\.4\][\s\S]*Dutchman repair/);
  assert.equal((await r.POST(post('/api/scope/check', { elementId: 'GY-192', text: '' }))).status, 400);
});

test('a draft needs linked documents; the draft is returned, not saved', async () => {
  assert.equal((await route('../app/api/scope/draft/route.ts').POST(post('/api/scope/draft', { elementId: 'GY-192' }))).status, 409);
  const linked = route('../app/api/scope/draft/route.ts', { answer: '{"lines":[{"topic":"Repair","requirement":"Lime mortar only","ref":"§3.4"}],"note":""}', sqlAnswer: (t) => (/element_document_links/.test(t) ? [{ documentId: 'd1', detail: '§3.4' }] : []) });
  const body = await (await linked.POST(post('/api/scope/draft', { elementId: 'GY-192' }))).json();
  assert.equal(body.lines[0].requirement, 'Lime mortar only');
  assert.deepEqual(body.sources, ['Spec 04 43 00']);
  assert.ok(!linked.sql.some((s) => /INSERT|UPDATE/.test(s.text)), 'nothing saved');
});

test("AI settings: validated; a contractor can't change what the consultant set", async () => {
  const r = route('../app/api/ai/settings/route.ts');
  assert.equal((await r.POST(post('/api/ai/settings', { enabled: 'yes', monthlyCapUsd: 50 }))).status, 400);
  assert.equal((await r.POST(post('/api/ai/settings', { enabled: true, monthlyCapUsd: 50 }))).status, 200);
  assert.ok(r.sql.some((s) => /INSERT INTO project_settings/.test(s.text) && s.values.some((v) => /"enabled":true/.test(v))));
  const locked = route('../app/api/ai/settings/route.ts', { settings: { enabled: true, monthlyCapUsd: 50, enabledRole: 'Consultant' } });
  assert.equal((await locked.POST(post('/api/ai/settings', { enabled: false, monthlyCapUsd: 50 }))).status, 403);
  const body = await (await r.GET()).json();
  assert.equal(body.spentUsd, 1.5);
});

test('similar elements come from live links and placements', async () => {
  const r = route('../app/api/scope/similar/route.ts', { sqlAnswer: (t) => (/element_document_links/.test(t)
    ? [{ elementId: 'GY-192', reference: 'HS-8', detail: '2' }, { elementId: 'JW-582', reference: 'HS-8', detail: '2' }]
    : [{ elementId: 'GY-192', area: 'E' }, { elementId: 'HY-142', area: 'E' }]) });
  const res = await r.GET(new Request('https://x.test/api/scope/similar?elementId=GY-192'));
  assert.deepEqual((await res.json()).groups.map((g) => [g.label, g.ids]), [['Detail 2 · HS-8', ['JW-582']], ['On area E', ['HY-142']]]);
  assert.ok(r.sql[0].text.includes('r.link_id IS NULL'), 'removed links are left out');
  assert.equal((await r.GET(new Request('https://x.test/api/scope/similar?elementId=NOPE'))).status, 404);
  assert.equal((await r.GET(new Request('https://x.test/api/scope/similar'))).status, 400);
});
