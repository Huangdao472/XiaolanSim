import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { generateAdvancedCampaign } from './generate-advanced-campaign.mjs';
import { ADVANCED_GOALS, BALANCE_SEEDS, runCampaignSimulation } from './campaign-balance.mjs';

// run-campaign-balance.mjs prepares this standalone bundle; the main test runner
// can instead provide ENGINE_TEST_BUNDLE. No additional test-entry exports needed.
const api = await import(pathToFileURL(resolve(process.env.ENGINE_TEST_BUNDLE ?? '.checks/campaign-balance-modules.mjs')).href);
const base = JSON.parse(await readFile(new URL('../src/content/maps/level-6.json', import.meta.url), 'utf8'));
const before = structuredClone(base);
const generated = generateAdvancedCampaign(base);

test('advanced generator is deterministic, isolated, and matches all shipped Chapter 2 maps', async () => {
  assert.deepEqual(base, before);
  assert.equal(generated.length, 6);
  assert.deepEqual(generateAdvancedCampaign(base), generated);
  for (const [offset, level] of generated.entries()) {
    assert.deepEqual(
      level,
      JSON.parse(await readFile(new URL(`../src/content/maps/level-${offset + 7}.json`, import.meta.url), 'utf8')),
    );
    assert.notEqual(level.stations, base.stations);
    assert.notEqual(level.stations, generated[(offset + 1) % generated.length].stations);
  }
});

for (const index of [7, 8, 9, 10, 11, 12]) {
  const { level } = await api.loadCampaignLevel(index);
  const expectedStations = index >= 11 ? 12 : base.stations.length;
  const isOvernight = index === 10 || index === 12;

  test(`level ${index} is registered, connected, and covers every minute of its shift`, () => {
    assert.equal(level.id, `campaign-${String(index).padStart(2, '0')}`);
    assert.equal(level.stations.length, expectedStations);
    assert.ok(level.demandWindows.length >= 3);
    assert.equal(level.demandWindows[0].startMinute, level.startMinute);
    assert.equal(level.demandWindows.at(-1).endMinute, level.endMinute);
    if (isOvernight) {
      assert.ok(level.endMinute > 1440, `level ${index} should cross into Day 2`);
      assert.ok(level.demandWindows.some((w) => w.phaseKind === 'night_prep'));
      assert.ok(level.nightPrepTarget && level.nightPrepTarget.stationTargets.length >= 1);
    }
    level.demandWindows.forEach((window, n) => {
      if (n) assert.equal(window.startMinute, level.demandWindows[n - 1].endMinute);
      if (window.phaseKind === 'night_prep') {
        assert.equal(window.baseRate, 0);
      } else {
        assert.ok(window.baseRate > 0);
      }
      assert.ok(Math.abs(Object.values(window.originWeights).reduce((a, b) => a + b, 0) - 1) < 1e-8);
      assert.ok(Math.abs(Object.values(window.destinationWeights).reduce((a, b) => a + b, 0) - 1) < 1e-8);
      for (const from of level.stations) for (const to of level.stations) {
        if (from.id !== to.id) assert.ok(api.findShortestPath(level, from.id, to.id, window.startMinute));
      }
    });
    assert.equal(level.stations.reduce((sum, s) => sum + s.initialTrucks, 0), level.unit.truckCount);
    assert.equal(level.stations.reduce((sum, s) => sum + s.initialWorkers, 0), level.unit.workerCount);
  });

  for (const seed of BALANCE_SEEDS) {
    test(`level ${index}, seed ${seed}: public-API strategy reaches the stated challenge and outperforms no dispatch`, () => {
      const idle = runCampaignSimulation(api, level, seed, 'idle');
      const balanced = runCampaignSimulation(api, level, seed, 'balanced');
      assert.equal(balanced.endReason, 'closing', JSON.stringify(balanced));
      assert.ok(Math.abs(balanced.endMinute - level.endMinute) < 0.11);
      assert.ok(balanced.complaint < 25, JSON.stringify(balanced));
      assert.ok(balanced.relocated >= ADVANCED_GOALS[index], JSON.stringify(balanced));
      assert.ok(balanced.rides > idle.rides * 1.3, JSON.stringify({ balanced, idle }));
      assert.ok(balanced.abandoned < idle.abandoned * 0.25, JSON.stringify({ balanced, idle }));
      assert.ok(balanced.funds > level.bankruptcyLine);
      assert.ok(balanced.dispatches > 0);
      if (isOvernight) {
        assert.equal(idle.nightPrepMetAtDawn, false, `idle should miss night prep: ${JSON.stringify(idle)}`);
        assert.equal(balanced.nightPrepMetAtDawn, true, JSON.stringify(balanced));
        assert.ok(balanced.nightPrepSkips >= 1, JSON.stringify(balanced));
      }
    });
  }
}
