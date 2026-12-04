import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { build } from 'esbuild';

async function loadBundle(env, entry, options = {}) {
  if (process.env[env]) return import(pathToFileURL(path.resolve(process.env[env])).href);
  const bundle = await build({
    stdin: { contents: entry, resolveDir: process.cwd() },
    bundle: true, platform: 'node', format: 'esm', write: false, ...options,
  });
  return import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
}
const { tutorialLevel, parseLevelConfig, MapRenderer, decorationToWorld, decorationToLocal,
  hitDecorationShape, decorationResizeHandle, resizeDecorationFromHandle, moveEdgeControlPoint,
  rotateSelectedItems, resizeSelectedItems, decorationVisualCenter, getOrientedSelectionBounds,
  selectionFrameToWorld } =
  await loadBundle('EDITOR_TEST_BUNDLE', `
    export * from './src/content/loadLevel';
    export * from './src/editor/mapEdits';
    export * from './src/render/MapRenderer';
  `);
const { EditorScreen, EditorCanvas, createHookHost } = await loadBundle(
  'EDITOR_COMPONENT_TEST_BUNDLE', `export * from './scripts/editor-test-entry';`,
  { jsx: 'automatic', alias: { react: path.resolve('scripts/editor-test-hooks.mjs'),
    'react/jsx-runtime': path.resolve('scripts/editor-test-hooks.mjs') }, loader: { '.css': 'empty' } },
);
function near(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-7, `${actual} != ${expected}`); }
function nearPoint(actual, expected) { near(actual.x, expected.x); near(actual.y, expected.y); }
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return [tree, ...nodes(tree.props?.children)];
}
function find(tree, predicate) { const found = nodes(tree).find(predicate); assert.ok(found, 'expected node'); return found; }
function decoration(type, rotation = Math.PI / 2) { return { id: type, type, x: 200, y: 200, width: 160, height: 60, rotation }; }

test('rotated decoration hits follow the visible shape instead of its original bounds', () => {
  for (const type of ['water', 'park', 'building']) {
    const item = decoration(type);
    const inside = type === 'water' ? { x: 70, y: 0 } : { x: 130, y: 30 };
    assert.equal(hitDecorationShape(item, decorationToWorld(item, inside)), true);
    const outside = type === 'water' ? { x: 70, y: 29 } : { x: 130, y: 90 };
    assert.equal(hitDecorationShape(item, decorationToWorld(item, outside)), false);
    nearPoint(decorationToLocal(item, decorationToWorld(item, inside)), inside);
  }
});

test('rotated resize handles preserve the opposite corner and resize in local axes', () => {
  for (const type of ['water', 'park', 'building']) {
    for (const rotation of [0, Math.PI / 2, -Math.PI / 3]) {
      const item = decoration(type, rotation);
      const half = type === 'water';
      const anchor = decorationToWorld(item, half ? { x: -80, y: -30 } : { x: 0, y: 0 });
      const pointer = decorationToWorld(item, half ? { x: 120, y: 60 } : { x: 200, y: 90 });
      const resized = { ...item, ...resizeDecorationFromHandle(item, pointer) };
      assert.equal(resized.width, 200);
      assert.equal(resized.height, 90);
      nearPoint(decorationResizeHandle(resized), pointer);
      nearPoint(decorationToWorld(resized, half ? { x: -100, y: -45 } : { x: 0, y: 0 }), anchor);
    }
  }
});

test('editing every imported road bend retains all other points and both endpoints', () => {
  const level = structuredClone(tutorialLevel);
  const points = [{ x: 0, y: 0 }, { x: 10, y: 20 }, { x: 30, y: 40 }, { x: 50, y: 60 }, { x: 70, y: 80 }];
  level.edges[0].points = points;
  const original = JSON.stringify(level);
  for (const index of [1, 2, 3]) {
    const moved = moveEdgeControlPoint(level, level.edges[0].id, { x: 90, y: 95 }, index);
    assert.equal(moved.edges[0].points.length, points.length);
    moved.edges[0].points.forEach((point, i) => assert.deepEqual(point, i === index ? { x: 90, y: 95 } : points[i]));
  }
  assert.equal(JSON.stringify(level), original);
  level.edges[0].points = [points[0], points.at(-1)];
  const moved = moveEdgeControlPoint(level, level.edges[0].id, { x: 40, y: 50 });
  assert.deepEqual(moved.edges[0].points, [points[0], { x: 40, y: 50 }, points.at(-1)]);
});

test('game rendering uses water top-left coordinates and retains park rotation', () => {
  const calls = [];
  const context = new Proxy({}, { set: () => true, get: (_target, name) => (...args) => calls.push([name, ...args]) });
  const saved = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try {
    const renderer = new MapRenderer({ getContext: () => context });
    const water = decoration('water'), park = decoration('park');
    renderer.drawCampusTexture(context, { level: { decorations: [water, park] } }, {});
    assert.deepEqual(calls.filter(([name]) => name === 'translate'), [['translate', 280, 230], ['translate', 200, 200]]);
    assert.deepEqual(calls.filter(([name]) => name === 'rotate'), [['rotate', Math.PI / 2], ['rotate', Math.PI / 2]]);
    assert.equal(calls.filter(([name]) => name === 'save').length, calls.filter(([name]) => name === 'restore').length);
  } finally { globalThis.document = saved; }
});

function browserEnvironment(savedLevel) {
  const names = ['window', 'localStorage', 'requestAnimationFrame', 'cancelAnimationFrame'];
  const saved = Object.fromEntries(names.map((key) => [key, globalThis[key]]));
  const timers = new Map(), storage = new Map(), listeners = new Map();
  if (savedLevel) storage.set('xiaolan-level-draft-v1', JSON.stringify(savedLevel));
  let timerId = 0;
  globalThis.window = {
    devicePixelRatio: 1,
    addEventListener(type, fn) {
      const set = listeners.get(type) ?? new Set();
      set.add(fn);
      listeners.set(type, set);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; },
    clearTimeout(id) { timers.delete(id); },
  };
  globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  return {
    storage,
    dispatchKey(event) {
      let prevented = false;
      const payload = { preventDefault() { prevented = true; }, ...event };
      for (const fn of [...(listeners.get('keydown') ?? [])]) fn(payload);
      return prevented;
    },
    flush() { const pending = [...timers.values()]; timers.clear(); pending.forEach((fn) => fn()); },
    restore() { names.forEach((key) => { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }); },
  };
}

test('handle rotation is undoable, redoable, automatically saved and survives export/reimport', () => {
  const level = structuredClone(tutorialLevel);
  level.decorations = [decoration('park', 0)];
  const browser = browserEnvironment(level), host = createHookHost();
  const render = () => host.render(EditorScreen, { theme: 'light', onExit() {}, onPlaytest() {} });
  const canvas = (tree) => find(tree, (node) => node.type === EditorCanvas);
  try {
    let tree = render();
    canvas(tree).props.onSelect({ type: 'decoration', id: 'park' });
    tree = render();
    canvas(tree).props.onBeginEdit();
    canvas(tree).props.onRotateSelected([{ type: 'decoration', id: 'park' }], Math.PI / 2, { x: 280, y: 230 });
    canvas(tree).props.onEndEdit();
    tree = render();
    near(canvas(tree).props.level.decorations[0].rotation, Math.PI / 2);
    assert.equal(canvas(tree).props.level.decorations[0].rotationOrigin, 'center');
    assert.equal(find(tree, (node) => node.props['aria-label'] === '撤销').props.disabled, false);
    browser.flush();
    near(JSON.parse(browser.storage.get('xiaolan-level-draft-v1')).decorations[0].rotation, Math.PI / 2);
    const exported = parseLevelConfig(JSON.parse(JSON.stringify(canvas(tree).props.level)));
    near(exported.decorations[0].rotation, Math.PI / 2);
    find(tree, (node) => node.props['aria-label'] === '撤销').props.onClick();
    tree = render();
    assert.equal(canvas(tree).props.level.decorations[0].rotation, 0);
    find(tree, (node) => node.props['aria-label'] === '重做').props.onClick();
    tree = render();
    near(canvas(tree).props.level.decorations[0].rotation, Math.PI / 2);
  } finally { host.dispose(); browser.restore(); }
});

test('multi-selection rotation uses one shared pivot and migrates legacy pivots without visual jumps', () => {
  const level = structuredClone(tutorialLevel);
  const legacy = { id: 'legacy', type: 'building', x: 200, y: 200, width: 100, height: 50, rotation: Math.PI / 2 };
  const centered = { id: 'centered', type: 'park', x: 400, y: 250, width: 80, height: 40, rotation: 0, rotationOrigin: 'center' };
  level.decorations = [legacy, centered];
  const legacyCenter = decorationVisualCenter(legacy);
  const pivot = { x: 300, y: 250 };
  const rotated = rotateSelectedItems(level, [
    { type: 'decoration', id: 'legacy' },
    { type: 'decoration', id: 'centered' },
  ], Math.PI / 2, pivot);
  const newLegacy = rotated.decorations.find((item) => item.id === 'legacy');
  nearPoint(decorationVisualCenter(newLegacy), { x: pivot.x - (legacyCenter.y - pivot.y), y: pivot.y + (legacyCenter.x - pivot.x) });
  assert.equal(newLegacy.rotationOrigin, 'center');
  near(rotated.decorations.find((item) => item.id === 'centered').rotation, Math.PI / 2);
});

test('copy selection includes bends from duplicated roads', () => {
  const level = structuredClone(tutorialLevel);
  level.decorations = [];
  const edge = level.edges[0];
  edge.points = [edge.points[0], { x: 220, y: 260 }, edge.points.at(-1)];
  const browser = browserEnvironment(level), host = createHookHost();
  const render = () => host.render(EditorScreen, { theme: 'light', onExit() {}, onPlaytest() {} });
  const canvas = (tree) => find(tree, (node) => node.type === EditorCanvas);
  try {
    let tree = render();
    canvas(tree).props.onSelectItems([
      { type: 'station', id: edge.from },
      { type: 'station', id: edge.to },
    ]);
    tree = render();
    find(tree, (node) => node.props['aria-label'] === '复制所选内容').props.onClick();
    tree = render();
    const selectedBend = canvas(tree).props.selectedItems.find((item) => item.type === 'edgePoint');
    assert.ok(selectedBend);
    assert.ok(canvas(tree).props.level.edges.some((candidate) => candidate.id === selectedBend.id && selectedBend.index > 0 && selectedBend.index < candidate.points.length - 1));
  } finally { host.dispose(); browser.restore(); }
});
test('ending a batched drag records its latest geometry as one undoable edit', () => {
  for (const kind of ['station', 'decoration', 'resize', 'edge']) {
    const level = structuredClone(tutorialLevel);
    level.decorations = [decoration('park', 0)];
    const browser = browserEnvironment(level), host = createHookHost();
    const render = () => host.render(EditorScreen, { theme: 'light', onExit() {}, onPlaytest() {} });
    const canvas = (tree) => find(tree, (node) => node.type === EditorCanvas);
    try {
      let tree = render();
      const props = canvas(tree).props;
      const original = structuredClone(props.level);
      props.onBeginEdit();
      if (kind === 'station') props.onMoveStation(original.stations[0].id, { x: 1700, y: 1300 });
      if (kind === 'decoration') props.onMoveDecoration('park', { x: 1700, y: 1300 });
      if (kind === 'resize') props.onResizeSelected([{ type: 'decoration', id: 'park' }], { left: 200, top: 200, right: 360, bottom: 260 }, { x: 500, y: 400 });
      if (kind === 'edge') props.onMoveEdgeControl(original.edges[0].id, { x: 1700, y: 1300 }, 1);
      // Pointer cancellation may happen before React publishes the pending move.
      props.onEndEdit();
      tree = render();
      const changed = structuredClone(canvas(tree).props.level);
      assert.notDeepEqual(changed, original);
      const undo = find(tree, (node) => node.props['aria-label'] === '撤销');
      assert.equal(undo.props.disabled, false);
      undo.props.onClick();
      tree = render();
      assert.deepEqual(canvas(tree).props.level, original);
      assert.equal(find(tree, (node) => node.props['aria-label'] === '撤销').props.disabled, true);
      find(tree, (node) => node.props['aria-label'] === '重做').props.onClick();
      tree = render();
      assert.deepEqual(canvas(tree).props.level, changed);
    } finally { host.dispose(); browser.restore(); }
  }
});

function canvasHarness(tool = 'select') {
  const browser = browserEnvironment(), host = createHookHost();
  const level = structuredClone(tutorialLevel);
  level.stations = [{ ...level.stations[0], position: { x: 200, y: 200 } }];
  level.edges = []; level.decorations = [];
  const events = [];
  const surface = { style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }),
    setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {},
    getContext: () => ({}), addEventListener() {}, removeEventListener() {} };
  const props = { level, theme: 'light', tool, selection: null, roadStartId: null,
    onSelect: () => events.push('select'), onBeginEdit: () => events.push('begin'), onEndEdit: () => events.push('end'),
    onMoveStation: () => events.push('move'), onAddStation: () => events.push('add'),
    onAddRoad() {}, onAddDecoration() {}, onMoveDecoration() {}, onResizeDecoration() {}, onMoveEdgeControl() {} };
  const tree = host.render(EditorCanvas, props, (tree) => {
    nodes(tree).forEach((node) => { if (node.props.ref) node.props.ref.current = surface; });
  });
  const canvas = find(tree, (node) => node.type === 'canvas');
  const event = (id = 1, x = 500, y = 400) => ({ pointerId: id, clientX: x, clientY: y, currentTarget: surface, button: 0 });
  return { events, handlers: canvas.props, event, dispose() { host.dispose(); browser.restore(); } };
}

test('pointer cancel and lost capture finish an active edit once', () => {
  for (const terminal of ['onPointerCancel', 'onLostPointerCapture']) {
    const harness = canvasHarness();
    try {
      const { handlers, event, events } = harness;
      handlers.onPointerDown(event());
      handlers.onPointerMove(event(1, 550, 430));
      handlers[terminal](event());
      handlers.onPointerUp(event());
      assert.deepEqual(events, ['select', 'begin', 'move', 'end']);
    } finally { harness.dispose(); }
  }
});

test('switching an edited drag to pinch finishes its history and suppresses remaining finger edits', () => {
  const harness = canvasHarness();
  try {
    const { handlers, event, events } = harness;
    handlers.onPointerDown(event());
    handlers.onPointerMove(event(1, 550, 430));
    handlers.onPointerDown(event(2, 600, 450));
    handlers.onPointerUp(event(2, 600, 450));
    handlers.onPointerMove(event(1, 570, 440));
    handlers.onPointerUp(event(1, 570, 440));
    assert.deepEqual(events, ['select', 'begin', 'move', 'end']);
  } finally { harness.dispose(); }
});

test('pinching with an add tool never accidentally adds an object', () => {
  const harness = canvasHarness('station');
  try {
    const { handlers, event, events } = harness;
    handlers.onPointerDown(event());
    handlers.onPointerDown(event(2, 600, 450));
    handlers.onPointerUp(event(2, 600, 450));
    handlers.onPointerUp(event());
    assert.deepEqual(events, []);
  } finally { harness.dispose(); }
});

test('oriented selection box follows single and multi-item rotation rigidly', () => {
  const level = structuredClone(tutorialLevel);
  const angle = Math.PI / 6;
  const wingA = { id: 'wing-a', type: 'building', x: 300, y: 200, width: 120, height: 40, rotation: angle, rotationOrigin: 'center' };
  const wingB = { id: 'wing-b', type: 'building', x: 340, y: 260, width: 80, height: 40, rotation: angle + Math.PI / 2, rotationOrigin: 'center' };
  const legacyPark = decoration('park', Math.PI / 3);
  level.decorations = [wingA, wingB, legacyPark];

  // Single rotated decoration (including legacy top-left origin) gets an exact oriented box.
  const single = getOrientedSelectionBounds(level, [{ type: 'decoration', id: 'park' }]);
  near(single.angle, Math.PI / 3);
  near(single.width, 160);
  near(single.height, 60);
  nearPoint(single.center, decorationVisualCenter(legacyPark));

  // Orthogonal composite buildings automatically infer their shared 30-degree orientation.
  const compositeItems = [{ type: 'decoration', id: 'wing-a' }, { type: 'decoration', id: 'wing-b' }];
  const composite = getOrientedSelectionBounds(level, compositeItems);
  near(composite.angle, angle);

  // Rotating a mixed multi-selection preserves rigid box dimensions at the rotated angle.
  const mixedItems = [{ type: 'station', id: level.stations[0].id }, { type: 'decoration', id: 'wing-a' }];
  const before = getOrientedSelectionBounds(level, mixedItems, 0);
  const delta = 0.73;
  const rotated = rotateSelectedItems(level, mixedItems, delta, before.center);
  const after = getOrientedSelectionBounds(rotated, mixedItems, delta);
  near(after.width, before.width);
  near(after.height, before.height);
  nearPoint(after.center, before.center);
});

test('oriented resize scales rotated single and orthogonal composite selections along local axes', () => {
  const level = structuredClone(tutorialLevel);
  const angle = Math.PI / 4;
  const block = { id: 'block', type: 'building', x: 300, y: 240, width: 100, height: 60, rotation: angle, rotationOrigin: 'center' };
  const perp = { id: 'perp', type: 'building', x: 420, y: 240, width: 80, height: 40, rotation: angle + Math.PI / 2, rotationOrigin: 'center' };
  level.decorations = [block, perp];

  // Stretch single rotated building along its local +X axis using the east handle, pinning the west edge.
  const singleBounds = getOrientedSelectionBounds(level, [{ type: 'decoration', id: 'block' }]);
  const westAnchorBefore = selectionFrameToWorld(singleBounds, { x: -singleBounds.width / 2, y: 0 });
  const eastTarget = selectionFrameToWorld(singleBounds, { x: singleBounds.width / 2 + 50, y: 0 });
  const stretched = resizeSelectedItems(level, [{ type: 'decoration', id: 'block' }], singleBounds, eastTarget, 'e');
  const stretchedBlock = stretched.decorations.find((item) => item.id === 'block');
  near(stretchedBlock.width, 150);
  near(stretchedBlock.height, 60);
  const stretchedBounds = getOrientedSelectionBounds(stretched, [{ type: 'decoration', id: 'block' }]);
  nearPoint(selectionFrameToWorld(stretchedBounds, { x: -stretchedBounds.width / 2, y: 0 }), westAnchorBefore);

  // Stretch orthogonal pair along frame local X: parallel wing scales width, perpendicular wing scales height.
  const pairItems = [{ type: 'decoration', id: 'block' }, { type: 'decoration', id: 'perp' }];
  const pairBounds = getOrientedSelectionBounds(level, pairItems);
  const pairEastTarget = selectionFrameToWorld(pairBounds, { x: pairBounds.width * 1.5, y: 0 });
  const scaledPair = resizeSelectedItems(level, pairItems, pairBounds, pairEastTarget, 'e');
  const nextBlock = scaledPair.decorations.find((item) => item.id === 'block');
  const nextPerp = scaledPair.decorations.find((item) => item.id === 'perp');
  near(nextBlock.width, 200);
  near(nextBlock.height, 60);
  near(nextPerp.width, 80);
  near(nextPerp.height, 80);
});

test('in-game intersections fuse roads with open interior and corner fillets instead of drawing a dot', () => {
  const calls = [];
  const stateProps = {};
  const context = new Proxy(stateProps, {
    set(target, prop, value) {
      target[prop] = value;
      calls.push(['set', String(prop), value]);
      return true;
    },
    get(target, name) {
      if (name in target) return target[name];
      return (...args) => calls.push([String(name), ...args]);
    },
  });
  const saved = globalThis.document;
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  try {
    const renderer = new MapRenderer({ getContext: () => context });
    const level = structuredClone(tutorialLevel);
    const cross = {
      ...level.stations[0],
      id: 'cross-1',
      name: '路口',
      shortName: '路口',
      position: { x: 500, y: 500 },
      isIntersection: true,
    };
    const east = { ...level.stations[0], id: 's-e', position: { x: 700, y: 500 }, isIntersection: false };
    const south = { ...level.stations[0], id: 's-s', position: { x: 500, y: 700 }, isIntersection: false };
    const west = { ...level.stations[0], id: 's-w', position: { x: 300, y: 500 }, isIntersection: false };
    level.stations = [cross, east, south, west];
    level.edges = [
      { id: 'e1', from: 'cross-1', to: 's-e', points: [{ x: 500, y: 500 }, { x: 700, y: 500 }], minutes: 1, arterial: true },
      { id: 'e2', from: 'cross-1', to: 's-s', points: [{ x: 500, y: 500 }, { x: 500, y: 700 }], minutes: 1, arterial: false },
      { id: 'e3', from: 's-w', to: 'cross-1', points: [{ x: 300, y: 500 }, { x: 500, y: 500 }], minutes: 1, arterial: true },
    ];
    const palette = { roadEdge: '#edge', roadFill: '#fill', roadDash: '#dash', nodeShell: '#shell' };
    renderer.ensureLevelCache(level);

    // 1. drawEdges draws outer borders + fillets, then inner fills + fillets, then trimmed center dashes.
    renderer.drawEdges(context, { level }, {}, palette);
    const edgeIdx = calls.findIndex(([op, prop, val]) => op === 'set' && prop === 'strokeStyle' && val === '#edge');
    const fillIdx = calls.findIndex(([op, prop, val]) => op === 'set' && prop === 'strokeStyle' && val === '#fill');
    const dashIdx = calls.findIndex(([op, prop, val]) => op === 'set' && prop === 'strokeStyle' && val === '#dash');
    assert.ok(edgeIdx >= 0 && fillIdx > edgeIdx && dashIdx > fillIdx, 'roads must render in outer -> fill -> dash passes');
    // T-junction has 2 90-degree corners, each drawn twice (outer fillet + inner fillet) = 4 quadratic curves.
    const filletCurves = calls.filter(([op]) => op === 'quadraticCurveTo');
    assert.equal(filletCurves.length, 4);
    // Center dashes must stop short of the intersection center (500, 500).
    const dashMovesAndLines = calls.slice(dashIdx).filter(([op]) => op === 'moveTo' || op === 'lineTo');
    assert.ok(dashMovesAndLines.length >= 6);
    for (const [, x, y] of dashMovesAndLines) {
      assert.ok(Math.hypot(x - 500, y - 500) >= 10, `center dash entered open intersection at (${x}, ${y})`);
    }

    // 2. drawStation emits no dot or marker for intersection nodes in gameplay.
    calls.length = 0;
    renderer.drawStation(context, { level }, { id: 'cross-1', availableBikes: 0, waitingStudents: 0, blockedReturning: 0 }, {}, palette, { scale: 1, offsetX: 0, offsetY: 0 });
    assert.equal(calls.length, 0);
  } finally {
    globalThis.document = saved;
  }
});

test('editor keyboard shortcuts support copy/paste/cut, undo/redo (Ctrl+Y), select-all, nudge, rotate and multi-delete', () => {
  const level = structuredClone(tutorialLevel);
  level.decorations = [decoration('park', 0)];
  const browser = browserEnvironment(level), host = createHookHost();
  const render = () => host.render(EditorScreen, { theme: 'light', onExit() {}, onPlaytest() {} });
  const canvas = (tree) => find(tree, (node) => node.type === EditorCanvas);
  try {
    let tree = render();
    canvas(tree).props.onSelect({ type: 'decoration', id: 'park' });
    canvas(tree).props.onSelectItems([{ type: 'decoration', id: 'park' }]);
    tree = render();

    // Shortcuts must be ignored while typing inside text inputs.
    assert.equal(browser.dispatchKey({ key: 'c', ctrlKey: true, target: { tagName: 'INPUT' } }), false);
    assert.equal(browser.dispatchKey({ key: 'Delete', target: { tagName: 'TEXTAREA' } }), false);
    assert.equal(canvas(render()).props.level.decorations.length, 1);

    // Ctrl+C then Ctrl+V pastes a staggered copy, and Ctrl+Z / Ctrl+Y undo & redo it.
    assert.equal(browser.dispatchKey({ key: 'c', ctrlKey: true }), true);
    assert.equal(browser.dispatchKey({ key: 'v', ctrlKey: true }), true);
    tree = render();
    assert.equal(canvas(tree).props.level.decorations.length, 2);
    const pasted = canvas(tree).props.level.decorations[1];
    assert.equal(pasted.x, 228);
    assert.equal(pasted.y, 228);

    assert.equal(browser.dispatchKey({ key: 'z', ctrlKey: true }), true);
    tree = render();
    assert.equal(canvas(tree).props.level.decorations.length, 1);

    assert.equal(browser.dispatchKey({ key: 'y', ctrlKey: true }), true);
    tree = render();
    assert.equal(canvas(tree).props.level.decorations.length, 2);

    // Arrow nudge & Shift+Arrow nudge move the selected decoration, and ']' rotates by +15 deg.
    const secondId = canvas(tree).props.level.decorations[1].id;
    canvas(tree).props.onSelect({ type: 'decoration', id: secondId });
    canvas(tree).props.onSelectItems([{ type: 'decoration', id: secondId }]);
    tree = render();
    assert.equal(browser.dispatchKey({ key: 'ArrowRight' }), true);
    tree = render();
    assert.equal(canvas(tree).props.level.decorations[1].x, 230);
    assert.equal(browser.dispatchKey({ key: 'ArrowDown', shiftKey: true }), true);
    tree = render();
    assert.equal(canvas(tree).props.level.decorations[1].y, 248);
    assert.equal(browser.dispatchKey({ key: ']' }), true);
    tree = render();
    near(canvas(tree).props.level.decorations[1].rotation, Math.PI / 12);

    // Multi-selection Delete removes all selected decorations in one undoable step.
    canvas(tree).props.onSelect(null);
    canvas(tree).props.onSelectItems([
      { type: 'decoration', id: 'park' },
      { type: 'decoration', id: secondId },
    ]);
    tree = render();
    assert.equal(browser.dispatchKey({ key: 'Delete' }), true);
    tree = render();
    assert.equal(canvas(tree).props.level.decorations.length, 0);

    // Undo restores both, then Ctrl+X cuts the first and Ctrl+V pastes it back.
    assert.equal(browser.dispatchKey({ key: 'z', ctrlKey: true }), true);
    tree = render();
    assert.equal(canvas(tree).props.level.decorations.length, 2);
    canvas(tree).props.onSelect({ type: 'decoration', id: 'park' });
    canvas(tree).props.onSelectItems([{ type: 'decoration', id: 'park' }]);
    tree = render();
    assert.equal(browser.dispatchKey({ key: 'x', ctrlKey: true }), true);
    tree = render();
    assert.equal(canvas(tree).props.level.decorations.length, 1);
    assert.equal(browser.dispatchKey({ key: 'v', ctrlKey: true }), true);
    tree = render();
    assert.equal(canvas(tree).props.level.decorations.length, 2);

    // Ctrl+A selects all stations and decorations.
    assert.equal(browser.dispatchKey({ key: 'a', ctrlKey: true }), true);
    tree = render();
    assert.ok(canvas(tree).props.selectedItems.length >= level.stations.length + 2);
  } finally {
    host.dispose();
    browser.restore();
  }
});
