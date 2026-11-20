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
  rotateSelectedItems, decorationVisualCenter } =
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
  const timers = new Map(), storage = new Map();
  if (savedLevel) storage.set('xiaolan-level-draft-v1', JSON.stringify(savedLevel));
  let timerId = 0;
  globalThis.window = { devicePixelRatio: 1, addEventListener() {}, removeEventListener() {},
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; }, clearTimeout(id) { timers.delete(id); } };
  globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.cancelAnimationFrame = () => {};
  return { storage, flush() { const pending = [...timers.values()]; timers.clear(); pending.forEach((fn) => fn()); },
    restore() { names.forEach((key) => { if (saved[key] === undefined) delete globalThis[key]; else globalThis[key] = saved[key]; }); } };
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
