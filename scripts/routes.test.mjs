import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

// Bundle the actual app modules in memory, including the preset JSON.
const bundle = process.env.ROUTES_TEST_BUNDLE
  ? { outputFiles: [{ text: await (await import('node:fs/promises')).readFile(process.env.ROUTES_TEST_BUNDLE, 'utf8') }] }
  : await build({
  stdin: {
    contents: `
      export * from './src/content/loadLevel';
      export * from './src/sim/pathfinding';
      export * from './src/sim/GameEngine';
      export * from './src/content/campaign';
      export {
        resolveOriginWeights as testResolveOriginWeights,
        resolveDestinationKindWeights as testResolveDestinationKindWeights,
        defaultFlowConfig as testDefaultFlowConfig,
      } from './src/sim/personFlow';
      export * from './src/content/runSave';
      export * from './src/editor/mapEdits';
      export * from './src/render/MapRenderer';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "node",
  format: "esm",
  write: false,
});
const { tutorialLevel, parseLevelConfig, findShortestPath, pointAlongPath, pointAlongPathRightOffset, pointAlongTimedPath, pointAlongTimedPathRightOffset, GameEngine, campaignLevels,
  moveStationWithRoads, insertEdgeControlPoint, MapRenderer, saveRunSnapshot, loadRunSnapshot, clearRunSnapshot,
  recommendStationRefill, recommendStationClear, resolveUnlockedTools,
  testResolveOriginWeights, testResolveDestinationKindWeights, testDefaultFlowConfig } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`,
);

function freezeDeep(value) {
  for (const child of Object.values(value)) {
    if (child && typeof child === "object") freezeDeep(child);
  }
  return Object.freeze(value);
}

function expectedPoints(level, path) {
  const points = [];
  for (let index = 0; index < path.edgeIds.length; index++) {
    const edge = level.edges.find((item) => item.id === path.edgeIds[index]);
    const segment = structuredClone(edge.points);
    if (edge.from !== path.stationIds[index]) segment.reverse();
    if (points.length && JSON.stringify(points.at(-1)) === JSON.stringify(segment[0])) segment.shift();
    points.push(...segment);
  }
  return points;
}

function checkPath(level, from, to, minute = 390) {
  const path = findShortestPath(level, from, to, minute);
  assert.ok(path, `${from} -> ${to} must be reachable`);
  assert.deepEqual(path.points[0], level.stations.find((s) => s.id === from).position);
  assert.deepEqual(path.points.at(-1), level.stations.find((s) => s.id === to).position);
  if (from !== to) assert.deepEqual(path.points, expectedPoints(level, path));
  return path;
}

function customChain() {
  const level = structuredClone(tutorialLevel);
  level.id = "custom-chain";
  level.stations = level.stations.slice(0, 4);
  level.unit.truckStartStationId = level.stations[0].id;
  for (const station of level.stations) {
    station.initialTrucks = station.id === level.stations[0].id ? 1 : 0;
    station.initialWorkers = station.id === level.stations[0].id ? 1 : 0;
  }
  level.unit.truckCount = 1;
  level.unit.workerCount = 1;
  level.edges = level.stations.slice(1).map((to, i) => {
    const from = level.stations[i];
    return {
      id: `custom-edge-${i}`, from: from.id, to: to.id,
      points: [from.position, { x: from.position.x + 20, y: to.position.y + 30 }, to.position],
      minutes: 1, arterial: true, peakCongestion: 1.5,
    };
  });
  level.demandWindows = [{
    id: "custom-demand", label: "验证", startMinute: 390, endMinute: 1410, baseRate: 1,
    originWeights: { tinghai: 1 }, destinationWeights: { canteen: 1 },
  }];
  return parseLevelConfig(level);
}

test("all preset station pairs retain every bend across repeated peak/off-peak searches", () => {
  const level = freezeDeep(structuredClone(tutorialLevel));
  const original = JSON.stringify(level);
  for (let repeat = 0; repeat < 100; repeat++) {
    for (const from of level.stations) {
      for (const to of level.stations) checkPath(level, from.id, to.id, repeat % 2 ? 480 : 390);
    }
  }
  assert.equal(JSON.stringify(level), original);
});

test("returned geometry is isolated from map points and other routes in both directions", () => {
  for (const [from, to] of [["tinghai", "eastgate"], ["eastgate", "tinghai"], ["teaching", "teaching"]]) {
    const level = structuredClone(tutorialLevel);
    const original = JSON.stringify(level);
    const first = checkPath(level, from, to);
    const second = checkPath(level, from, to);
    first.points[0].x = -100;
    first.points.pop();
    assert.equal(JSON.stringify(level), original);
    assert.deepEqual(second, findShortestPath(level, from, to, 390));
  }
});

test("custom multi-edge chain remains usable in both directions after repeated searches", () => {
  const level = freezeDeep(customChain());
  for (let i = 0; i < 100; i++) {
    for (const from of level.stations) {
      for (const to of level.stations) checkPath(level, from.id, to.id);
    }
  }
  const path = checkPath(level, "tinghai", "canteen");
  assert.equal(path.points.length, 7);
  assert.equal(path.minutes, 3);
  assert.equal(checkPath(level, "tinghai", "canteen", 480).minutes, 4.5);
});

test("parallel edges choose the fastest road with its matching geometry", () => {
  const level = customChain();
  const fast = { ...structuredClone(level.edges[0]), id: "fast", minutes: 0.5 };
  fast.points[1].y += 10;
  level.edges.push(fast);
  for (const [from, to] of [["tinghai", "canteen"], ["canteen", "tinghai"]]) {
    const path = checkPath(level, from, to);
    assert.ok(path.edgeIds.includes("fast"));
    assert.equal(path.minutes, 2.5);
  }
});

test("timed route interpolation reaches each station at its own edge arrival time", () => {
  const level = customChain();
  level.edges[0].minutes = 1;
  level.edges[1].minutes = 3;
  const path = findShortestPath(level, level.stations[0].id, level.stations[2].id, 390);
  assert.ok(path);
  assert.deepEqual(path.segments.map((segment) => segment.minutes), [1, 3]);
  assert.deepEqual(pointAlongTimedPath(path.segments, 1), level.stations[1].position);
  const halfwaySecondEdge = pointAlongTimedPath(path.segments, 2);
  assert.ok(halfwaySecondEdge);
  assert.notDeepEqual(halfwaySecondEdge, level.stations[1].position);
  assert.deepEqual(pointAlongTimedPath(path.segments, 4), level.stations[2].position);
});

test("road editing inserts a bend at the nearest clicked segment", () => {
  const level = customChain();
  const edge = level.edges[0];
  const inserted = insertEdgeControlPoint(level, edge.id, {
    x: (edge.points[0].x + edge.points[1].x) / 2,
    y: (edge.points[0].y + edge.points[1].y) / 2 + 12,
  });
  assert.equal(inserted.edges[0].points.length, edge.points.length + 1);
  assert.deepEqual(inserted.edges[0].points[1], {
    x: (edge.points[0].x + edge.points[1].x) / 2,
    y: (edge.points[0].y + edge.points[1].y) / 2 + 12,
  });
});

test("unknown and genuinely disconnected stations return no route", () => {
  const level = customChain();
  level.edges.pop();
  assert.equal(findShortestPath(level, "tinghai", "canteen", 390), null);
  assert.equal(findShortestPath(level, "unknown", "teaching", 390), null);
  assert.equal(findShortestPath(level, "unknown", "unknown", 390), null);
});

test("truck and riding dots follow the custom chain, then export/reimport/restart preserve it", () => {
  const level = freezeDeep(customChain());
  const original = JSON.stringify(level);
  for (let run = 0; run < 3; run++) {
    const engine = new GameEngine(level, 42);
    const state = engine.getState();
    assert.notEqual(state.level, level);
    const path = checkPath(state.level, "tinghai", "canteen");
    assert.equal(engine.issueEmptyMove("canteen").ok, true);
    assert.deepEqual(state.units[0].task.route, path.points);
    assert.deepEqual(pointAlongPath(state.units[0].task.route, 0), level.stations[0].position);
    assert.deepEqual(pointAlongPath(state.units[0].task.route, 1), level.stations[3].position);
    engine.advanceGameMinutes(0.2);
    assert.ok(state.trips.length > 0);
    for (const trip of state.trips) {
      assert.deepEqual(trip.route, checkPath(state.level, trip.fromId, trip.toId).points);
    }
    engine.advanceGameMinutes(4);
    assert.equal(state.units[0].stationId, "canteen");
    assert.equal(engine.issueTruckDispatch("canteen", "tinghai", 1).ok, true);
    assert.deepEqual(state.units[0].task.route, checkPath(state.level, "canteen", "tinghai").points);
    engine.advanceGameMinutes(8);
    assert.equal(state.units[0].stationId, "tinghai");
    assert.equal(state.units[0].task, null);
    assert.deepEqual(parseLevelConfig(JSON.parse(JSON.stringify(state.level))), level);
    assert.equal(JSON.stringify(level), original);
  }
});

test("long preset simulations keep geometry and exported maps intact across new games", () => {
  const level = structuredClone(tutorialLevel);
  level.complaintFailure = 1e9;
  level.startingFunds = 1e9;
  level.endMinute = 1410;
  const original = JSON.stringify(level);
  for (let run = 0; run < 3; run++) {
    const engine = new GameEngine(level, 123 + run);
    engine.advanceGameMinutes(900);
    const state = engine.getState();
    assert.ok(state.gameMinute >= 1289);
    assert.ok(state.ridesCompleted > 0);
    assert.equal(JSON.stringify(state.level), original);
    assert.deepEqual(parseLevelConfig(JSON.parse(JSON.stringify(state.level))), level);
    for (const from of level.stations) {
      for (const to of level.stations) checkPath(state.level, from.id, to.id);
    }
  }
});

test("moving a station through editor operations keeps incoming/outgoing road endpoints attached", () => {
  const level = freezeDeep(structuredClone(tutorialLevel));
  const position = { x: 600, y: 250 };
  const moved = moveStationWithRoads(level, "teaching", position);
  for (const edge of moved.edges) {
    const original = level.edges.find((item) => item.id === edge.id);
    if (edge.from === "teaching") assert.deepEqual(edge.points[0], position);
    if (edge.to === "teaching") assert.deepEqual(edge.points.at(-1), position);
    assert.deepEqual(edge.points.slice(1, -1), original.points.slice(1, -1));
  }
  checkPath(moved, "tinghai", "library");
  assert.deepEqual(parseLevelConfig(JSON.parse(JSON.stringify(moved))), moved);
});

test("expanded canvas dimensions survive editing, validation and simulation", () => {
  const level = structuredClone(tutorialLevel);
  level.coordinateSystem = { ...level.coordinateSystem, width: 2400, height: 1440 };
  const moved = moveStationWithRoads(level, "teaching", { x: 1800, y: 860 });
  const parsed = parseLevelConfig(moved);
  assert.equal(parsed.coordinateSystem.width, 2400);
  assert.equal(parsed.coordinateSystem.height, 1440);
  assert.deepEqual(
    parsed.stations.find((station) => station.id === "teaching")?.position,
    { x: 1800, y: 860 },
  );
  const engine = new GameEngine(parsed, 93);
  assert.deepEqual(engine.getState().level.coordinateSystem, parsed.coordinateSystem);
  checkPath(engine.getState().level, "tinghai", "teaching");
});

test("import rejects duplicate/missing edge IDs, invalid geometry and impassable costs", () => {
  const cases = [
    [(level) => { level.edges[1].id = level.edges[0].id; }, /边 id 重复/],
    [(level) => { delete level.edges[0].id; }, /边缺少 id/],
    [(level) => { level.edges[0].points = []; }, /至少需要 2 个折点/],
    [(level) => { level.edges[0].points[0].x = NaN; }, /折点坐标/],
    [(level) => { level.edges[0].points[1] = null; }, /折点坐标/],
    [(level) => { level.edges[0].from = "missing"; }, /起点不存在/],
    ...[0, -1, NaN, Infinity, undefined].map((value) => [
      (level) => { level.edges[0].minutes = value; }, /通行分钟/,
    ]),
    ...[0, NaN, Infinity, undefined].map((value) => [
      (level) => { level.edges[0].peakCongestion = value; }, /高峰倍率/,
    ]),
  ];
  for (const [mutate, message] of cases) {
    const level = structuredClone(tutorialLevel);
    mutate(level);
    assert.throws(() => parseLevelConfig(level), message);
  }
});

test("legacy normalized-coordinate imports still retain all route bends", () => {
  const level = structuredClone(tutorialLevel);
  delete level.coordinateSystem;
  const legacyWidth = 1200;
  const legacyHeight = 720;
  for (const station of level.stations) {
    station.position.x /= tutorialLevel.coordinateSystem.width;
    station.position.y /= tutorialLevel.coordinateSystem.height;
  }
  for (const edge of level.edges) {
    for (const point of edge.points) {
      point.x = point.x / tutorialLevel.coordinateSystem.width;
      point.y = point.y / tutorialLevel.coordinateSystem.height;
    }
  }
  delete level.decorations;
  const migrated = parseLevelConfig(level);
  const expected = structuredClone(tutorialLevel);
  expected.stations.forEach((station) => {
    station.position.x = Number((station.position.x / tutorialLevel.coordinateSystem.width * legacyWidth).toFixed(2));
    station.position.y = Number((station.position.y / tutorialLevel.coordinateSystem.height * legacyHeight).toFixed(2));
  });
  expected.edges.forEach((edge) => edge.points.forEach((point) => {
    point.x = Number((point.x / tutorialLevel.coordinateSystem.width * legacyWidth).toFixed(2));
    point.y = Number((point.y / tutorialLevel.coordinateSystem.height * legacyHeight).toFixed(2));
  }));
  assert.deepEqual(migrated.edges, expected.edges);
  checkPath(migrated, "tinghai", "eastgate");
});

test("legacy editor exports receive safe fleet and bike-limit defaults", () => {
  const level = structuredClone(tutorialLevel);
  delete level.unit.truckCount;
  delete level.unit.workerCount;
  delete level.unit.bikeLimit;
  for (const station of level.stations) delete station.initialWorkers;
  const migrated = parseLevelConfig(level);
  assert.equal(migrated.unit.truckCount, 1);
  assert.equal(migrated.unit.workerCount, 1);
  assert.equal(
    migrated.unit.bikeLimit,
    Math.max(...migrated.stations.map((station) => station.capacity)),
  );
  assert.equal(new GameEngine(migrated, 1).getState().units.length, 1);
});

test("global station bike limit caps initial inventory, returns and debug refills", () => {
  const level = structuredClone(tutorialLevel);
  level.unit.bikeLimit = 20;
  level.stations[0].capacity = 90;
  level.stations[0].initialAvailable = 70;
  level.stations[0].initialLowBattery = 10;
  const engine = new GameEngine(parseLevelConfig(level), 3);
  const station = engine.getStation("tinghai");
  assert.equal(station.availableBikes, 20);
  assert.equal(station.lowBatteryBikes, 0);
  engine.addBikes("tinghai", 50);
  assert.equal(
    station.availableBikes + station.lowBatteryBikes + station.unavailableBikes,
    20,
  );
});

test("road cache redraws when a different map has the same ID", () => {
  const savedDocument = globalThis.document;
  const context = { setTransform() {}, clearRect() {} };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try {
    const renderer = new MapRenderer({ getContext: () => context });
    const drawn = [];
    renderer.drawCampusTexture = () => {};
    renderer.drawEdges = (_context, state) => drawn.push(structuredClone(state.level.edges));
    const state = new GameEngine(tutorialLevel, 42).getState();
    renderer.renderBaseLayer(state, {}, {}, "light");
    renderer.renderBaseLayer(state, {}, {}, "light");
    assert.equal(drawn.length, 1);
    renderer.canvas.style = {};
    renderer.resize(1440, 900, 2);
    const originalEdges = JSON.stringify(state.level.edges);
    for (let i = 0; i < 100; i++) {
      renderer.panBy(i % 2 ? -20 : 20, i % 2 ? 10 : -10);
      renderer.zoomAt(720, 450, i % 2 ? 0.92 : 1.08);
      renderer.updateAnimation();
      renderer.renderBaseLayer(state, {}, {}, "light");
    }
    assert.equal(drawn.length, 1, "camera changes must reuse the complete road layer");
    assert.equal(JSON.stringify(state.level.edges), originalEdges);
    state.level = moveStationWithRoads(state.level, "teaching", { x: 600, y: 250 });
    renderer.renderBaseLayer(state, {}, {}, "light");
    assert.equal(drawn.length, 2);
    assert.deepEqual(drawn[1], state.level.edges);
    renderer.renderBaseLayer(state, {}, {}, "dark");
    assert.equal(drawn.length, 3);
  } finally {
    globalThis.document = savedDocument;
  }
});

test("station hitTest covers generous circle, name label pill, badges, and compact stations", () => {
  const savedDocument = globalThis.document;
  const context = { setTransform() {}, clearRect() {} };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try {
    const renderer = new MapRenderer({ getContext: () => context, style: {} });
    renderer.resize(1280, 720, 1);
    const engine = new GameEngine(tutorialLevel, 42);
    const state = engine.getState();
    const teaching = state.stations.find((s) => s.id === "teaching");
    assert.ok(teaching);
    teaching.waitingStudents = 5;
    teaching.lowBatteryBikes = 3;

    const pos = renderer.getStationScreenPosition("teaching", state);
    assert.ok(pos);

    // Direct center and generous outer ring
    assert.equal(renderer.hitTest(pos.x, pos.y, state)?.id, "teaching");
    assert.equal(renderer.hitTest(pos.x + 35, pos.y, state)?.id, "teaching");
    // Station name label pill underneath the circle (y + 47)
    assert.equal(renderer.hitTest(pos.x, pos.y + 47, state)?.id, "teaching");
    assert.equal(renderer.hitTest(pos.x + 32, pos.y + 47, state)?.id, "teaching");
    // Waiting student badge (top-right) and low-battery badge (bottom-left)
    assert.equal(renderer.hitTest(pos.x + 34, pos.y - 22, state)?.id, "teaching");
    assert.equal(renderer.hitTest(pos.x - 27, pos.y + 20, state)?.id, "teaching");
    // Far empty background still returns null
    assert.equal(renderer.hitTest(pos.x, pos.y + 120, state), null);
  } finally {
    globalThis.document = savedDocument;
  }
});

test("waiting cancellations produce complaints probabilistically and only once", () => {
  const level = customChain();
  for (const station of level.stations) {
    station.initialAvailable = 0;
    station.initialLowBattery = 0;
    station.initialWaiting = 0;
  }
  level.stations[0].initialWaiting = 25;
  level.demandWindows[0].baseRate = 0;
  const engine = new GameEngine(level, 71);
  engine.advanceGameMinutes(7.9);
  assert.equal(engine.getState().abandonedStudents, 0);
  assert.ok(engine.getState().complaint > 0);
  engine.advanceGameMinutes(0.1);
  const state = engine.getState();
  const complaintAfterCancellation = state.complaint;
  assert.equal(state.abandonedStudents, 25);
  assert.ok(state.complainedStudents > 0);
  assert.ok(state.complainedStudents < 25);
  assert.ok(Math.abs(state.complaintsFromAbandonment - state.complainedStudents * 0.95) < 1e-9);
  assert.equal(state.cancelledWaitMinutes, 200);
  assert.ok(complaintAfterCancellation < 25);
  assert.equal(state.stations.every((station) => station.waitingStudents === 0), true);
  engine.advanceGameMinutes(8);
  assert.ok(state.complaint < complaintAfterCancellation);
  assert.equal(state.abandonedStudents, 25);
});

test("complaint pressure fails only after remaining above the limit for the configured duration", () => {
  const level = customChain();
  level.complaintFailure = 20;
  level.complaintFailureMinutes = 3;
  level.demandWindows.forEach((window) => { window.baseRate = 0; });
  const engine = new GameEngine(level, 74);
  const state = engine.getState();
  for (const station of state.stations) {
    station.availableBikes = 0;
    station.waitingStudents = 20;
    station.waitingQueue = [];
  }
  state.complaint = 50;
  engine.advanceGameMinutes(2.8);
  assert.equal(state.status, "playing");
  assert.ok(
    state.complaint >= level.complaintFailure,
    `expected complaint ${state.complaint} to reach ${level.complaintFailure}`,
  );
  engine.advanceGameMinutes(0.3);
  assert.equal(state.status, "finished");
  assert.equal(state.endReason, "complaint");
});

test("first level uses reduced demand, disables maintenance, and opens with tinghai shortage", () => {
  const first = campaignLevels[0].level;
  assert.equal(first.complaintFailure, 85);
  assert.equal(first.disableMaintenance, true);
  assert.equal(first.unit.workerCount, 0);
  assert.equal(Math.max(...first.demandWindows.map((window) => window.baseRate)), 2.45);
  assert.equal(first.stations.find((station) => station.id === "tinghai").initialAvailable, 12);
  assert.equal(first.stations.find((station) => station.id === "tinghai").initialWaiting, 6);
  assert.equal(first.stations.find((station) => station.id === "teaching").initialAvailable, 44);
});

test("truck transfer time scales with the player-selected quantity from zero to twenty", () => {
  const level = structuredClone(tutorialLevel);
  level.stations.find((station) => station.id === "teaching").initialAvailable = 30;
  const fastEngine = new GameEngine(parseLevelConfig(level), 8);
  const heavyEngine = new GameEngine(parseLevelConfig(level), 9);
  assert.equal(fastEngine.issueTruckDispatch("teaching", "tinghai", 0).ok, false);
  assert.equal(fastEngine.issueTruckDispatch("teaching", "tinghai", 5).ok, true);
  assert.equal(heavyEngine.issueTruckDispatch("teaching", "tinghai", 20).ok, true);
  const fastTask = fastEngine.getState().units[0].task;
  const heavyTask = heavyEngine.getState().units[0].task;
  assert.equal(fastTask.requestedCount, 5);
  assert.equal(heavyTask.requestedCount, 20);
  assert.ok(heavyTask.phaseMinutesRemaining > fastTask.phaseMinutesRemaining);
  assert.ok(heavyTask.routeMinutes > fastTask.routeMinutes);
  assert.ok(heavyTask.phaseMinutesRemaining >= 0.6);
  assert.ok(heavyTask.routeMinutes < 2.6);
});

test("real-time simulation runs slower while debug and deterministic advancement stay unchanged", () => {
  const engine = new GameEngine(tutorialLevel, 12);
  for (let index = 0; index < 100; index += 1) engine.advanceReal(0.1);
  const advanced = engine.getState().gameMinute - tutorialLevel.startMinute;
  assert.ok(advanced >= 6.3 && advanced <= 6.5);
  assert.ok(advanced < 10);

  const accelerated = new GameEngine(tutorialLevel, 12);
  accelerated.advanceGameMinutes(10);
  assert.ok(Math.abs(accelerated.getState().gameMinute - (tutorialLevel.startMinute + 10)) < 0.01);
});

test("academy and teaching buildings share education demand dynamically", () => {
  const level = structuredClone(campaignLevels[1].level);
  for (const station of level.stations) {
    station.initialAvailable = 0;
    station.initialWaiting = 0;
  }
  level.demandWindows = [{
    ...level.demandWindows[0],
    startMinute: level.startMinute,
    endMinute: level.startMinute + 10,
    baseRate: 40,
    originWeights: { tinghai: 1 },
    destinationWeights: { teaching: 0.7, academy: 0.3 },
  }];
  const engine = new GameEngine(parseLevelConfig(level), 19);
  engine.advanceGameMinutes(4.8);
  const queue = engine.getState().stations.flatMap((station) => station.waitingQueue);
  assert.ok(queue.length > 20);
  assert.ok(queue.some((student) => student.destinationId === "teaching"));
  assert.ok(queue.some((student) => student.destinationId === "academy"));
  assert.equal(engine.getState().abandonedStudents, 0);
});

test("semantic person flow allocates dorm departures by population and targets requested categories", () => {
  const level = structuredClone(tutorialLevel);
  const dormitory = level.stations.find((station) => station.id === "tinghai");
  const eastDormitory = {
    ...structuredClone(dormitory),
    id: "tinghai-east",
    name: "听海东苑",
    position: { x: 240, y: 260 },
    initialTrucks: 0,
    initialWorkers: 0,
  };
  const teaching = level.stations.find((station) => station.id === "teaching");
  const academy = {
    ...structuredClone(teaching),
    id: "academy",
    name: "实验楼",
    kind: "academy",
    glyph: "academy",
    position: { x: 590, y: 210 },
    initialTrucks: 0,
    initialWorkers: 0,
  };
  dormitory.population = 60;
  eastDormitory.population = 30;
  level.stations.push(eastDormitory, academy);
  for (const station of level.stations) {
    station.initialAvailable = 0;
    station.initialWaiting = 0;
  }
  level.demandWindows = [{
    id: "semantic-morning",
    label: "分类早高峰",
    startMinute: level.startMinute,
    endMinute: level.startMinute + 10,
    baseRate: 40,
    flow: {
      sources: [
        {
          kind: "dormitory",
          share: 1,
          destinationKindWeights: { teaching: 0.7, academy: 0.3 },
        },
        {
          kind: "life",
          share: 0,
          destinationKindWeights: { teaching: 0.5, academy: 0.5 },
        },
      ],
    },
  }];
  const engine = new GameEngine(parseLevelConfig(level), 23);
  const weights = engine.getDemandWeights();
  assert.equal(weights.semantic, true);
  assert.ok(Math.abs(weights.originWeights["tinghai"] - 2 / 3) < 1e-9);
  assert.ok(Math.abs(weights.originWeights["tinghai-east"] - 1 / 3) < 1e-9);
  assert.equal(weights.originWeights.eastgate, undefined);

  engine.advanceGameMinutes(4.8);
  const queue = engine
    .getState()
    .stations.filter((station) => station.id === "tinghai" || station.id === "tinghai-east")
    .flatMap((station) => station.waitingQueue);
  assert.ok(queue.length > 20);
  assert.equal(queue.every((student) =>
    student.destinationId === "teaching" || student.destinationId === "academy"
  ), true);
  assert.ok(queue.some((student) => student.destinationId === "teaching"));
  assert.ok(queue.some((student) => student.destinationId === "academy"));
});

test("morning campaign demand is dorm-led without education-to-dorm traffic", () => {
  for (const { level } of campaignLevels) {
    const window = level.demandWindows.find((candidate) => candidate.startMinute < 525);
    if (!window) continue;

    const origins = testResolveOriginWeights(level, window);
    const dormitoryOrigins = Object.entries(origins)
      .filter(([stationId]) => level.stations.find((station) => station.id === stationId)?.kind === "dormitory")
      .reduce((sum, [, weight]) => sum + weight, 0);
    const teachingStation = level.stations.find((station) => station.kind === "teaching");
    assert.ok(dormitoryOrigins >= 0.6, `${level.id} dormitory origin share is ${dormitoryOrigins}`);
    for (const sourceKind of ["teaching", "academy"]) {
      for (const sourceStation of level.stations.filter((station) => station.kind === sourceKind)) {
        assert.equal(
          testResolveDestinationKindWeights(level, window, sourceStation.id).dormitory,
          undefined,
          `${level.id} has no ${sourceKind}-to-dormitory morning traffic`,
        );
      }
    }

    const dormitoryStation = level.stations.find((station) => station.kind === "dormitory");
    const destinations = testResolveDestinationKindWeights(level, window, dormitoryStation.id);
    assert.ok(destinations.teaching > 0, `${level.id} sends dormitory traffic to teaching`);
    assert.ok(destinations.study > 0, `${level.id} sends dormitory traffic to study`);
    assert.ok(destinations.life > 0, `${level.id} sends dormitory traffic to daily-life stations`);
  }
});

test("new morning flow templates keep dormitory as the main source without return trips", () => {
  const window = { ...tutorialLevel.demandWindows[0], startMinute: 450 };
  const flow = testDefaultFlowConfig(window);
  const dormitory = flow.sources.find((source) => source.kind === "dormitory");
  assert.ok(dormitory.share > 0.6);
  assert.ok(dormitory.destinationKindWeights.teaching > 0);
  assert.ok(dormitory.destinationKindWeights.study > 0);
  assert.ok(dormitory.destinationKindWeights.life > 0);
  for (const source of flow.sources.filter((candidate) => candidate.kind === "teaching" || candidate.kind === "academy")) {
    assert.equal(source.destinationKindWeights.dormitory, undefined);
  }
});

test("semantic flow validates category rules and migrates missing station populations", () => {
  const level = structuredClone(tutorialLevel);
  for (const station of level.stations) delete station.population;
  const migrated = parseLevelConfig(level);
  assert.equal(
    migrated.stations.every((station) => station.population === station.capacity),
    true,
  );

  const invalid = structuredClone(level);
  invalid.demandWindows = [{
    id: "invalid-flow",
    label: "错误规则",
    startMinute: level.startMinute,
    endMinute: level.startMinute + 10,
    baseRate: 1,
    flow: {
      sources: [{
        kind: "dormitory",
        share: 1,
        destinationKindWeights: { lecture_hall: 1 },
      }],
    },
  }];
  assert.throws(() => parseLevelConfig(invalid), /未知目的类型/);
});

test("overlapping demand windows use the latest active phase", () => {
  const level = structuredClone(tutorialLevel);
  level.demandWindows = [
    {
      ...level.demandWindows[0],
      id: "night",
      startMinute: level.startMinute,
      endMinute: level.startMinute + 100,
    },
    {
      ...level.demandWindows[1],
      id: "closing",
      startMinute: level.startMinute + 50,
      endMinute: level.startMinute + 150,
    },
  ];
  const engine = new GameEngine(parseLevelConfig(level), 2);
  engine.jumpTo(level.startMinute + 60);
  assert.equal(engine.getCurrentWindow()?.id, "closing");
});

test("three trucks can move concurrently and retain independent tasks", () => {
  const level = structuredClone(tutorialLevel);
  for (const station of level.stations) station.initialTrucks = station.id === "teaching" ? 3 : 0;
  level.unit.truckCount = 3;
  level.startMinute = 390;
  level.endMinute = 510;
  const engine = new GameEngine(parseLevelConfig(level), 31);
  const state = engine.getState();
  assert.equal(state.units.length, 3);
  assert.equal(engine.issueEmptyMove("library", state.units[0].id).ok, true);
  assert.equal(engine.issueEmptyMove("canteen", state.units[1].id).ok, true);
  assert.equal(engine.issueEmptyMove("eastgate", state.units[2].id).ok, true);
  assert.equal(state.units.every((unit) => unit.task && unit.status === "busy"), true);
  engine.advanceGameMinutes(10);
  assert.deepEqual(
    state.units.map((unit) => unit.stationId),
    ["library", "canteen", "eastgate"],
  );
  assert.equal(state.units.every((unit) => unit.task === null && unit.status === "idle"), true);
});

test("campaign maps can start trucks and workers from multiple stations", () => {
  const level = campaignLevels[5].level;
  const truckStarts = new Set(
    level.stations.flatMap((station) =>
      Array.from({ length: station.initialTrucks ?? 0 }, () => station.id),
    ),
  );
  const workerStarts = level.stations.flatMap((station) =>
    Array.from({ length: station.initialWorkers ?? 0 }, () => station.id),
  );
  assert.equal(truckStarts.size >= 5, true);
  assert.equal(workerStarts.length, 3);
  assert.equal(new Set(workerStarts).size >= 3, true);
});

test("twelve campaign maps validate and multi-teaching simulation keeps path cache bounded", () => {
  assert.equal(campaignLevels.length, 12);
  assert.deepEqual(campaignLevels.map((item) => item.index), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  assert.deepEqual(campaignLevels.slice(0, 6).map((item) => item.level.unit.truckCount), [1, 2, 2, 3, 4, 5]);
  assert.deepEqual(campaignLevels.slice(6, 12).map((item) => item.level.unit.truckCount), [4, 4, 5, 5, 5, 6]);
  const level = structuredClone(campaignLevels[3].level);
  level.complaintFailure = 1e9;
  level.startingFunds = 1e9;
  const engine = new GameEngine(parseLevelConfig(level), 88);
  engine.advanceGameMinutes(150);
  const state = engine.getState();
  assert.equal(state.status, "finished");
  assert.equal(state.endReason, "closing");
  assert.ok(state.ridesCompleted > 0);
  assert.ok(engine.getPathCacheSize() <= level.stations.length * level.stations.length);
  assert.equal(state.level.stations.filter((station) => station.kind === "teaching" || station.kind === "academy").length >= 3, true);
});

test("preset maps use editable background art and later levels use the relaxed peak budget", () => {
  for (const campaign of campaignLevels) {
    assert.ok(campaign.level.decorations.length > 0);
    assert.ok(campaign.level.decorations.every((decoration) =>
      ["building", "park", "water"].includes(decoration.type)));
  }
  assert.equal(campaignLevels[3].level.complaintFailure, 78);
  assert.equal(campaignLevels[4].level.complaintFailure, 82);
  assert.equal(campaignLevels[5].level.complaintFailure, 86);
  assert.equal(Math.max(...campaignLevels[5].level.demandWindows.map((window) => window.baseRate)), 4.6);
});

test("campaign map layouts retain their original 4000x2400 world scale", () => {
  for (const campaign of campaignLevels) {
    assert.deepEqual(campaign.level.coordinateSystem, { width: 4000, height: 2400, precision: 2 });
  }
  assert.deepEqual(tutorialLevel.stations[0].position, { x: 1360, y: 860 });
});

test("moving map dots stay one-quarter of the road width on the right side", () => {
  assert.deepEqual(pointAlongPathRightOffset([{ x: 0, y: 0 }, { x: 100, y: 0 }], 0.5, 10), { x: 50, y: 10 });
  assert.deepEqual(pointAlongPathRightOffset([{ x: 100, y: 0 }, { x: 0, y: 0 }], 0.5, 10), { x: 50, y: -10 });
  assert.deepEqual(pointAlongPathRightOffset([{ x: 0, y: 0 }, { x: 0, y: 100 }], 0.5, 10), { x: -10, y: 50 });
  const level = customChain();
  level.edges[0].arterial = true;
  level.edges[1].arterial = false;
  const path = findShortestPath(level, level.stations[0].id, level.stations[2].id, 390);
  assert.deepEqual(path.segments.map((segment) => segment.arterial), [true, false]);
  const onArterial = pointAlongTimedPathRightOffset(
    [{ points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], minutes: 1, arterial: true },
      { points: [{ x: 100, y: 0 }, { x: 200, y: 0 }], minutes: 1, arterial: false }],
    0.5,
    (segment) => (segment.arterial ? 19 : 15) / 4,
  );
  const onBranch = pointAlongTimedPathRightOffset(
    [{ points: [{ x: 0, y: 0 }, { x: 100, y: 0 }], minutes: 1, arterial: true },
      { points: [{ x: 100, y: 0 }, { x: 200, y: 0 }], minutes: 1, arterial: false }],
    1.5,
    (segment) => (segment.arterial ? 19 : 15) / 4,
  );
  assert.deepEqual(onArterial, { x: 50, y: 4.75 });
  assert.deepEqual(onBranch, { x: 150, y: 3.75 });
});

test("campaign completion ends at the configured time and awards up to five stars", () => {
  const level = structuredClone(tutorialLevel);
  level.demandWindows = level.demandWindows.map((window) => ({ ...window, baseRate: 0 }));
  const engine = new GameEngine(parseLevelConfig(level), 5);
  engine.addFunds(2000);
  engine.advanceGameMinutes(level.endMinute - level.startMinute);
  const state = engine.getState();
  assert.equal(state.gameMinute, 510);
  assert.equal(state.endReason, "closing");
  assert.equal(state.score, 100000);
  assert.equal(state.stars, 5);
  assert.equal(state.grade, "S");
});

test("compliance contributes to the score and letter grade", () => {
  const level = structuredClone(tutorialLevel);
  level.demandWindows = level.demandWindows.map((window) => ({ ...window, baseRate: 0 }));
  const engine = new GameEngine(parseLevelConfig(level), 6);
  engine.getState().compliance = 50;
  engine.advanceGameMinutes(level.endMinute - level.startMinute);
  const state = engine.getState();
  assert.equal(state.score, 87590);
  assert.equal(state.grade, "A");
});

test("engine snapshots restore deterministic simulation state", () => {
  const engine = new GameEngine(tutorialLevel, 91);
  engine.advanceGameMinutes(18);
  const snapshot = engine.toSnapshot();
  const restored = new GameEngine(tutorialLevel, 1);
  assert.equal(restored.restoreSnapshot(snapshot), true);
  assert.deepEqual(restored.getState(), engine.getState());
  engine.advanceGameMinutes(5);
  restored.advanceGameMinutes(5);
  assert.deepEqual(restored.getState(), engine.getState());
});

test("run saves are versioned, matched to the level, and removable", () => {
  const storage = new Map();
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: (key) => storage.delete(key),
  };
  try {
    const engine = new GameEngine(tutorialLevel, 92);
    engine.advanceGameMinutes(12);
    assert.equal(saveRunSnapshot(tutorialLevel, engine.toSnapshot()), true);
    const saved = loadRunSnapshot(tutorialLevel);
    assert.ok(saved);
    assert.equal(saved.snapshot.state.level.id, tutorialLevel.id);
    const changedLevel = structuredClone(tutorialLevel);
    changedLevel.startingFunds += 1;
    assert.equal(loadRunSnapshot(changedLevel), null);
    clearRunSnapshot(tutorialLevel);
    assert.equal(loadRunSnapshot(tutorialLevel), null);
  } finally {
    globalThis.localStorage = previousStorage;
  }
});

test("workers reserve one station slot and complete recharge and return-flow repairs", () => {
  const rechargeLevel = customChain();
  for (const station of rechargeLevel.stations) station.initialWaiting = 0;
  rechargeLevel.demandWindows.forEach((window) => { window.baseRate = 0; });
  const rechargeTarget = rechargeLevel.stations.find((station) => station.id === "teaching");
  rechargeTarget.initialLowBattery = 8;
  const rechargeEngine = new GameEngine(rechargeLevel, 41);
  const before = rechargeEngine.getState();
  assert.equal(before.stations.find((station) => station.id === "tinghai").assignedWorkers, 1);
  assert.equal(rechargeEngine.issueWorkerTask("worker-01", "teaching").ok, true);
  assert.equal(rechargeEngine.getStation("tinghai").assignedWorkers, 0);
  assert.equal(rechargeEngine.getStation("teaching").assignedWorkers, 1);
  assert.ok(rechargeEngine.getStation("teaching").assignedWorkers > 0);
  rechargeEngine.advanceGameMinutes(3);
  assert.equal(rechargeEngine.getWorker("worker-01").stationId, "teaching");
  assert.equal(rechargeEngine.getStation("teaching").lowBatteryBikes, 0);

  const returnLevel = customChain();
  for (const station of returnLevel.stations) station.initialWaiting = 0;
  returnLevel.demandWindows.forEach((window) => { window.baseRate = 0; });
  const returnEngine = new GameEngine(returnLevel, 42);
  const blockedTarget = returnEngine.getStation("canteen");
  blockedTarget.blockedReturning = 5;
  const availableBefore = blockedTarget.availableBikes;
  assert.equal(returnEngine.issueWorkerTask("worker-01", "canteen").ok, true);
  returnEngine.advanceGameMinutes(4.5);
  assert.equal(returnEngine.getStation("canteen").blockedReturning, 0);
  assert.ok(returnEngine.getStation("canteen").availableBikes > availableBefore);
});

test("a worker reserving the final slot prevents a bicycle transfer into that station", () => {
  const level = customChain();
  const engine = new GameEngine(level, 61);
  const target = engine.getStation("teaching");
  target.availableBikes = 55;
  target.lowBatteryBikes = 0;
  target.unavailableBikes = 0;
  assert.equal(engine.issueWorkerTask("worker-01", "teaching").ok, true);
  assert.equal(
    target.availableBikes + target.lowBatteryBikes + target.unavailableBikes +
      target.assignedWorkers,
    56,
  );
  assert.equal(engine.issueTruckDispatch("tinghai", "teaching", 5).ok, false);
});

test("a full station blocks return repairs until a truck frees parking slots", () => {
  const level = customChain();
  for (const station of level.stations) {
    station.initialWaiting = 0;
    station.initialTrucks = 0;
    station.initialWorkers = station.id === "tinghai" ? 1 : 0;
  }
  level.unit.truckCount = 0;
  level.unit.workerCount = 1;
  level.demandWindows.forEach((window) => { window.baseRate = 0; });
  const engine = new GameEngine(level, 72);
  const station = engine.getStation("tinghai");
  station.availableBikes = 89;
  station.lowBatteryBikes = 0;
  station.unavailableBikes = 0;
  station.blockedReturning = 4;
  assert.equal(
    station.availableBikes + station.lowBatteryBikes + station.unavailableBikes +
      station.assignedWorkers,
    90,
  );
  engine.advanceGameMinutes(1.1);
  assert.ok(station.blockedReturning > 0);
  assert.equal(station.availableBikes, 89);

  station.availableBikes -= 5;
  engine.advanceGameMinutes(1.1);
  assert.equal(station.blockedReturning, 0);
  assert.ok(station.availableBikes > 84);
});

test("stationed truck drivers also automatically clear local return-flow faults", () => {
  const level = customChain();
  for (const station of level.stations) {
    station.initialWaiting = 0;
    station.initialTrucks = station.id === "tinghai" ? 1 : 0;
    station.initialWorkers = 0;
  }
  level.unit.truckCount = 1;
  level.unit.workerCount = 0;
  level.demandWindows.forEach((window) => { window.baseRate = 0; });
  const engine = new GameEngine(level, 73);
  const station = engine.getStation("tinghai");
  station.blockedReturning = 3;
  engine.advanceGameMinutes(1.1);
  assert.equal(station.blockedReturning, 0);
});

test("disableMaintenance prevents battery drain on level 1 while level 2 enables workers and battery drain", () => {
  const l1 = structuredClone(campaignLevels[0].level);
  l1.demandWindows = [];
  const e1 = new GameEngine(l1, 101);
  const st1 = e1.getStation("library");
  st1.availableBikes = 0;
  e1.getState().trips = [{
    id: "l1-trip",
    fromId: "teaching",
    toId: "library",
    route: [],
    startedAt: e1.getState().gameMinute - 6,
    arrivesAt: e1.getState().gameMinute,
    batteryAtStart: 0.2,
  }];
  e1.advanceGameMinutes(0.1);
  assert.equal(st1.lowBatteryBikes, 0);
  assert.equal(st1.availableBikes, 1);
  assert.equal(e1.getState().workers.length, 0);

  const t1 = resolveUnlockedTools({ level: campaignLevels[0].level, levelNumber: 1, highestUnlocked: 1, debugEnabled: false, customRun: false });
  assert.deepEqual(t1, { workers: false, tacticalPause: true, dragDispatch: false, smartStationActions: false, loopDispatch: false });
  const t5 = resolveUnlockedTools({ level: campaignLevels[4].level, levelNumber: 5, highestUnlocked: 5, debugEnabled: false, customRun: false });
  assert.deepEqual(t5, { workers: true, tacticalPause: true, dragDispatch: true, smartStationActions: true, loopDispatch: true });
});

test("chained truck dispatch drives empty to source then loads and delivers cleanly, and undo refunds wage", () => {
  const level = structuredClone(campaignLevels[0].level);
  level.demandWindows = [];
  for (const s of level.stations) s.initialWaiting = 0;
  const engine = new GameEngine(level, 102);
  // Truck starts at teaching; dispatch chained transfer from library -> tinghai
  const startFunds = engine.getState().funds;
  const res = engine.issueChainedTruckDispatch("library", "tinghai", 10);
  assert.equal(res.ok, true);
  assert.equal(res.wageChargedNow, true);
  const unit = engine.getUnit(res.unitId);
  assert.equal(unit.task.phase, "pickup");
  assert.equal(unit.task.pickupFromId, "teaching");

  // Test instant undo safety net refunds wage and restores stationId
  const undone = engine.cancelTruckTask(unit.id, { refundWage: true });
  assert.equal(undone.ok, true);
  assert.equal(unit.status, "idle");
  assert.equal(unit.stationId, "teaching");
  assert.equal(unit.wageCharged, false);
  assert.equal(engine.getState().funds, startFunds);

  // Re-dispatch and let full chain complete
  const beforeTinghai = engine.getStation("tinghai").availableBikes;
  assert.equal(engine.issueChainedTruckDispatch("library", "tinghai", 10).ok, true);
  engine.advanceGameMinutes(10);
  assert.equal(engine.getUnit().status, "idle");
  assert.equal(engine.getUnit().stationId, "tinghai");
  assert.equal(engine.getStation("tinghai").availableBikes, beforeTinghai + 10);
});

test("truck loop shuttle runs automatically, protects source reserve, waits when short, reverses and survives snapshots", () => {
  const level = structuredClone(campaignLevels[0].level);
  level.demandWindows = [];
  for (const s of level.stations) s.initialWaiting = 0;
  level.stations.find((s) => s.id === "teaching").initialAvailable = 28;
  level.stations.find((s) => s.id === "tinghai").initialAvailable = 5;
  const engine = new GameEngine(level, 103);

  const started = engine.issueTruckLoop("teaching", "tinghai", 12);
  assert.equal(started.ok, true);
  assert.ok(engine.getUnit().loop);

  // Advance enough for 1 full delivery + empty return + 2nd delivery + reserve pause
  engine.advanceGameMinutes(22);
  const unit = engine.getUnit();
  assert.ok(unit.loop.tripsCompleted >= 1);
  // Teaching should retain its reserve floor instead of being stripped to 0
  assert.ok(engine.getStation("teaching").availableBikes >= 4);
  assert.equal(unit.loop.status, "waiting_bikes");

  // Snapshot roundtrip preserves active loop state cleanly
  const restored = new GameEngine(level, 1);
  assert.equal(restored.restoreSnapshot(engine.toSnapshot()), true);
  assert.deepEqual(restored.getUnit().loop, unit.loop);

  // Reverse loop direction & stop loop
  assert.equal(engine.reverseTruckLoop(unit.id).ok, true);
  assert.equal(engine.getUnit().loop.sourceId, "tinghai");
  assert.equal(engine.stopTruckLoop(unit.id).ok, true);
  assert.equal(engine.getUnit().loop, null);
});

test("worker cancel restores reserved slot and smart refill/clear recommendations pick valid transfers", () => {
  const level = customChain();
  level.demandWindows.forEach((w) => { w.baseRate = 0; });
  for (const s of level.stations) s.initialWaiting = 0;
  const engine = new GameEngine(level, 104);
  assert.equal(engine.getStation("tinghai").assignedWorkers, 1);
  assert.equal(engine.getStation("teaching").assignedWorkers, 0);
  const res = engine.issueWorkerTask("worker-01", "teaching");
  assert.equal(res.ok, true);
  assert.equal(engine.getStation("teaching").assignedWorkers, 1);
  const undone = engine.cancelWorkerTask("worker-01");
  assert.equal(undone.ok, true);
  assert.equal(engine.getStation("teaching").assignedWorkers, 0);
  assert.equal(engine.getStation("tinghai").assignedWorkers, 1);

  engine.getStation("tinghai").availableBikes = 4;
  engine.getStation("tinghai").waitingStudents = 8;
  engine.getStation("teaching").availableBikes = 40;
  const refill = recommendStationRefill(engine, "tinghai");
  assert.ok(refill && refill.sourceId === "teaching" && refill.count >= 5);
  const clear = recommendStationClear(engine, "teaching");
  assert.ok(clear && clear.targetId === "tinghai" && clear.count >= 5);
});
