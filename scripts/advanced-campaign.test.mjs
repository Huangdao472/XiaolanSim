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

test('advanced generator is deterministic, isolated, and matches all shipped maps', async () => {
  assert.deepEqual(base, before);
  assert.deepEqual(generateAdvancedCampaign(base), generated);
  for (const [offset, level] of generated.entries()) {
    assert.deepEqual(level, JSON.parse(await readFile(new URL(`../src/content/maps/level-${offset + 7}.json`, import.meta.url), 'utf8')));
    assert.notEqual(level.stations, base.stations);
    assert.notEqual(level.stations, generated[(offset + 1) % 3].stations);
  }
});

for (const index of [7, 8, 9]) {
  const { level } = await api.loadCampaignLevel(index);
  test(`level ${index} is registered, connected, and covers every minute of its three stages`, () => {
    assert.equal(level.id, `campaign-0${index}`);
    assert.equal(level.stations.length, base.stations.length);
    assert.equal(level.demandWindows.length, 3);
    assert.equal(level.demandWindows[0].startMinute, level.startMinute);
    assert.equal(level.demandWindows.at(-1).endMinute, level.endMinute);
    level.demandWindows.forEach((window, n) => {
      if (n) assert.equal(window.startMinute, level.demandWindows[n - 1].endMinute);
      assert.ok(window.baseRate > 0);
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
      assert.equal(balanced.endReason, 'closing');
      assert.ok(Math.abs(balanced.endMinute - level.endMinute) < .11);
      assert.ok(balanced.complaint < 25, JSON.stringify(balanced));
      assert.ok(balanced.relocated >= ADVANCED_GOALS[index]);
      assert.ok(balanced.rides > idle.rides * 1.3);
      assert.ok(balanced.abandoned < idle.abandoned * .25);
      assert.ok(balanced.funds > level.bankruptcyLine);
      assert.ok(balanced.dispatches > 0);
      // Do not assert five stars: scoring samples final state and is not a
      // reliable measure of service quality throughout the shift.
    });
  }
}
