import test from 'node:test';
import assert from 'node:assert/strict';
import { similarGroups } from './similar.ts';

const ids = ['E01', 'E02', 'E03', 'E10', 'S01', 'S-ST-01', 'S-ST-02', 'N-ST-01', 'S-WN-01'];
const links = [
  { elementId: 'E01', reference: 'HS-8', detail: '2' },
  { elementId: 'E03', reference: 'hs-8 ', detail: '2' },
  { elementId: 'E10', reference: 'HS-8', detail: '3' },
  { elementId: 'E02', reference: 'HS-5', detail: '' },
  { elementId: 'E01', reference: 'HS-5', detail: '' },
  { elementId: 'GONE', reference: 'HS-8', detail: '2' },
];
const positions = [{ elementId: 'E01', area: 'E' }, { elementId: 'E02', area: 'E' }, { elementId: 'S01', area: 'S' }];

test('groups by detail, sheet and area, without the element itself or unknown ids', () => {
  const g = similarGroups('E01', ids, links, positions);
  assert.deepEqual(g.map((x) => [x.label, x.ids]), [
    ['Detail 2 · HS-8', ['E03']],
    ['Linked to HS-8', ['E03', 'E10']],
    ['Linked to HS-5', ['E02']],
  ], 'area E has the same members as HS-5, so it is not repeated');
});

test('numbered elements group by location and type', () => {
  const g = similarGroups('S-ST-01', ids, [], []);
  assert.deepEqual(g, [{ key: 'type:S:ST', label: 'Stone on S', ids: ['S-ST-02'] }]);
  assert.deepEqual(similarGroups('S01', ids, [], positions), [], 'alone on its area: nothing similar');
});
