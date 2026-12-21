import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

// Optional prebundle permits the same tests in sandboxes that prohibit Node child-process pipes.
const bundle = process.env.ENGINE_TEST_BUNDLE ? { outputFiles: [{ text: await (await import('node:fs/promises')).readFile(process.env.ENGINE_TEST_BUNDLE, 'utf8') }] } : await build({ stdin: { contents: `
  export * from './src/content/loadLevel';
  export * from './src/sim/GameEngine';
  export * from './src/content/runSave';
  export * from './src/content/campaignProgress';
`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', write: false });
const { tutorialLevel, parseLevelConfig, GameEngine, saveRunSnapshot, loadRunSnapshot,
  loadCampaignProgress, saveCampaignProgress } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

function setup() {
  const level = structuredClone(tutorialLevel);
  level.disableMaintenance = false;
  level.demandWindows = [];
  for (const station of level.stations) {
    station.initialWaiting = 0;
    station.initialLowBattery = 0;
    station.initialUnavailable = 0;
    station.initialWorkers = station.id === 'library' ? 1 : 0;
  }
  level.unit.workerCount = 1;
  return new GameEngine(level, 42);
}
const total = e => e.getState().stations.reduce((n, s) => n + s.availableBikes + s.lowBatteryBikes + s.unavailableBikes, 0) +
  e.getState().units.reduce((n, u) => n + (u.task?.loadedCount ?? 0), 0);
function memoryStorage() {
  const values = new Map();
  return { values, getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)), removeItem: k => values.delete(k) };
}

test('truck retains partial/full unloading cargo, retries, and survives save restoration', () => {
  const engine = setup();
  const unit = engine.getUnit();
  const target = engine.getState().stations.find(s => s.id !== unit.stationId);
  engine.getStation(unit.stationId).availableBikes = 20;
  target.availableBikes = 0;
  assert.equal(engine.issueTruckDispatch(unit.stationId, target.id, 10).ok, true);
  engine.advanceGameMinutes(0.8);
  assert.equal(unit.task.loadedCount, 10);
  target.availableBikes = Math.min(engine.getConfig(target.id).capacity, engine.getState().level.unit.bikeLimit) - target.assignedWorkers - 3;
  const before = total(engine);
  engine.advanceGameMinutes(8);
  assert.equal(total(engine), before);
  assert.equal(unit.status, 'busy');
  assert.equal(unit.task.loadedCount, 7);
  const restored = setup();
  assert.equal(restored.restoreSnapshot(engine.toSnapshot()), true);
  restored.getStation(target.id).availableBikes -= 7;
  const retained = total(restored);
  restored.advanceGameMinutes(1);
  assert.equal(restored.getUnit().task, null);
  assert.equal(total(restored), retained);
});

test('worker cannot delete bikes at full stations or mutate inventory on unreachable paths', () => {
  for (const disconnected of [false, true]) {
    const engine = setup(), worker = engine.getWorker();
    const target = engine.getState().stations.find(s => s.id !== worker.stationId);
    target.availableBikes = Math.min(engine.getConfig(target.id).capacity, engine.getState().level.unit.bikeLimit) - target.assignedWorkers;
    if (disconnected) engine.getState().level.edges = [];
    const before = engine.toSnapshot();
    assert.equal(engine.issueWorkerTask(worker.id, target.id).ok, false);
    assert.deepEqual(engine.toSnapshot(), before);
    target.availableBikes -= 1;
    if (disconnected) {
      const beforePath = engine.toSnapshot();
      assert.equal(engine.issueWorkerTask(worker.id, target.id).ok, false);
      assert.deepEqual(engine.toSnapshot(), beforePath);
    } else {
      const bikes = total(engine);
      assert.equal(engine.issueWorkerTask(worker.id, target.id).ok, true);
      assert.equal(total(engine), bikes);
    }
  }
});

test('MAX_TRIPS backpressure preserves inventory and waiting queue', () => {
  const engine = setup(), state = engine.getState();
  const source = state.stations[0], to = state.stations[1].id;
  source.waitingQueue = [{ id: 100, destinationId: to, minutesWaiting: 0 }];
  source.waitingStudents = 1;
  state.trips = Array.from({ length: 300 }, (_, i) => ({ id: `cap-${i}`, fromId: source.id, toId: to, route: [], startedAt: state.gameMinute, arrivesAt: state.gameMinute + 100, batteryAtStart: 1 }));
  const bikes = source.availableBikes;
  engine.advanceGameMinutes(0.1);
  assert.equal(source.availableBikes, bikes);
  assert.equal(source.waitingStudents, 1);
  assert.equal(source.waitingQueue[0].id, 100);
});

test('ride duration consumes charge and accepted low-charge returns count as paid rides', () => {
  const engine = setup(), state = engine.getState();
  const target = state.stations.find(s => s.assignedWorkers === 0 && !state.units.some(u => u.stationId === s.id));
  target.availableBikes = 0;
  state.trips = [{ id: 'drained', fromId: state.stations[0].id, toId: target.id, route: [], startedAt: state.gameMinute - 4, arrivesAt: state.gameMinute, batteryAtStart: 0.27 }];
  engine.advanceGameMinutes(0.1);
  assert.equal(target.lowBatteryBikes, 1);
  assert.equal(state.ridesCompleted, 1);
  assert.equal(state.revenue, 1.5);
});

test('level imports reject missing/invalid engine and UI required fields without mutating input', () => {
  const cases = [
    l => delete l.tutorial, l => delete l.tutorial.goal, l => l.tutorial.steps = [1],
    l => delete l.startMinute, l => l.endMinute = l.startMinute, l => l.startingFunds = NaN,
    l => l.bankruptcyLine = Infinity, l => l.simulationStepMinutes = 0, l => l.complaintFailure = -1,
    l => l.coordinateSystem.width = Infinity, l => delete l.coordinateSystem.precision,
    l => delete l.stations[0].capacity, l => l.stations[0].initialAvailable = -1,
    l => l.stations[0].initialWaiting = 0.5, l => delete l.stations[0].kind,
    l => delete l.stations[0].shortName, l => delete l.unit.truckName, l => delete l.edges[0].arterial,
  ];
  for (const mutate of cases) {
    const level = structuredClone(tutorialLevel); mutate(level);
    const before = structuredClone(level);
    assert.throws(() => parseLevelConfig(level));
    assert.deepEqual(level, before);
  }
  assert.deepEqual(parseLevelConfig(tutorialLevel), tutorialLevel);
});

test('snapshot validation rejects malformed nested data atomically and valid snapshots remain deterministic', () => {
  const engine = setup(); engine.advanceGameMinutes(2);
  const before = engine.toSnapshot();
  const cases = [
    s => delete s.state.stations, s => s.state.stations[0].availableBikes = -1,
    s => s.state.stations[0].waitingStudents = 1, s => s.state.workers[0].stationId = 'missing',
    s => s.state.units[0].task = { kind: 'transfer' }, s => s.state.gameMinute = NaN,
    s => s.state.level.startingFunds += 1, s => s.demandAccumulators = [['unknown', 0]],
    s => s.maintenanceCooldowns = [['unknown', 0]], s => s.randomState = Infinity,
    s => s.waitingSequence = 0, s => s.state.issues = [{}], s => s.state.trips = [{}],
    s => s.state.voices = [{}], s => s.state.logs = [{}], s => s.state.tutorial = null,
  ];
  for (const mutate of cases) {
    const invalid = structuredClone(before); mutate(invalid);
    assert.equal(engine.restoreSnapshot(invalid), false);
    assert.deepEqual(engine.toSnapshot(), before);
  }
  assert.equal(engine.restoreSnapshot(null), false);
  const restored = setup();
  assert.equal(restored.restoreSnapshot(before), true);
  engine.advanceGameMinutes(10); restored.advanceGameMinutes(10);
  assert.deepEqual(restored.toSnapshot(), engine.toSnapshot());
  const active = new GameEngine(tutorialLevel, 91);
  active.advanceGameMinutes(18);
  const resumed = new GameEngine(tutorialLevel, 1);
  assert.equal(resumed.restoreSnapshot(active.toSnapshot()), true);
  active.advanceGameMinutes(5); resumed.advanceGameMinutes(5);
  assert.deepEqual(resumed.toSnapshot(), active.toSnapshot());
});

test('run saves validate embedded levels and nested snapshot fields and handle restricted storage', () => {
  const previous = globalThis.localStorage, storage = memoryStorage(); globalThis.localStorage = storage;
  try {
    const engine = setup(), level = engine.getState().level;
    assert.equal(saveRunSnapshot(level, engine.toSnapshot()), true);
    assert.ok(loadRunSnapshot(level));
    const key = [...storage.values.keys()][0], saved = JSON.parse(storage.getItem(key));
    saved.snapshot.state.stations[0].waitingQueue = null;
    storage.setItem(key, JSON.stringify(saved));
    assert.equal(loadRunSnapshot(level), null);
    assert.equal(storage.getItem(key), null);
    const bad = engine.toSnapshot(); bad.state.level.startingFunds++;
    assert.equal(saveRunSnapshot(level, bad), false);
    globalThis.localStorage = { getItem() { throw Error('denied'); }, setItem() { throw Error('quota'); }, removeItem() { throw Error('denied'); } };
    assert.equal(saveRunSnapshot(level, engine.toSnapshot()), false);
    assert.equal(loadRunSnapshot(level), null);
  } finally { globalThis.localStorage = previous; }
});

test('campaign progress sanitizes numbers, stars and storage failures with fresh fallback state', () => {
  const previous = globalThis.localStorage, storage = memoryStorage(); globalThis.localStorage = storage;
  try {
    const key = 'xiaolan-campaign-progress-v2';
    for (const unlocked of [null, 'bad', 'Infinity', {}, []]) {
      storage.setItem(key, JSON.stringify({ unlocked, stars: { 1: 5, 2: -1, 3: 2.5, 4: '3', 7: 4, 9: 5, 10: 5, '01': 2 } }));
      assert.deepEqual(loadCampaignProgress(), { unlocked: 1, stars: { 1: 5, 7: 4, 9: 5 } });
    }
    assert.equal(saveCampaignProgress({ unlocked: 9, stars: { 1: 5, 7: 4, 8: 3, 9: 5, 10: 5 } }), true);
    assert.deepEqual(loadCampaignProgress(), { unlocked: 9, stars: { 1: 5, 7: 4, 8: 3, 9: 5 } });
    assert.equal(saveCampaignProgress({ unlocked: 99, stars: { 9: 5 } }), true);
    assert.deepEqual(loadCampaignProgress(), { unlocked: 9, stars: { 9: 5 } });
    assert.equal(saveCampaignProgress({ unlocked: NaN, stars: { 1: Infinity, 2: 4 } }), true);
    assert.deepEqual(loadCampaignProgress(), { unlocked: 1, stars: { 2: 4 } });
    globalThis.localStorage = { getItem() { throw Error(); }, setItem() { throw Error(); } };
    const first = loadCampaignProgress(); first.stars[1] = 5;
    assert.deepEqual(loadCampaignProgress(), { unlocked: 1, stars: {} });
    assert.equal(saveCampaignProgress(first), false);
  } finally { globalThis.localStorage = previous; }
});
