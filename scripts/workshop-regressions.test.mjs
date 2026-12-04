import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const { officialWorkshopMaps, parseWorkshopActivity, toggleWorkshopFavorite, recordWorkshopDownload, checkLevelUploadReadiness, parseWorkshopPrefs, hideWorkshopMap, blockWorkshopCreator, clearWorkshopPrefs, parseLevelConfig, GameEngine, MAX_MAP_ZOOM } = await import(pathToFileURL(process.env.ENGINE_TEST_BUNDLE).href);
const source = JSON.parse(readFileSync(new URL('../西海岸校区.json', import.meta.url), 'utf8'));

test('map renderer doubles max zoom limit to 5.0', () => {
  assert.equal(MAX_MAP_ZOOM, 5.0);
});

test('official workshop map ships as a single formal map and preserves the actual West Coast layout', () => {
  assert.equal(officialWorkshopMaps.length, 1);
  const map = officialWorkshopMaps[0];
  assert.equal(map.id, 'official-west-coast');
  assert.equal(map.source, 'official');
  assert.equal(map.creator.name, '小蓝官方');
  assert.equal(map.level.name, '西海岸校区');
  assert.doesNotMatch(map.level.description, /填充|占位|临时/);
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

test('checkLevelUploadReadiness detects disconnected networks and WorkshopPrefs manages local blocks', () => {
  const valid = officialWorkshopMaps[0].level;
  assert.equal(checkLevelUploadReadiness(valid), null);

  const broken = structuredClone(valid);
  const isolated = broken.stations[0].id;
  broken.edges = broken.edges.filter(edge => edge.from !== isolated && edge.to !== isolated);
  const err = checkLevelUploadReadiness(broken);
  assert.ok(err && err.includes('路网未连通'));

  const prefs0 = parseWorkshopPrefs('corrupt');
  assert.deepEqual(prefs0, { hiddenMapIds: [], blockedCreatorIds: [] });
  const prefs1 = blockWorkshopCreator(hideWorkshopMap(prefs0, 'map-1'), 'creator-a');
  assert.deepEqual(prefs1, { hiddenMapIds: ['map-1'], blockedCreatorIds: ['creator-a'] });
  assert.deepEqual(parseWorkshopPrefs(JSON.stringify(prefs1)), prefs1);
  assert.deepEqual(clearWorkshopPrefs(), { hiddenMapIds: [], blockedCreatorIds: [] });
});
