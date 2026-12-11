import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// lib/ai.ts with a fake database and AI service.
function load({ key = 'sk-test', settings = { enabled: true, monthlyCapUsd: 50 }, spent = 0, reply } = {}) {
  const source = readFileSync(new URL('./ai.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const inserts = [];
  const calls = [];
  const sql = async (strings, ...values) => {
    const text = strings.join('?');
    if (/FROM project_settings/.test(text)) return settings ? [{ value: settings }] : [];
    if (/SUM\(cost_usd\)/.test(text)) return [{ spent }];
    if (/INSERT INTO ai_usage/.test(text)) { inserts.push(values); return []; }
    throw new Error(`Unexpected query: ${text}`);
  };
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return reply ?? new Response(JSON.stringify({ content: [{ type: 'text', text: 'Here: {"lines":[]}' }], usage: { input_tokens: 1000000, output_tokens: 100000 } }), { status: 200 });
  };
  vm.runInNewContext(compiled, { exports, process: { env: { ANTHROPIC_API_KEY: key } }, fetch, Response, JSON, Number, Error, require(name) {
    if (name === '@/lib/db') return { getSql: () => sql };
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { ...exports, inserts, calls };
}
const pat = { userId: 'u1', name: 'Pat', role: 'Contractor' };

test('AI is refused when there is no key, when the project has it off, or when the budget is used', async () => {
  await assert.rejects(load({ key: '' }).askAi(pat, 'x', null, 's', 'u'), /isn't set up/);
  await assert.rejects(load({ settings: null }).askAi(pat, 'x', null, 's', 'u'), /switched off/);
  await assert.rejects(load({ spent: 50 }).askAi(pat, 'x', null, 's', 'u'), /budget/);
});

test('a request is recorded with its cost, under the person', async () => {
  const ai = load();
  const text = await ai.askAi(pat, 'scope draft', 'S08', 'system', 'user');
  assert.match(text, /lines/);
  assert.equal(ai.calls.length, 1);
  assert.equal(JSON.parse(ai.calls[0].init.body).model, 'claude-sonnet-5-5');
  const row = ai.inserts[0];
  assert.ok(row.includes('scope draft') && row.includes('S08') && row.includes('Pat'));
  assert.equal(row.at(-1), 3, 'US$2 per million in + US$10 per million out: 1M in + 0.1M out = US$3');
});

test('a refused key and unreadable answers give plain messages', async () => {
  await assert.rejects(load({ reply: new Response('{}', { status: 401 }) }).askAi(pat, 'x', null, 's', 'u'), /key was refused/);
  assert.throws(() => load().jsonFrom('no json here'), /couldn't be read/);
  assert.deepEqual(load().jsonFrom('Sure! {"a":1} done'), { a: 1 });
});
