import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { officialWorkshopMaps, parseWorkshopActivity, toggleWorkshopFavorite, recordWorkshopDownload, parseLevelConfig, GameEngine } = await import(pathToFileURL(process.env.ENGINE_TEST_BUNDLE).href);
const source = JSON.parse(readFileSync(new URL('../西海岸校区.json', import.meta.url), 'utf8'));

test('six official samples have unique identities and preserve the actual West Coast map', () => {
  assert.equal(officialWorkshopMaps.length, 6);
  assert.equal(new Set(officialWorkshopMaps.map(map => map.id)).size, 6);
  for (const map of officialWorkshopMaps) {
    assert.equal(map.source, 'official');
    assert.equal(map.sampleSource, '西海岸校区.json');
    assert.notEqual(map.id, source.id);
    const parsed = parseLevelConfig(map.level);
    assert.deepEqual(parsed.stations, source.stations);
    assert.deepEqual(parsed.edges, source.edges);
    assert.deepEqual(parsed.demandWindows, source.demandWindows);
    assert.deepEqual(parsed.unit, source.unit);
    const engine = new GameEngine(parsed, 7);
    engine.setPaused(false);
    engine.advanceGameMinutes(1);
    assert.equal(engine.getState().level.id, map.id);
    assert.equal(engine.getState().status, 'playing');
  }
});

test('workshop activity rejects corrupt storage and invalid counters', () => {
  for (const raw of [null, 'broken', '[]', '42', 'null']) {
    assert.deepEqual(parseWorkshopActivity(raw), { downloads: {}, favorites: [] });
  }
  assert.deepEqual(parseWorkshopActivity(JSON.stringify({ downloads: { a: 2, b: -1, c: 1.2, d: '3' }, favorites: ['a', 'a', 2, 'b'] })), { downloads: { a: 2 }, favorites: ['a', 'b'] });
});

test('favorites toggle and downloads persist independent local counts without mutating state', () => {
  const initial = parseWorkshopActivity(null);
  const first = toggleWorkshopFavorite(initial, 'a');
  assert.deepEqual(initial, { downloads: {}, favorites: [] });
  assert.deepEqual(first.favorites, ['a']);
  const downloaded = recordWorkshopDownload(recordWorkshopDownload(first, 'a'), 'a');
  assert.equal(downloaded.downloads.a, 2);
  assert.equal(first.downloads.a, undefined);
  const restored = parseWorkshopActivity(JSON.stringify(downloaded));
  assert.deepEqual(restored, downloaded);
  assert.deepEqual(toggleWorkshopFavorite(restored, 'a').favorites, []);
  assert.equal(recordWorkshopDownload(initial, 'b').downloads.b, 1);
});

test('workshop counters safely handle inherited keys and saturate at integer limit', () => {
  const raw = '{"downloads":{"__proto__":2,"toString":3,"max":9007199254740991},"favorites":[]}';
  const activity = parseWorkshopActivity(raw);
  assert.equal(recordWorkshopDownload(activity, '__proto__').downloads.__proto__, 3);
  assert.equal(recordWorkshopDownload(activity, 'toString').downloads.toString, 4);
  assert.equal(recordWorkshopDownload(activity, 'max').downloads.max, Number.MAX_SAFE_INTEGER);
});
