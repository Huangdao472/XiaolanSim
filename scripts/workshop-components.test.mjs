import assert from 'node:assert/strict';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
const { WorkshopScreen, WorkshopMapPreview, EndlessLobbyModal, StartMenu, campaignLevels, buildWorkshopEndlessLevel, officialWorkshopMaps, GameEngine, saveRunSnapshot, createHookHost } = await import(pathToFileURL(process.env.WORKSHOP_COMPONENT_TEST_BUNDLE).href);
function nodes(tree, predicate) {
  const result = [];
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) { value.forEach(visit); return; }
    if (predicate(value)) result.push(value);
    visit(value.props?.children);
  }
  visit(tree); return result;
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join('');
  if (node && typeof node === 'object') return text(node.props?.children);
  return typeof node === 'string' || typeof node === 'number' ? String(node) : '';
}
const button = (tree, label) => nodes(tree, n => n.type === 'button' && text(n).includes(label))[0];

test('workshop opens editor, browses read-only maps, persists favorites, downloads JSON and starts selected map', () => {
  const saved = new Map();
  const original = { localStorage: globalThis.localStorage, window: globalThis.window, document: globalThis.document };
  let downloaded = 0, editor = 0, back = 0, playLevel;
  globalThis.localStorage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value) };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.document = { body: { append() {} }, createElement: () => ({ click: () => downloaded++, remove() {} }) };
  const host = createHookHost();
  const props = { onBack: () => back++, onOpenEditor: () => editor++, onPlaytest: level => { playLevel = level; } };
  try {
    let tree = host.render(WorkshopScreen, props);
    button(tree, '自定义地图编辑器').props.onClick();
    assert.equal(editor, 1);
    const grid = nodes(tree, n => n.props?.['aria-label'] === '工坊地图')[0];
    const cards = nodes(grid, n => n.type === 'button');
    assert.equal(cards.length, 1);
    cards[0].props.onClick();
    tree = host.render(WorkshopScreen, props);
    assert.ok(text(tree).includes('西海岸校区'));
    button(tree, '收藏').props.onClick();
    tree = host.render(WorkshopScreen, props);
    assert.equal(button(tree, '已收藏').props['aria-pressed'], true);
    button(tree, '下载 JSON').props.onClick();
    tree = host.render(WorkshopScreen, props);
    assert.equal(downloaded, 1);
    button(tree, '一键试玩').props.onClick();
    assert.equal(playLevel.id, 'official-west-coast');
    assert.equal(playLevel.name, '西海岸校区');
    nodes(tree, n => n.props?.['aria-label'] === '返回创意工坊')[0].props.onClick();
    tree = host.render(WorkshopScreen, props);
    assert.ok(nodes(tree, n => n.props?.['aria-label'] === '工坊地图').length);
    nodes(tree, n => n.props?.['aria-label'] === '返回主菜单')[0].props.onClick();
    assert.equal(back, 1);
    const restored = createHookHost();
    const restoredTree = restored.render(WorkshopScreen, props);
    assert.equal(nodes(restoredTree, n => n.props?.['aria-label'] === '本机收藏数：1').length, 1);
    assert.equal(nodes(restoredTree, n => n.props?.['aria-label'] === '本机下载次数：1').length, 1);
    restored.dispose();
  } finally { host.dispose(); Object.assign(globalThis, original); }
});

test('workshop SVG preview uses original road points and renderer-compatible decoration anchors', () => {
  const level = { name: 'test', coordinateSystem: { width: 1200, height: 720 },
    decorations: [
      { id: 'water', type: 'water', x: 10, y: 20, width: 80, height: 40, rotation: Math.PI / 2 },
      { id: 'park', type: 'park', x: 100, y: 200, width: 60, height: 50, rotation: Math.PI },
      { id: 'building-centered', type: 'building', x: 300, y: 100, width: 80, height: 40, rotation: Math.PI / 2, rotationOrigin: 'center' },
      { id: 'park-ellipse-corner', type: 'park', shape: 'ellipse', x: 400, y: 200, width: 60, height: 40, rotation: Math.PI / 2 },
      { id: 'park-triangle-centered', type: 'park', shape: 'triangle', x: 500, y: 200, width: 60, height: 40, rotation: Math.PI / 2, rotationOrigin: 'center' },
    ],
    edges: [{ id: 'edge', points: [{ x: 1, y: 2 }, { x: 3, y: 4 }, { x: 5, y: 6 }], arterial: true }],
    stations: [{ id: 'station', name: 'A', position: { x: 1, y: 2 } }],
  };
  const tree = WorkshopMapPreview({ level });
  const ellipses = nodes(tree, n => n.type === 'ellipse');
  const water = ellipses[0];
  assert.equal(water.props.cx, 50); assert.equal(water.props.cy, 40);
  assert.equal(water.props.transform, 'rotate(90 50 40)');
  const parkEllipseCorner = ellipses[1];
  assert.equal(parkEllipseCorner.props.transform, 'rotate(90 400 200)');
  const park = nodes(tree, n => n.type === 'rect' && n.props.x === 100)[0];
  assert.equal(park.props.y, 200); assert.equal(park.props.transform, 'rotate(180 100 200)');
  const centeredBuilding = nodes(tree, n => n.type === 'rect' && n.props.x === 300)[0];
  assert.equal(centeredBuilding.props.transform, 'rotate(90 340 120)');
  const centeredTriangle = nodes(tree, n => n.type === 'polygon')[0];
  assert.equal(centeredTriangle.props.transform, 'rotate(90 530 220)');
  assert.equal(nodes(tree, n => n.type === 'polyline')[0].props.points, '1,2 3,4 5,6');
  assert.ok(WorkshopMapPreview({ level, className: 'menu-preview' }).props.className.includes('menu-preview'));

  const largeCanvas = {
    name: 'large-canvas',
    coordinateSystem: { width: 4000, height: 2400 },
    decorations: [],
    edges: [{ id: 'e1', points: [{ x: 1000, y: 800 }, { x: 1600, y: 1200 }], arterial: false }],
    stations: [
      { id: 's1', name: 'A', position: { x: 1000, y: 800 } },
      { id: 's2', name: 'B', position: { x: 1600, y: 1200 } },
    ],
  };
  const fittedSvg = WorkshopMapPreview({ level: largeCanvas });
  const [vx, vy, vw, vh] = fittedSvg.props.viewBox.split(' ').map(Number);
  assert.ok(vx > 900 && vx < 1000);
  assert.ok(vy > 700 && vy < 800);
  assert.ok(vw > 600 && vw < 800);
  assert.ok(vh > 400 && vh < 600);
});

test('level cards enter briefing directly, keep locked levels disabled and remove footer action', () => {
  const host = createHookHost();
  let entered;
  let endlessOpened = 0;
  const props = { levels: campaignLevels, progress: { unlocked: 1, stars: { 1: 5 } }, selectedIndex: 1,
    theme: 'light', onEnterLevel: index => { entered = index; }, onOpenEndless: () => { endlessOpened++; } };
  try {
    let tree = host.render(StartMenu, props);
    button(tree, '无限模式').props.onClick();
    assert.equal(endlessOpened, 1);
    button(tree, '选择关卡').props.onClick();
    const originalDocument = globalThis.document;
    const originalHTMLElement = globalThis.HTMLElement;
    globalThis.document = { activeElement: null, addEventListener() {}, removeEventListener() {} };
    globalThis.HTMLElement = class {};
    try {
      tree = host.render(StartMenu, props);
      const dialog = nodes(tree, n => n.props?.role === 'dialog')[0];
      assert.equal(nodes(dialog, n => n.type === 'footer').length, 0);
      assert.equal(button(dialog, '开始游戏'), undefined);
      const cards = nodes(dialog, n => n.type === 'button' && n.props.disabled !== undefined);
      assert.equal(cards.length, 6);
      assert.equal(cards[0].props.disabled, false);
      assert.equal(cards[1].props.disabled, true);
      assert.equal(nodes(cards[0], n => n.type === 'i').length, 5);
      button(dialog, '第二章').props.onClick();
      tree = host.render(StartMenu, props);
      const ch2Dialog = nodes(tree, n => n.props?.role === 'dialog')[0];
      assert.equal(nodes(ch2Dialog, n => n.type === 'button' && n.props.disabled !== undefined).length, 6);
      button(ch2Dialog, '第一章').props.onClick();
      tree = host.render(StartMenu, props);
      const ch1Dialog = nodes(tree, n => n.props?.role === 'dialog')[0];
      const ch1Cards = nodes(ch1Dialog, n => n.type === 'button' && n.props.disabled !== undefined);
      ch1Cards[1].props.onClick();
      assert.equal(entered, undefined);
      ch1Cards[0].props.onClick();
      assert.equal(entered, 1);
      tree = host.render(StartMenu, props);
      assert.equal(nodes(tree, n => n.props?.role === 'dialog').length, 0);
    } finally { host.dispose(); globalThis.document = originalDocument; globalThis.HTMLElement = originalHTMLElement; }
  } finally { /* The dialog cleanup runs before restoring DOM globals above. */ }
});

test('level dialog cycles keyboard focus, closes with Escape and restores trigger focus', () => {
  const original = { document: globalThis.document, HTMLElement: globalThis.HTMLElement };
  class Element {
    isConnected = true;
    focus() { globalThis.document.activeElement = this; }
  }
  globalThis.HTMLElement = Element;
  const trigger = new Element(), first = new Element(), last = new Element();
  let keydown;
  globalThis.document = { activeElement: trigger,
    addEventListener(name, callback) { if (name === 'keydown') keydown = callback; },
    removeEventListener() { keydown = undefined; } };
  const host = createHookHost();
  const props = { levels: campaignLevels, progress: { unlocked: 1, stars: {} }, selectedIndex: 1,
    initialLevelMenuOpen: true, theme: 'light' };
  try {
    host.render(StartMenu, props, tree => {
      nodes(tree, n => n.props?.role === 'dialog')[0].props.ref.current = {
        querySelector: () => first, querySelectorAll: () => [first, last] };
    });
    assert.equal(document.activeElement, first);
    let prevented = 0;
    keydown({ key: 'Tab', shiftKey: true, preventDefault() { prevented++; } });
    assert.equal(document.activeElement, last);
    keydown({ key: 'Tab', shiftKey: false, preventDefault() { prevented++; } });
    assert.equal(document.activeElement, first);
    keydown({ key: 'Escape', preventDefault() { prevented++; } });
    const tree = host.render(StartMenu, props);
    assert.equal(nodes(tree, n => n.props?.role === 'dialog').length, 0);
    assert.equal(document.activeElement, trigger);
    assert.equal(prevented, 3);
  } finally { host.dispose(); Object.assign(globalThis, original); }
});

test('workshop detail launches Endless Mode and shares saves with EndlessLobbyModal workshop tab', () => {
  const saved = new Map();
  const original = { localStorage: globalThis.localStorage, window: globalThis.window, document: globalThis.document };
  globalThis.localStorage = {
    getItem: key => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, String(value)),
    removeItem: key => saved.delete(key),
  };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
  globalThis.document = { body: { append() {} }, createElement: () => ({ click() {}, remove() {} }) };

  let startedLevel, startedFresh, openedWorkshop = 0;
  const host = createHookHost();
  const wsProps = {
    onBack() {},
    onOpenEditor() {},
    onPlaytest() {},
    onPlayEndless: (level, fresh) => { startedLevel = level; startedFresh = fresh; },
  };
  try {
    let tree = host.render(WorkshopScreen, wsProps);
    const grid = nodes(tree, n => n.props?.['aria-label'] === '工坊地图')[0];
    nodes(grid, n => n.type === 'button')[0].props.onClick();
    tree = host.render(WorkshopScreen, wsProps);
    button(tree, '无限模式').props.onClick();
    assert.equal(startedLevel.id, 'endless-west-coast');
    assert.equal(startedFresh, true);

    // Save an in-progress Endless run on this Workshop map and verify both Workshop and Endless Lobby recognize it
    const endlessLevel = buildWorkshopEndlessLevel(officialWorkshopMaps[0]);
    const engine = new GameEngine(endlessLevel, 11, { endless: true });
    engine.advanceGameMinutes(30);
    assert.equal(saveRunSnapshot(endlessLevel, engine.toSnapshot()), true);

    tree = host.render(WorkshopScreen, wsProps);
    assert.ok(button(tree, '继续无限 第1天'));
    assert.ok(button(tree, '重开无限'));
    button(tree, '继续无限 第1天').props.onClick();
    assert.equal(startedFresh, false);

    // EndlessLobbyModal switches to 工坊地图 tab and shares the exact same save
    const lobbyHost = createHookHost();
    const lobbyProps = {
      open: true,
      onClose() {},
      onStartEndless: (level, fresh) => { startedLevel = level; startedFresh = fresh; },
      onOpenWorkshop: () => { openedWorkshop++; },
    };
    try {
      let lobbyTree = lobbyHost.render(EndlessLobbyModal, lobbyProps);
      button(lobbyTree, '工坊地图').props.onClick();
      lobbyTree = lobbyHost.render(EndlessLobbyModal, lobbyProps);
      assert.ok(text(lobbyTree).includes('西海岸校区'));
      assert.ok(button(lobbyTree, '继续第 1 天'));
      button(lobbyTree, '继续第 1 天').props.onClick();
      assert.equal(startedLevel.id, 'endless-west-coast');
      assert.equal(startedFresh, false);
      button(lobbyTree, '去工坊').props.onClick();
      assert.equal(openedWorkshop, 1);
    } finally {
      lobbyHost.dispose();
    }
  } finally {
    host.dispose();
    Object.assign(globalThis, original);
  }
});
