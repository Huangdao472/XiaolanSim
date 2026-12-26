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
const { tutorialLevel, campaignLevels, parseLevelConfig, GameEngine, saveRunSnapshot, loadRunSnapshot,
  levelFingerprint, loadCampaignProgress, saveCampaignProgress, isPeakMinute, formatShiftRange, formatDayTime,
  buildEndlessLevelConfig, checkEndlessMapReadiness, quoteEndlessUpgrades, loadEndlessRecords, recordEndlessRunResult,
  endlessMapPresets, endlessPresetById, buildWorkshopEndlessLevel, workshopEndlessMapId, officialWorkshopMaps,
  testResolveDemandWeights, AutoOperator, buildEndlessCloudEnvelope, resolveEndlessSaveConflict,
  LocalOnlyEndlessSyncProvider, registerEndlessSyncProvider, getEndlessSyncProvider,
  syncEndlessRunToCloud } = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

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
      storage.setItem(key, JSON.stringify({ unlocked, stars: { 1: 5, 2: -1, 3: 2.5, 4: '3', 7: 4, 9: 5, 12: 5, 13: 5, '01': 2 } }));
      assert.deepEqual(loadCampaignProgress(), { unlocked: 1, stars: { 1: 5, 7: 4, 9: 5, 12: 5 } });
    }
    assert.equal(saveCampaignProgress({ unlocked: 12, stars: { 1: 5, 7: 4, 8: 3, 12: 5, 13: 5 } }), true);
    assert.deepEqual(loadCampaignProgress(), { unlocked: 12, stars: { 1: 5, 7: 4, 8: 3, 12: 5 } });
    assert.equal(saveCampaignProgress({ unlocked: 99, stars: { 12: 5 } }), true);
    assert.deepEqual(loadCampaignProgress(), { unlocked: 12, stars: { 12: 5 } });
    assert.equal(saveCampaignProgress({ unlocked: NaN, stars: { 1: Infinity, 2: 4 } }), true);
    assert.deepEqual(loadCampaignProgress(), { unlocked: 1, stars: { 2: 4 } });
    globalThis.localStorage = { getItem() { throw Error(); }, setItem() { throw Error(); } };
    const first = loadCampaignProgress(); first.stars[1] = 5;
    assert.deepEqual(loadCampaignProgress(), { unlocked: 1, stars: {} });
    assert.equal(saveCampaignProgress(first), false);
  } finally { globalThis.localStorage = previous; }
});

test('cross-day time formatting, peak minute wrap-around, and night-prep fast-forward work deterministically', () => {
  assert.equal(isPeakMinute(480), true);
  assert.equal(isPeakMinute(480 + 1440), true);
  assert.equal(isPeakMinute(480 + 2880), true);
  assert.equal(isPeakMinute(1500), false);
  assert.equal(formatShiftRange(1080, 2190), '18:00 — 次日 12:30');
  assert.equal(formatDayTime(1890, 1080), '次日 07:30');
  assert.equal(formatDayTime(360 + 1440, 360, true), '第2天 06:00');

  const overnightLevel = campaignLevels[9].level; // 2-4 守夜布阵
  assert.equal(overnightLevel.id, 'campaign-10');
  const engine = new GameEngine(overnightLevel, 42);
  engine.jumpTo(1355);
  engine.setPaused(false);
  assert.equal(engine.isInNightPrep(), true);
  const progressBefore = engine.getNightPrepProgress();
  assert.ok(progressBefore && progressBefore.wakeMinute === 1830);
  const beforeTotal = total(engine);
  const voicesBefore = engine.getState().voices.length;
  const skip = engine.fastForwardNightPrep();
  assert.equal(skip.ok, true);
  assert.equal(Math.round(skip.toMinute), 1830);
  assert.equal(engine.isInNightPrep(), false);
  assert.equal(total(engine), beforeTotal);
  assert.equal(engine.getState().voices.length, voicesBefore);
});

test('endless mode foundation supports multi-day rollover, daily wage reset, dynamic fleet upgrades, snapshots, and records', () => {
  const endlessLevel = parseLevelConfig(buildEndlessLevelConfig(campaignLevels[5].level));
  const engine = new GameEngine(endlessLevel, 77, { endless: true });
  const state = engine.getState();
  assert.ok(state.endless?.enabled);
  assert.equal(state.endless.day, 1);
  assert.equal(state.endless.currentModifier.id, 'normal');

  // Issue a truck dispatch on Day 1 so daily wage is charged
  const unit0 = state.units[0];
  const target = state.stations.find((s) => s.id !== unit0.stationId && s.availableBikes < 40) ?? state.stations[1];
  engine.getStation(unit0.stationId).availableBikes = 20;
  assert.equal(engine.issueTruckDispatch(unit0.stationId, target.id, 6, unit0.id).ok, true);
  assert.equal(unit0.wageCharged, true);

  // Test dynamic fleet expansion + capacity upgrade
  state.funds = 20000;
  const quotes = quoteEndlessUpgrades(endlessLevel, state.endless, state.units.length, state.workers.length, state.funds);
  assert.equal(quotes.length, 3);
  assert.equal(quotes.every((q) => q.available), true);
  assert.equal(engine.addTruckAtStation('tinghai', quotes[0].cost).ok, true);
  assert.equal(engine.addWorkerAtStation('clinic', quotes[1].cost).ok, true);
  assert.equal(engine.upgradeTruckCapacity(4, quotes[2].cost).ok, true);
  assert.equal(state.units.length, endlessLevel.unit.truckCount + 1);
  assert.equal(state.workers.length, endlessLevel.unit.workerCount + 1);
  assert.equal(state.units[0].capacity, endlessLevel.unit.truckCapacity + 4);

  // Snapshot round-trip preserves endless state and expanded fleet
  const snap = engine.toSnapshot();
  const restored = new GameEngine(endlessLevel, 1, { endless: true });
  assert.equal(restored.restoreSnapshot(snap), true);
  assert.deepEqual(restored.toSnapshot(), snap);

  // Advance across full 24 hours past Day 2 dawn (06:00) without ending on closing
  state.complaintFailure = 1e9;
  state.level.complaintFailure = 1e9;
  engine.advanceGameMinutes(1445);
  assert.equal(state.status, 'playing');
  assert.equal(state.endless.day, 2);
  assert.equal(state.endless.history.length, 1);
  assert.equal(state.units.every((u) => u.wageCharged === false), true);
  assert.ok(state.endless.demandMultiplier > 1);

  // Endless records persistence
  const previous = globalThis.localStorage, storage = memoryStorage(); globalThis.localStorage = storage;
  try {
    assert.equal(loadEndlessRecords().bestDaysOverall, 0);
    const savedRec = recordEndlessRunResult({
      mapId: endlessLevel.id,
      mapName: endlessLevel.name,
      daysSurvived: 5,
      ridesCompleted: 2400,
      score: 88500,
    });
    assert.equal(savedRec.bestDaysOverall, 5);
    assert.equal(savedRec.totalRuns, 1);
    assert.equal(loadEndlessRecords().byMap[endlessLevel.id].bestRides, 2400);
  } finally {
    globalThis.localStorage = previous;
  }
});

test('endless presets validate cleanly and AutoOperator runs hands-free across multiple endless days without violating inventory', () => {
  assert.equal(endlessMapPresets.length, 3);
  for (const preset of endlessMapPresets) {
    const parsed = parseLevelConfig(preset.level);
    assert.ok(parsed.demandWindows.some((w) => w.phaseKind === 'night_prep'));
    assert.ok(parsed.nightPrepTarget && parsed.nightPrepTarget.stationTargets.length >= 1);
  }

  const classic = endlessMapPresets[0].level;
  const engine = new GameEngine(classic, 42, { endless: true });
  const operator = new AutoOperator({ intervalMinutes: 2.5, autoSkipNightPrep: true });

  // Run hands-free across Day 1 -> Night Prep (auto-skip) -> Day 2
  for (let step = 0; step < 500 && engine.getState().status === 'playing' && engine.getState().endless.day < 2; step++) {
    operator.tick(engine);
    engine.advanceGameMinutes(3);
  }
  const state = engine.getState();
  const stats = operator.getStats();
  assert.equal(state.status, 'playing', JSON.stringify({ endReason: state.endReason, complaint: state.complaint, funds: state.funds }));
  assert.ok(state.endless.day >= 2, `expected AutoOperator to reach Day 2, got Day ${state.endless.day}`);
  assert.ok(stats.dispatches > 20, JSON.stringify(stats));
  assert.ok(stats.nightSkips >= 1, JSON.stringify(stats));
  assert.ok(state.ridesCompleted > 400);
});

test('endless multi-device sync interface builds envelopes, resolves conflicts deterministically, and supports pluggable providers', async () => {
  const previous = globalThis.localStorage, storage = memoryStorage(); globalThis.localStorage = storage;
  const originalProvider = getEndlessSyncProvider();
  try {
    const classic = endlessMapPresets[0].level;
    const engine = new GameEngine(classic, 99, { endless: true });
    engine.advanceGameMinutes(120);
    const localEnv = buildEndlessCloudEnvelope({ level: classic, snapshot: engine.toSnapshot(), revision: 3 });
    assert.equal(localEnv.schemaVersion, 1);
    assert.equal(localEnv.mapId, classic.id);
    assert.equal(localEnv.revision, 3);

    // Default local-only provider stays disabled and non-blocking
    const disabledRes = await syncEndlessRunToCloud({ level: classic, snapshot: engine.toSnapshot() });
    assert.equal(disabledRes.status, 'disabled');

    // Deterministic conflict resolution prefers higher day, then later minute, then higher revision
    const remoteNewerDay = structuredClone(localEnv);
    remoteNewerDay.summary.day = 2;
    assert.equal(resolveEndlessSaveConflict(localEnv, remoteNewerDay).winner, 'remote');

    const remoteOlderMin = structuredClone(localEnv);
    remoteOlderMin.summary.gameMinute = localEnv.summary.gameMinute - 30;
    assert.equal(resolveEndlessSaveConflict(localEnv, remoteOlderMin).winner, 'local');

    // Pluggable cloud sync provider registration works end-to-end
    const pushed = [];
    registerEndlessSyncProvider({
      name: 'mock-cloud',
      isAvailable: () => true,
      getSyncKey: () => 'sync-test-user',
      async push(env) { pushed.push(env); return { status: 'pushed', envelope: env }; },
      async pull() { return pushed.at(-1) ?? null; },
      async listSlots() { return pushed; },
      async remove() { return true; },
    });
    const pushedRes = await syncEndlessRunToCloud({ level: classic, snapshot: engine.toSnapshot() });
    assert.equal(pushedRes.status, 'pushed');
    assert.equal(pushed.length, 1);
    assert.equal(pushed[0].syncId, 'sync-test-user');
  } finally {
    registerEndlessSyncProvider(originalProvider instanceof LocalOnlyEndlessSyncProvider ? originalProvider : new LocalOnlyEndlessSyncProvider());
    globalThis.localStorage = previous;
  }
});

test('workshop endless compatibility adapts single-kind, no-dormitory, zero-fleet, small-capacity, and disconnected maps safely', () => {
  // 1. Minimal 2-station single-kind Workshop map (0 trucks, 0 workers, tiny capacity, 0 population, low funds)
  const miniSingleKind = parseLevelConfig({
    schemaVersion: 1,
    id: 'mini-workshop',
    name: '迷你双站工坊图',
    subtitle: '测试',
    description: '只有两个教学楼的小地图',
    coordinateSystem: { width: 1200, height: 720, precision: 2 },
    startMinute: 420,
    endMinute: 900,
    startingFunds: 200,
    bankruptcyLine: -500,
    simulationStepMinutes: 0.5,
    complaintFailure: 80,
    tutorial: { eyebrow: '工坊', title: '迷你图', description: '测试', goal: '平稳运营', steps: [] },
    unit: {
      truckName: '调度车',
      truckStartStationId: 'a',
      truckCount: 0,
      workerCount: 0,
      truckCapacity: 10,
      bikeLimit: 12,
      truckWage: 300,
    },
    stations: [
      { id: 'a', name: '东教楼', shortName: '东教', kind: 'teaching', capacity: 12, population: 0, position: { x: 260, y: 360 }, initialAvailable: 0, initialLowBattery: 0, initialUnavailable: 0, initialWaiting: 0, initialTrucks: 0, initialWorkers: 0 },
      { id: 'b', name: '西教楼', shortName: '西教', kind: 'teaching', capacity: 12, population: 0, position: { x: 940, y: 360 }, initialAvailable: 0, initialLowBattery: 0, initialUnavailable: 0, initialWaiting: 0, initialTrucks: 0, initialWorkers: 0 },
    ],
    edges: [
      { id: 'e-ab', from: 'a', to: 'b', points: [{ x: 260, y: 360 }, { x: 940, y: 360 }], minutes: 2.5, peakCongestion: 1.2, arterial: true },
    ],
    demandWindows: [
      { id: 'w1', label: '常规', startMinute: 420, endMinute: 900, baseRate: 1.2, originWeights: { a: 0.5, b: 0.5 }, destinationWeights: { a: 0.5, b: 0.5 } },
    ],
  });

  assert.equal(checkEndlessMapReadiness(miniSingleKind), null);
  const adaptedMini = parseLevelConfig(buildEndlessLevelConfig(miniSingleKind));
  assert.equal(adaptedMini.id, 'endless-mini-workshop');
  assert.equal(buildEndlessLevelConfig(adaptedMini).id, 'endless-mini-workshop'); // no double prefix
  assert.ok(adaptedMini.unit.truckCount >= 1);
  assert.ok(adaptedMini.unit.workerCount >= 1);
  assert.ok(adaptedMini.startingFunds >= adaptedMini.bankruptcyLine + 2400);
  // Every daytime window resolves non-empty origin & destination weights
  for (const win of adaptedMini.demandWindows.filter((w) => w.baseRate > 0)) {
    const resolved = testResolveDemandWeights(adaptedMini, win);
    assert.ok(Object.keys(resolved.originWeights).length >= 1, `window ${win.id} origins`);
    assert.ok(Object.keys(resolved.destinationWeights).length >= 1, `window ${win.id} destinations`);
  }
  // Night prep targets are strictly below each station's capacity and achievable within map bike pool
  assert.ok(adaptedMini.nightPrepTarget && adaptedMini.nightPrepTarget.stationTargets.length >= 1);
  for (const target of adaptedMini.nightPrepTarget.stationTargets) {
    const st = adaptedMini.stations.find((s) => s.id === target.stationId);
    assert.ok(st && target.minAvailable < st.capacity, JSON.stringify({ target, cap: st?.capacity }));
  }

  const miniEngine = new GameEngine(adaptedMini, 17, { endless: true });
  const miniAuto = new AutoOperator({ intervalMinutes: 2.5, autoSkipNightPrep: true });
  for (let i = 0; i < 160 && miniEngine.getState().status === 'playing'; i++) {
    miniAuto.tick(miniEngine);
    miniEngine.advanceGameMinutes(3);
  }
  assert.ok(miniEngine.getState().ridesCompleted > 20, `mini map rides=${miniEngine.getState().ridesCompleted}`);

  // 2. No-dormitory mixed map (study + life only, 4 stations) reaches Day 2 cleanly with AutoOperator
  const noDormMap = structuredClone(miniSingleKind);
  noDormMap.id = 'study-life-campus';
  noDormMap.name = '自习生活工坊图';
  noDormMap.unit.truckCount = 2;
  noDormMap.unit.workerCount = 1;
  noDormMap.unit.bikeLimit = 40;
  noDormMap.stations = [
    { id: 's1', name: '主图书馆', shortName: '主图', kind: 'study', capacity: 40, population: 40, position: { x: 200, y: 200 }, initialAvailable: 20, initialLowBattery: 0, initialUnavailable: 0, initialWaiting: 0, initialTrucks: 1, initialWorkers: 1 },
    { id: 's2', name: '研习楼', shortName: '研习', kind: 'study', capacity: 36, population: 36, position: { x: 900, y: 200 }, initialAvailable: 18, initialLowBattery: 0, initialUnavailable: 0, initialWaiting: 0, initialTrucks: 0, initialWorkers: 0 },
    { id: 'l1', name: '中心食堂', shortName: '食堂', kind: 'life', capacity: 40, population: 40, position: { x: 200, y: 560 }, initialAvailable: 20, initialLowBattery: 0, initialUnavailable: 0, initialWaiting: 0, initialTrucks: 1, initialWorkers: 0 },
    { id: 'l2', name: '南大门', shortName: '南门', kind: 'life', capacity: 36, population: 36, position: { x: 900, y: 560 }, initialAvailable: 18, initialLowBattery: 0, initialUnavailable: 0, initialWaiting: 0, initialTrucks: 0, initialWorkers: 0 },
  ];
  noDormMap.unit.truckStartStationId = 's1';
  noDormMap.edges = [
    { id: 'e1', from: 's1', to: 's2', points: [{ x: 200, y: 200 }, { x: 900, y: 200 }], minutes: 2.4, peakCongestion: 1.2, arterial: true },
    { id: 'e2', from: 's2', to: 'l2', points: [{ x: 900, y: 200 }, { x: 900, y: 560 }], minutes: 2.2, peakCongestion: 1.2, arterial: true },
    { id: 'e3', from: 'l2', to: 'l1', points: [{ x: 900, y: 560 }, { x: 200, y: 560 }], minutes: 2.4, peakCongestion: 1.2, arterial: true },
    { id: 'e4', from: 'l1', to: 's1', points: [{ x: 200, y: 560 }, { x: 200, y: 200 }], minutes: 2.2, peakCongestion: 1.2, arterial: true },
  ];
  const adaptedNoDorm = parseLevelConfig(buildEndlessLevelConfig(noDormMap));
  const noDormEngine = new GameEngine(adaptedNoDorm, 33, { endless: true });
  const noDormAuto = new AutoOperator({ intervalMinutes: 2.5, autoSkipNightPrep: true });
  for (let i = 0; i < 500 && noDormEngine.getState().status === 'playing' && noDormEngine.getState().endless.day < 2; i++) {
    noDormAuto.tick(noDormEngine);
    noDormEngine.advanceGameMinutes(3);
  }
  assert.equal(noDormEngine.getState().status, 'playing');
  assert.ok(noDormEngine.getState().endless.day >= 2, `no-dorm map reached Day ${noDormEngine.getState().endless.day}`);

  // 3. Disconnected map is caught cleanly by readiness check
  const broken = structuredClone(noDormMap);
  broken.edges = broken.edges.filter((e) => e.from !== 'l2' && e.to !== 'l2');
  const err = checkEndlessMapReadiness(broken);
  assert.ok(err && err.includes('路网未连通'));

  // 4. Unified canonical ID & fingerprint sharing between Workshop & Endless Lobby
  const officialWs = officialWorkshopMaps[0];
  const wsEndlessOfficial = buildWorkshopEndlessLevel(officialWs);
  const presetWestCoast = endlessPresetById('endless-west-coast').level;
  assert.equal(workshopEndlessMapId(officialWs.id), 'endless-west-coast');
  assert.equal(wsEndlessOfficial.id, presetWestCoast.id);
  assert.equal(levelFingerprint(wsEndlessOfficial), levelFingerprint(presetWestCoast));

  const communityWs = {
    id: 'comm-88',
    source: 'community',
    creator: { id: 'c1', name: '测试作者' },
    level: noDormMap,
  };
  const wsEndlessCommunity = buildWorkshopEndlessLevel(communityWs);
  assert.equal(workshopEndlessMapId('comm-88'), 'endless-ws-comm-88');
  assert.equal(wsEndlessCommunity.id, 'endless-ws-comm-88');
  assert.equal(wsEndlessCommunity.name, '自习生活工坊图');
});
