import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as model from '../app/workflow/workflow-model.ts';
import * as ops from '../app/workflow/workflow-ops.ts';

// saveOp with a fake database: `latest` is what the newest row holds; inserts are recorded.
function store({ latest = { seq: 3, state: model.createModel() }, insert = () => {}, loadFails } = {}) {
  const source = readFileSync(new URL('./workflow-store.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  const inserts = [];
  const sql = async (strings, ...values) => {
    const text = strings.join('?');
    if (/SELECT[\s\S]*FROM workflow_ops[\s\S]*LIMIT 1/.test(text)) {
      if (loadFails) throw loadFails;
      return latest ? [latest] : [];
    }
    if (text.includes('INSERT INTO workflow_ops')) {
      insert(values);
      inserts.push(values);
      return [];
    }
    throw new Error(`Unexpected query: ${text}`);
  };
  vm.runInNewContext(compiled, { exports, require(name) {
    if (name === '@/lib/db') return { getSql: () => sql };
    if (name === '@/lib/db-error') return { logDbError: () => {} };
    if (name === '@/app/workflow/workflow-ops') return ops;
    if (name === '@/app/workflow/workflow-model') return model;
    throw new Error(`Unexpected import: ${name}`);
  } });
  return { saveOp: exports.saveOp, inserts };
}
const pat = { userId: 'u1', name: 'Pat Mason', role: 'Contractor' };
const comment = { op: 'transition', type: 'comment', id: 'GY-192', text: 'Checked.' };

test('a valid change is saved as the next change, under the person', async () => {
  const { saveOp, inserts } = store();
  const r = await saveOp(pat, comment, 3);
  assert.equal(r.ok, true);
  assert.equal(r.seq, 4);
  assert.deepEqual(inserts[0].slice(0, 4), [4, 'u1', 'Pat Mason', 'Contractor']);
  assert.equal(JSON.parse(inserts[0][6]).elements.find((e) => e.id === 'GY-192').events.at(-1).by, 'Pat Mason');
});

test('a malformed change is refused (400) and nothing is saved', async () => {
  const { saveOp, inserts } = store();
  assert.equal((await saveOp(pat, { op: 'nope' }, 3)).status, 400);
  assert.equal(inserts.length, 0);
});

test('a change refused by the caller (allow) is not saved (422); allow sees the current state', async () => {
  const { saveOp, inserts } = store();
  let seen;
  const r = await saveOp(pat, comment, 3, (op, m) => { seen = m; return 'Do this on the website.'; });
  assert.ok(seen.elements.length > 0);
  assert.equal(r.status, 422);
  assert.equal(r.error, 'Do this on the website.');
  assert.equal(inserts.length, 0);
});

test('a change made on out-of-date information is refused (409) with the latest, before any other check', async () => {
  const { saveOp, inserts } = store();
  const r = await saveOp(pat, comment, 2, () => 'Do this on the website.');
  assert.equal(r.status, 409);
  assert.equal(r.latest.seq, 3);
  assert.equal(inserts.length, 0);
});

test("a change the workflow's rules refuse is not saved (422)", async () => {
  const { saveOp, inserts } = store();
  const r = await saveOp({ ...pat, role: 'Contractor' }, { op: 'transition', type: 'require-review', id: 'GY-192', text: 'x' }, 3);
  assert.equal(r.status, 422);
  assert.equal(inserts.length, 0);
});

test('two changes at the same moment: the second gets 409 with the latest', async () => {
  const { saveOp } = store({ insert: () => { throw Object.assign(new Error('duplicate'), { code: '23505' }); } });
  const r = await saveOp(pat, comment, 3);
  assert.equal(r.status, 409);
  assert.equal(r.latest.seq, 3);
});

test('a database outage is 503; a broken history is 500 and says nothing was lost', async () => {
  assert.equal((await store({ loadFails: new Error('down') }).saveOp(pat, comment, 3)).status, 503);
  const broken = await store({ loadFails: new ops.HistoryError('History is damaged.') }).saveOp(pat, comment, 3);
  assert.equal(broken.status, 500);
  assert.match(broken.error, /Nothing was lost/);
  assert.equal((await store({ insert: () => { throw new Error('down'); } }).saveOp(pat, comment, 3)).status, 503);
});
