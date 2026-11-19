import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { generateCampaign } from './generate-campaign.mjs';

const base = JSON.parse(await readFile(new URL('../src/content/maps/tutorial.json', import.meta.url), 'utf8'));
const original = structuredClone(base);
const generated = generateCampaign(base);
test('campaign generation isolates the tutorial and repeated results', () => {
  assert.deepEqual(base, original);
  const again = generateCampaign(base);
  assert.deepEqual(again, generated);
  assert.deepEqual(generated.map((level) => level.id), [
    'campaign-02', 'campaign-03', 'campaign-04', 'campaign-05', 'campaign-06',
  ]);
  assert.ok(generated.every((level) => level.coordinateSystem.width === base.coordinateSystem.width));
  assert.ok(generated.every((level) => level.coordinateSystem.height === base.coordinateSystem.height));
  generated[0].stations[0].position.x = -999;
  assert.deepEqual(base, original);
  assert.notEqual(again[0].stations[0].position.x, -999);
});

test('the five authored campaign maps remain shipped as their own layouts', async () => {
  const maps = [
    JSON.parse(await readFile(new URL('../src/content/maps/tutorial.json', import.meta.url), 'utf8')),
    ...await Promise.all([2, 3, 4, 5].map((index) =>
      readFile(new URL(`../src/content/maps/level-${index}.json`, import.meta.url), 'utf8')
        .then((json) => JSON.parse(json)))),
  ];
  assert.deepEqual(maps.map((level) => level.name), [
    '晨间通勤', '学院分流', '双楼压力', '午间潮涌', '全天分流',
  ]);
  assert.ok(maps.every((level) => level.coordinateSystem.width === 4000 && level.coordinateSystem.height === 2400));
  assert.equal(new Set(maps.map((level) => JSON.stringify(level.stations.map((station) => station.position)))).size, 5);
});

test('campaign maps six through nine share the fifth map layout', async () => {
  const maps = await Promise.all([5, 6, 7, 8, 9].map((index) =>
    readFile(new URL(`../src/content/maps/level-${index}.json`, import.meta.url), 'utf8')
      .then((json) => JSON.parse(json))));
  const layout = (level) => ({
    coordinateSystem: level.coordinateSystem,
    stations: level.stations.map(({ id, position }) => ({ id, position })),
    edges: level.edges.map(({ id, from, to, points }) => ({ id, from, to, points })),
    decorations: level.decorations,
  });
  for (const level of maps.slice(1)) assert.deepEqual(layout(level), layout(maps[0]));
});
