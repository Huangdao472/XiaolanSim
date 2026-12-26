import { useEffect, useRef, useState, type CSSProperties } from "react";
import { audioManager } from "../audio/audioManager";
import { parseLevelConfig } from "../content/loadLevel";
import tutorialJson from "../content/maps/tutorial.json";
import type {
  DemandFlowConfig,
  DemandWindow,
  DecorationConfig,
  EdgeConfig,
  LevelConfig,
  Point,
  StationConfig,
  StationGlyph,
  StationKind,
  StationKindWeights,
} from "../types/game";
import { formatShiftRange } from "../lib/format";
import { Icon } from "../ui/Icons";
import {
  exportJsonFileNative,
  exportJsonFileWeb,
  isNativeApp,
  registerBackHandler,
} from "../lib/nativeBridge";
import {
  checkLevelUploadReadiness,
  type WorkshopMap,
} from "../content/workshop";
import {
  loadWorkshopIdentity,
  saveWorkshopIdentity,
  updateWorkshopMap,
  uploadWorkshopMap,
  type WorkshopIdentity,
} from "../lib/workshopApi";
import type { MapTheme } from "../render/MapRenderer";
import { EditorCanvas } from "./EditorCanvas";
import {
  deleteEdgeControlPoint,
  getOrientedSelectionBounds,
  insertEdgeControlPoint,
  moveEdgeControlPoint,
  moveSelectedItems,
  moveStationWithRoads,
  resizeSelectedItems,
  rotateSelectedItems,
} from "./mapEdits";
import { editorToolLabels, type EditorItemSelection, type EditorSelection, type EditorTool } from "./editorTypes";
import {
  defaultFlowConfig,
  inferFlowConfig,
  stationKindFunctions,
} from "../sim/personFlow";
import styles from "./EditorScreen.module.css";

const DRAFT_KEY = "xiaolan-level-draft-v1";
const CREATOR_NAME_KEY = "xiaolan-creator-name";

interface EditorScreenProps {
  initialLevel?: LevelConfig;
  theme: MapTheme;
  onExit: () => void;
  onPlaytest: (level: LevelConfig) => void;
}

const shapeOptions = [
  { value: "rectangle", label: "矩形", className: "rectangle" },
  { value: "ellipse", label: "椭圆", className: "ellipse" },
  { value: "triangle", label: "三角", className: "triangle" },
] as const;

const toolIcons: Record<EditorTool, "cursor" | "marquee" | "map" | "route" | "water" | "tree" | "cube"> = {
  select: "cursor",
  marquee: "marquee",
  station: "map",
  intersection: "route",
  road: "route",
  water: "water",
  park: "tree",
  building: "cube",
};

const stationKinds: Array<{ value: StationKind; label: string }> = [
  { value: "dormitory", label: "宿舍区" },
  { value: "teaching", label: "教学区" },
  { value: "academy", label: "学院楼" },
  { value: "study", label: "自习区" },
  { value: "life", label: "生活区" },
];

const stationGlyphs: Array<{ value: StationGlyph; label: string }> = [
  { value: "dormitory", label: "宿舍" },
  { value: "teaching", label: "教学楼" },
  { value: "academy", label: "学院楼" },
  { value: "study", label: "自习区" },
  { value: "food", label: "食堂" },
  { value: "gate", label: "校门" },
  { value: "hospital", label: "校医院" },
  { value: "parcel", label: "快递点" },
];

const stationPopulationLabels: Record<StationKind, string> = {
  dormitory: "常住学生数",
  teaching: "日常到访人数",
  academy: "日常到访人数",
  study: "自习需求人数",
  life: "日常服务人数",
};

const flowTemplatePresets = [
  { label: "早间上课", minute: 450 },
  { label: "午间转移", minute: 750 },
  { label: "傍晚活动", minute: 900 },
  { label: "晚间返程", minute: 1100 },
];

function cloneLevel(level: LevelConfig): LevelConfig {
  return structuredClone(level);
}

function normalizeWeights(weights: Record<string, number>, stationIds: string[]) {
  const next = Object.fromEntries(
    stationIds.map((id) => [id, Math.max(0, weights[id] ?? 1)]),
  );
  const total = Object.values(next).reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) {
    return Object.fromEntries(stationIds.map((id) => [id, 1 / stationIds.length]));
  }
  return Object.fromEntries(
    Object.entries(next).map(([id, weight]) => [id, Number((weight / total).toFixed(4))]),
  );
}

function normalizeDemand(level: LevelConfig) {
  const ids = level.stations.filter((station) => !station.isIntersection).map((station) => station.id);
  return {
    ...level,
    demandWindows: level.demandWindows.map((window) =>
      window.flow
        ? {
            ...structuredClone(window),
            originWeights: undefined,
            destinationWeights: undefined,
          }
        : {
            ...window,
            originWeights: normalizeWeights(window.originWeights ?? {}, ids),
            destinationWeights: normalizeWeights(window.destinationWeights ?? {}, ids),
          },
    ),
  };
}

function createNewLevel(template: LevelConfig): LevelConfig {
  const source = cloneLevel(template);
  const removedId = "eastgate";
  const stayIds = new Set(source.stations.filter((station) => station.id !== removedId).map((station) => station.id));
  const next: LevelConfig = {
    ...source,
    coordinateSystem: {
      ...source.coordinateSystem,
      width: Math.max(4000, source.coordinateSystem.width),
      height: Math.max(2400, source.coordinateSystem.height),
    },
    id: `custom-${Date.now()}`,
    name: "未命名地图",
    subtitle: "自定义关卡",
    description: "在编辑器中创建自己的校园调度地图。",
    stations: source.stations.filter((station) => station.id !== removedId),
    edges: source.edges.filter(
      (edge) => stayIds.has(edge.from) && stayIds.has(edge.to),
    ),
    decorations: [],
    tutorial: {
      ...source.tutorial,
      title: "自定义运营日",
      description: "观察客流、提前布车，并让站点保持可用运力。",
      goal: "完成一次有效的车辆调运。",
    },
  };
  const normalized = normalizeDemand(next);
  return prepareEditorCanvas({
    ...normalized,
    demandWindows: normalized.demandWindows.map((window) => ({
      ...window,
      flow: defaultFlowConfig(window),
      originWeights: undefined,
      destinationWeights: undefined,
    })),
  });
}

function prepareEditorCanvas(level: LevelConfig) {
  return level;
}

function loadDraft(template: LevelConfig) {
  try {
    const saved = localStorage.getItem(DRAFT_KEY);
    return prepareEditorCanvas(
      saved ? parseLevelConfig(JSON.parse(saved)) : createNewLevel(template),
    );
  } catch {
    return prepareEditorCanvas(createNewLevel(template));
  }
}

function updateWeightsAfterRemove(weights: Record<string, number>, stationId: string) {
  const next = { ...weights };
  delete next[stationId];
  return next;
}

function nextNumericId(prefix: string, existing: string[]) {
  let index = 1;
  while (existing.includes(`${prefix}-${index}`)) index += 1;
  return `${prefix}-${index}`;
}

function minuteToTime(minute: number) {
  return `${String(Math.floor(minute / 60) % 24).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

function timeToMinute(value: string, fallback: number) {
  const [hour = Number.NaN, minute = Number.NaN] = value.split(":").map(Number);
  return Number.isFinite(hour) && Number.isFinite(minute)
    ? Math.max(0, Math.min(1439, hour * 60 + minute))
    : fallback;
}

function stationTruckCount(level: LevelConfig, station: StationConfig) {
  return station.initialTrucks ??
    (station.id === level.unit.truckStartStationId ? level.unit.truckCount : 0);
}

function stationWorkerCount(level: LevelConfig, station: StationConfig) {
  return station.initialWorkers ??
    (station.id === level.unit.truckStartStationId ? level.unit.workerCount : 0);
}

function withExplicitVehicleAllocations(level: LevelConfig): LevelConfig {
  return {
    ...level,
    stations: level.stations.map((station) => ({
      ...station,
      initialTrucks: stationTruckCount(level, station),
      initialWorkers: stationWorkerCount(level, station),
    })),
  };
}

function syncVehicleTotals(level: LevelConfig): LevelConfig {
  const truckCount = level.stations.reduce(
    (sum, station) => sum + (station.initialTrucks ?? 0),
    0,
  );
  const workerCount = level.stations.reduce(
    (sum, station) => sum + (station.initialWorkers ?? 0),
    0,
  );
  const truckStart =
    level.stations.find((station) => (station.initialTrucks ?? 0) > 0)?.id ??
    level.stations.find((station) => station.id === level.unit.truckStartStationId)?.id ??
    level.stations[0]?.id ??
    level.unit.truckStartStationId;
  return {
    ...level,
    unit: {
      ...level.unit,
      truckCount,
      workerCount,
      truckStartStationId: truckStart,
    },
  };
}

export function EditorScreen({ initialLevel, theme, onExit, onPlaytest }: EditorScreenProps) {
  const editorTemplate = initialLevel ?? parseLevelConfig(tutorialJson);
  const [level, setLevel] = useState<LevelConfig>(() => initialLevel ? prepareEditorCanvas(cloneLevel(initialLevel)) : loadDraft(editorTemplate));
  const editorReady = true;
  const templateLevelRef = useRef(editorTemplate);
  const [tool, setTool] = useState<EditorTool>("select");
  const [selection, setSelection] = useState<EditorSelection>(null);
  const [selectedItems, setSelectedItems] = useState<EditorItemSelection[]>([]);
  const [roadStartId, setRoadStartId] = useState<string | null>(null);
  const [roadMode, setRoadMode] = useState<"connect" | "bend">("connect");
  const [decorationShape, setDecorationShape] = useState<NonNullable<DecorationConfig["shape"]>>("rectangle");
  const [pointer, setPointer] = useState<Point | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saveLabel, setSaveLabel] = useState("已载入");
  const [notice, setNotice] = useState<string | null>(null);
  const [historyTick, setHistoryTick] = useState(0);
  const [demandWindowId, setDemandWindowId] = useState<string | null>(null);
  const [flowSourceKind, setFlowSourceKind] = useState<StationKind>("dormitory");
  const [uploadOpen, setUploadOpen] = useState(false);
  const [creatorIdentity, setCreatorIdentity] = useState<WorkshopIdentity | null>(() => loadWorkshopIdentity());
  const [useSavedIdentity, setUseSavedIdentity] = useState(false);
  const [uploadMode, setUploadMode] = useState<"create" | "update">("create");
  const [uploadName, setUploadName] = useState("");
  const [uploadAuthor, setUploadAuthor] = useState("");
  const [uploadPasscode, setUploadPasscode] = useState("");
  const [uploadDescription, setUploadDescription] = useState("");
  const [uploadSubmitting, setUploadSubmitting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedMap, setUploadedMap] = useState<WorkshopMap | null>(null);
  const [uploadedWasUpdate, setUploadedWasUpdate] = useState(false);
  const pastRef = useRef<LevelConfig[]>([]);
  const futureRef = useRef<LevelConfig[]>([]);
  const dragSnapshotRef = useRef<LevelConfig | null>(null);
  const clipboardRef = useRef<{
    stations: StationConfig[];
    decorations: DecorationConfig[];
    edges: EdgeConfig[];
    pasteCount: number;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const latestLevelRef = useRef(level);
  latestLevelRef.current = level;
  const backHandlerRef = useRef<() => boolean>(() => false);
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const uploadStateRef = useRef({ open: false, submitting: false });
  uploadStateRef.current = { open: uploadOpen, submitting: uploadSubmitting };

  // Continuous pointer updates may still be batched when cancellation ends the edit.
  const setDragLevel = (update: (current: LevelConfig) => LevelConfig) => {
    const next = update(latestLevelRef.current);
    latestLevelRef.current = next;
    setLevel(next);
  };

  const pushHistory = (snapshot = latestLevelRef.current) => {
    pastRef.current.push(cloneLevel(snapshot));
    if (pastRef.current.length > 40) pastRef.current.shift();
    futureRef.current = [];
    setHistoryTick((value) => value + 1);
  };

  const commit = (next: LevelConfig) => {
    pushHistory(latestLevelRef.current);
    latestLevelRef.current = next;
    setLevel(next);
    setDirty(true);
    setSaveLabel("未保存");
  };

  const showNotice = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(null), 2200);
  };

  useEffect(() => {
    if (!editorReady || !dirty) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(level));
        setDirty(false);
        setSaveLabel("已自动保存");
      } catch {
        setSaveLabel("自动保存失败");
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [dirty, level]);

  useEffect(() => {
    setRoadStartId(null);
  }, [tool]);

  backHandlerRef.current = () => {
    if (uploadStateRef.current.open) {
      if (!uploadStateRef.current.submitting) {
        setUploadOpen(false);
      }
      return true;
    }
    if (dirtyRef.current) {
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(latestLevelRef.current));
      } catch {
        // Ignore storage failure while exiting via hardware back.
      }
    }
    onExit();
    return true;
  };

  useEffect(() => registerBackHandler(() => backHandlerRef.current(), 50), []);

  const updateStation = (id: string, patch: Partial<StationConfig>, recordHistory = true) => {
    const current = patch.position ? moveStationWithRoads(level, id, patch.position) : level;
    const next = {
      ...current,
      stations: current.stations.map((station) =>
        station.id === id ? { ...station, ...patch } : station,
      ),
    };
    if (recordHistory) commit(next);
    else setLevel(next);
  };

  const moveStation = (id: string, position: Point) => {
    setDragLevel((current) => moveStationWithRoads(current, id, position));
    setDirty(true);
    setSaveLabel("未保存");
  };

  const updateStationAllocation = (
    id: string,
    key: "initialTrucks" | "initialWorkers",
    value: number,
  ) => {
    const explicit = withExplicitVehicleAllocations(level);
    const maximum = key === "initialTrucks" ? 12 : 8;
    const stations = explicit.stations.map((station) =>
      station.id === id
        ? {
            ...station,
            [key]: Math.max(0, Math.min(maximum, Math.round(value))),
          }
        : station,
    );
    commit(syncVehicleTotals({ ...explicit, stations }));
  };

  const addStation = (position: Point, isIntersection = false) => {
    const explicit = withExplicitVehicleAllocations(level);
    const id = nextNumericId("station", level.stations.map((station) => station.id));
    const number = level.stations.length + 1;
    const station: StationConfig = {
      id,
      name: isIntersection ? "路口" : `新站点 ${number}`,
      shortName: isIntersection ? "路口" : `站点${number}`,
      kind: "life",
      glyph: "gate",
      position,
      population: isIntersection ? 0 : 30,
      capacity: isIntersection ? 1 : 30,
      initialAvailable: isIntersection ? 0 : 12,
      initialLowBattery: 0,
      initialUnavailable: 0,
      initialWaiting: 0,
      initialTrucks: 0,
      initialWorkers: 0,
      ...(isIntersection ? { isIntersection: true } : {}),
    };
    const next = normalizeDemand({
      ...syncVehicleTotals(explicit),
      stations: [...explicit.stations, station],
    });
    commit(next);
    audioManager.playSfx("editorPlace");
    setSelection({ type: "station", id });
    setSelectedItems([{ type: "station", id }]);
    showNotice(isIntersection ? "已添加路口" : "已添加站点");
  };

  const addRoad = (stationId: string) => {
    if (!roadStartId) {
      setRoadStartId(stationId);
      setSelection({ type: "station", id: stationId });
      audioManager.playSfx("station");
      showNotice("请选择第二个站点");
      return;
    }
    if (roadStartId === stationId) {
      setRoadStartId(null);
      audioManager.playSfx("click");
      showNotice("已取消道路起点");
      return;
    }
    if (
      level.edges.some(
        (edge) =>
          (edge.from === roadStartId && edge.to === stationId) ||
          (edge.from === stationId && edge.to === roadStartId),
      )
    ) {
      setRoadStartId(null);
      audioManager.playSfx("error");
      showNotice("这两个站点已经连接");
      return;
    }
    const from = level.stations.find((station) => station.id === roadStartId);
    const to = level.stations.find((station) => station.id === stationId);
    if (!from || !to) return;
    const length = Math.max(1, Math.hypot(to.position.x - from.position.x, to.position.y - from.position.y));
    const edgeId = `edge-${from.id}-${to.id}`;
    const next: LevelConfig = {
      ...level,
      edges: [
        ...level.edges,
        {
          id: edgeId,
          from: from.id,
          to: to.id,
          points: [from.position, to.position],
          minutes: Number((1.4 + length / 140).toFixed(1)),
          arterial: true,
          peakCongestion: 1.2,
        },
      ],
    };
    commit(next);
    audioManager.playSfx("editorPlace");
    setSelection({ type: "edge", id: edgeId });
    setRoadStartId(null);
    showNotice("道路已连接");
  };

  const addDecoration = (type: DecorationConfig["type"], position: Point, shape: NonNullable<DecorationConfig["shape"]>) => {
    const id = nextNumericId(
      `deco-${type}`,
      (level.decorations ?? []).map((decoration) => decoration.id),
    );
    const decorationWidth = type === "building" ? 108 : 216;
    const decorationHeight = type === "building" ? 47 : 115;
    const decoration: DecorationConfig = {
      id,
      type,
      x: Math.max(
        0,
        Math.min(level.coordinateSystem.width - decorationWidth, position.x - decorationWidth / 2),
      ),
      y: Math.max(
        0,
        Math.min(level.coordinateSystem.height - decorationHeight, position.y - decorationHeight / 2),
      ),
      width: decorationWidth,
      height: decorationHeight,
      rotation: 0,
      shape,
      ...(type === "water" ? { rings: 3 } : {}),
    };
    commit({ ...level, decorations: [...(level.decorations ?? []), decoration] });
    audioManager.playSfx("editorPlace");
    setSelection({ type: "decoration", id });
    setSelectedItems([{ type: "decoration", id }]);
    showNotice("已添加地图装饰");
  };

  const moveDecoration = (id: string, position: Point) => {
    setDragLevel((current) => ({
      ...current,
      decorations: (current.decorations ?? []).map((decoration) =>
        decoration.id === id ? { ...decoration, ...position } : decoration,
      ),
    }));
    setDirty(true);
  };

  const resolveActiveItems = (): EditorItemSelection[] => {
    if (selectedItems.length > 0) return selectedItems;
    if (selection?.type === "station") return [{ type: "station", id: selection.id }];
    if (selection?.type === "decoration") return [{ type: "decoration", id: selection.id }];
    return [];
  };

  const buildClipboardPayload = (current: LevelConfig, items: EditorItemSelection[]) => {
    const stationIds = [...new Set(items.filter((item) => item.type === "station").map((item) => item.id))];
    const decorationIds = [...new Set(items.filter((item) => item.type === "decoration").map((item) => item.id))];
    const stations = stationIds
      .map((id) => current.stations.find((station) => station.id === id))
      .filter((item): item is StationConfig => Boolean(item))
      .map((station) => structuredClone(station));
    const decorations = decorationIds
      .map((id) => current.decorations?.find((decoration) => decoration.id === id))
      .filter((item): item is DecorationConfig => Boolean(item))
      .map((decoration) => structuredClone(decoration));
    if (!stations.length && !decorations.length) return null;
    const copiedStationSet = new Set(stations.map((station) => station.id));
    const edges = current.edges
      .filter((edge) => copiedStationSet.has(edge.from) && copiedStationSet.has(edge.to))
      .map((edge) => structuredClone(edge));
    return { stations, decorations, edges, pasteCount: 0 };
  };

  const insertCopiedPayload = (
    current: LevelConfig,
    payload: { stations: StationConfig[]; decorations: DecorationConfig[]; edges: EdgeConfig[] },
    offset: number,
    noticeText: string,
  ) => {
    const worldW = current.coordinateSystem.width;
    const worldH = current.coordinateSystem.height;
    const shiftX = Math.max(
      0,
      Math.min(
        offset,
        ...payload.stations.map((station) => worldW - 1 - station.position.x),
        ...payload.decorations.map((decoration) => worldW - decoration.width - decoration.x),
      ),
    );
    const shiftY = Math.max(
      0,
      Math.min(
        offset,
        ...payload.stations.map((station) => worldH - 1 - station.position.y),
        ...payload.decorations.map((decoration) => worldH - decoration.height - decoration.y),
      ),
    );

    const idMap = new Map<string, string>();
    const usedStationIds = current.stations.map((station) => station.id);
    const stations = payload.stations.map((source) => {
      const id = nextNumericId("station", usedStationIds);
      usedStationIds.push(id);
      idMap.set(source.id, id);
      return {
        ...structuredClone(source),
        id,
        position: {
          x: Math.max(1, Math.min(worldW - 1, source.position.x + shiftX)),
          y: Math.max(1, Math.min(worldH - 1, source.position.y + shiftY)),
        },
      };
    });

    const usedDecorationIds = (current.decorations ?? []).map((decoration) => decoration.id);
    const decorations = payload.decorations.map((source) => {
      const id = nextNumericId(`deco-${source.type}`, usedDecorationIds);
      usedDecorationIds.push(id);
      return {
        ...structuredClone(source),
        id,
        x: Math.max(0, Math.min(Math.max(0, worldW - source.width), source.x + shiftX)),
        y: Math.max(0, Math.min(Math.max(0, worldH - source.height), source.y + shiftY)),
      };
    });

    if (!stations.length && !decorations.length) return false;

    const usedEdgeIds = current.edges.map((candidate) => candidate.id);
    const edges = payload.edges.flatMap((edge) => {
      const from = idMap.get(edge.from);
      const to = idMap.get(edge.to);
      if (!from || !to) return [];
      const id = nextNumericId("edge", usedEdgeIds);
      usedEdgeIds.push(id);
      return [{
        ...structuredClone(edge),
        id,
        from,
        to,
        points: edge.points.map((point) => ({
          x: Math.max(1, Math.min(worldW - 1, point.x + shiftX)),
          y: Math.max(1, Math.min(worldH - 1, point.y + shiftY)),
        })),
      }];
    });

    const merged = normalizeDemand({
      ...current,
      stations: [...current.stations, ...stations],
      decorations: [...(current.decorations ?? []), ...decorations],
      edges: [...current.edges, ...edges],
    });
    commit(stations.length > 0 ? syncVehicleTotals(merged) : merged);

    const nextSelection: EditorItemSelection[] = [
      ...stations.map((station) => ({ type: "station" as const, id: station.id })),
      ...decorations.map((decoration) => ({ type: "decoration" as const, id: decoration.id })),
      ...edges.flatMap((edge) =>
        edge.points.flatMap((_, index) =>
          index > 0 && index < edge.points.length - 1
            ? [{ type: "edgePoint" as const, id: edge.id, index }]
            : [],
        ),
      ),
    ];
    setSelectedItems(nextSelection);
    setSelection(
      nextSelection.length === 1
        ? nextSelection[0]!.type === "station"
          ? { type: "station", id: nextSelection[0]!.id }
          : nextSelection[0]!.type === "decoration"
            ? { type: "decoration", id: nextSelection[0]!.id }
            : null
        : null,
    );
    showNotice(noticeText);
    return true;
  };

  const duplicateSelection = () => {
    const current = latestLevelRef.current;
    const payload = buildClipboardPayload(current, resolveActiveItems());
    if (!payload) return;
    insertCopiedPayload(current, payload, 24, "已复制所选内容");
  };

  const copySelection = (silent = false) => {
    const payload = buildClipboardPayload(latestLevelRef.current, resolveActiveItems());
    if (!payload) return false;
    clipboardRef.current = payload;
    if (!silent) {
      audioManager.playSfx("select");
      const count = payload.stations.length + payload.decorations.length;
      showNotice(`已复制 ${count} 个元素（Ctrl+V 粘贴）`);
    }
    return true;
  };

  const pasteSelection = () => {
    const clip = clipboardRef.current;
    if (!clip) return false;
    clip.pasteCount += 1;
    const count = clip.stations.length + clip.decorations.length;
    const ok = insertCopiedPayload(
      latestLevelRef.current,
      clip,
      clip.pasteCount * 28,
      `已粘贴 ${count} 个元素`,
    );
    if (ok) audioManager.playSfx("editorPlace");
    return ok;
  };

  const selectAllItems = () => {
    const current = latestLevelRef.current;
    const allItems: EditorItemSelection[] = [
      ...current.stations.map((station) => ({ type: "station" as const, id: station.id })),
      ...(current.decorations ?? []).map((decoration) => ({ type: "decoration" as const, id: decoration.id })),
      ...current.edges.flatMap((edge) =>
        edge.points.flatMap((_, index) =>
          index > 0 && index < edge.points.length - 1
            ? [{ type: "edgePoint" as const, id: edge.id, index }]
            : [],
        ),
      ),
    ];
    if (!allItems.length) return;
    setTool("select");
    setSelectedItems(allItems);
    setSelection(
      allItems.length === 1
        ? allItems[0]!.type === "station"
          ? { type: "station", id: allItems[0]!.id }
          : allItems[0]!.type === "decoration"
            ? { type: "decoration", id: allItems[0]!.id }
            : null
        : null,
    );
    showNotice(`已全选 ${allItems.length} 个元素`);
  };

  const nudgeSelection = (dx: number, dy: number) => {
    const items = resolveActiveItems();
    if (!items.length) return;
    commit(moveSelectedItems(latestLevelRef.current, items, { x: dx, y: dy }));
  };

  const rotateSelectionBy = (deltaRadians: number) => {
    const items = resolveActiveItems();
    if (!items.length) return;
    const bounds = getOrientedSelectionBounds(latestLevelRef.current, items);
    if (!bounds) return;
    commit(rotateSelectedItems(latestLevelRef.current, items, deltaRadians, bounds.center));
  };

  const moveEdgeControl = (id: string, position: Point, index: number) => {
    setDragLevel((current) => moveEdgeControlPoint(current, id, position, index));
    setDirty(true);
  };

  const moveSelected = (items: EditorItemSelection[], delta: Point) => {
    const base = dragSnapshotRef.current ?? latestLevelRef.current;
    setDragLevel(() => moveSelectedItems(base, items, delta));
    setDirty(true);
    setSaveLabel("未保存");
  };

  const resizeCanvas = (width: number, height: number) => {
    setDragLevel((current) => ({ ...current, coordinateSystem: { ...current.coordinateSystem, width, height } }));
    setDirty(true);
  };

  const insertEdgePoint = (id: string, position: Point) => {
    commit(insertEdgeControlPoint(level, id, position));
    audioManager.playSfx("editorPlace");
    setSelection({ type: "edge", id });
    showNotice("已在道路上添加折点");
  };

  const removeEdgePoint = (id: string, index: number) => {
    commit(deleteEdgeControlPoint(level, id, index));
    setSelection({ type: "edge", id });
    setSelectedItems([]);
  };

  const beginEdit = () => {
    dragSnapshotRef.current = cloneLevel(latestLevelRef.current);
  };

  const endEdit = () => {
    if (!dragSnapshotRef.current) return;
    if (JSON.stringify(dragSnapshotRef.current) !== JSON.stringify(latestLevelRef.current)) {
      pushHistory(dragSnapshotRef.current);
    }
    dragSnapshotRef.current = null;
    setDirty(true);
    setSaveLabel("未保存");
  };

  const performDeleteSelection = (noticeText?: string) => {
    const current = latestLevelRef.current;
    const activeItems = resolveActiveItems();
    if (activeItems.length > 0) {
      const stationIds = new Set(activeItems.filter((item) => item.type === "station").map((item) => item.id));
      const decorationIds = new Set(activeItems.filter((item) => item.type === "decoration").map((item) => item.id));
      const edgePointKeys = new Set(
        activeItems
          .filter((item): item is Extract<EditorItemSelection, { type: "edgePoint" }> => item.type === "edgePoint")
          .map((item) => `${item.id}:${item.index}`),
      );

      let next: LevelConfig = current;
      if (stationIds.size > 0) {
        const explicit = withExplicitVehicleAllocations(current);
        const stations = explicit.stations.filter((station) => !stationIds.has(station.id));
        const edges = explicit.edges
          .filter((edge) => !stationIds.has(edge.from) && !stationIds.has(edge.to))
          .map((edge) => ({
            ...edge,
            points: edge.points.filter(
              (_, index) =>
                index === 0 ||
                index === edge.points.length - 1 ||
                !edgePointKeys.has(`${edge.id}:${index}`),
            ),
          }));
        const demandWindows = explicit.demandWindows.map((window) => {
          let originWeights = window.originWeights;
          let destinationWeights = window.destinationWeights;
          for (const id of stationIds) {
            if (originWeights) originWeights = updateWeightsAfterRemove(originWeights, id);
            if (destinationWeights) destinationWeights = updateWeightsAfterRemove(destinationWeights, id);
          }
          return { ...window, originWeights, destinationWeights };
        });
        next = syncVehicleTotals(
          normalizeDemand({
            ...explicit,
            stations,
            edges,
            decorations: (explicit.decorations ?? []).filter((decoration) => !decorationIds.has(decoration.id)),
            demandWindows,
          }),
        );
      } else {
        next = {
          ...current,
          decorations: (current.decorations ?? []).filter((decoration) => !decorationIds.has(decoration.id)),
          edges: current.edges.map((edge) => ({
            ...edge,
            points: edge.points.filter(
              (_, index) =>
                index === 0 ||
                index === edge.points.length - 1 ||
                !edgePointKeys.has(`${edge.id}:${index}`),
            ),
          })),
        };
      }
      commit(next);
      audioManager.playSfx("editorUndo");
      setSelection(null);
      setSelectedItems([]);
      if (noticeText) showNotice(noticeText);
      return;
    }

    if (selection?.type === "edge") {
      commit({ ...current, edges: current.edges.filter((edge) => edge.id !== selection.id) });
      audioManager.playSfx("editorUndo");
      setSelection(null);
      setSelectedItems([]);
      if (noticeText) showNotice(noticeText);
    }
  };

  const deleteSelection = () => performDeleteSelection();

  const cutSelection = () => {
    if (!copySelection(true)) return;
    performDeleteSelection("已剪切所选内容（Ctrl+V 粘贴）");
  };

  const undo = () => {
    const previous = pastRef.current.pop();
    if (!previous) return;
    futureRef.current.push(cloneLevel(latestLevelRef.current));
    latestLevelRef.current = previous;
    setLevel(previous);
    setSelection(null);
    setSelectedItems([]);
    setDirty(true);
    setHistoryTick((value) => value + 1);
    audioManager.playSfx("editorUndo");
  };

  const redo = () => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(cloneLevel(latestLevelRef.current));
    latestLevelRef.current = next;
    setLevel(next);
    setSelection(null);
    setSelectedItems([]);
    setDirty(true);
    setHistoryTick((value) => value + 1);
    audioManager.playSfx("select");
  };

  const saveNow = () => {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(level));
      setDirty(false);
      setSaveLabel("已保存");
      audioManager.playSfx("arrive");
      showNotice("草稿已保存");
    } catch {
      audioManager.playSfx("error");
      showNotice("保存失败");
    }
  };

  const exportLevel = () => {
    const json = JSON.stringify(level, null, 2);
    const filename = `${level.name || "custom-map"}.json`;
    if (!isNativeApp()) {
      exportJsonFileWeb(filename, json);
      return;
    }
    void exportJsonFileNative(filename, json)
      .then((result) => {
        if (result.mode === "cancelled") return;
        showNotice(
          result.mode === "saved" && result.path
            ? `地图已保存至 ${result.path}`
            : "已调起系统分享/保存地图 JSON",
        );
      })
      .catch(() => {
        audioManager.playSfx("error");
        showNotice("地图导出失败");
      });
  };

  const importLevel = async (file: File | undefined) => {
    if (!file) return;
    try {
      const imported = parseLevelConfig(JSON.parse(await file.text()));
      commit(prepareEditorCanvas(normalizeDemand(imported)));
      setSelection(null);
      setSelectedItems([]);
      showNotice("地图已导入");
    } catch (error) {
      showNotice(error instanceof Error ? error.message : "地图导入失败");
    }
  };

  const playtest = () => {
    try {
      const validated = parseLevelConfig(cloneLevel(level));
      localStorage.setItem(DRAFT_KEY, JSON.stringify(validated));
      onPlaytest(validated);
    } catch (error) {
      showNotice(error instanceof Error ? error.message : "地图配置不完整");
    }
  };

  const openUploadModal = () => {
    const current = cloneLevel(latestLevelRef.current);
    const readinessError = checkLevelUploadReadiness(current);
    if (readinessError) {
      audioManager.playSfx("error");
      showNotice(readinessError);
      return;
    }
    const savedIdentity = loadWorkshopIdentity();
    setCreatorIdentity(savedIdentity);
    let savedAuthor = "";
    try {
      savedAuthor = localStorage.getItem(CREATOR_NAME_KEY) ?? "";
    } catch {
      savedAuthor = "";
    }
    const canUpdateOwned = Boolean(
      savedIdentity &&
      current.id.startsWith("community-") &&
      current.subtitle === `${savedIdentity.author} 创作`,
    );
    setUseSavedIdentity(Boolean(savedIdentity));
    setUploadMode(canUpdateOwned ? "update" : "create");
    setUploadName(current.name.trim());
    setUploadAuthor(savedIdentity?.author ?? savedAuthor);
    setUploadPasscode("");
    setUploadDescription(current.description.trim());
    setUploadError(null);
    setUploadedMap(null);
    setUploadedWasUpdate(false);
    audioManager.playSfx("modalOpen");
    setUploadOpen(true);
  };

  const closeUploadModal = () => {
    if (uploadSubmitting) return;
    audioManager.playSfx("modalClose");
    setUploadOpen(false);
  };

  const submitUpload = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (uploadSubmitting) return;
    const trimmedName = uploadName.trim();
    const activeIdentity = useSavedIdentity ? creatorIdentity : null;
    const trimmedAuthor = (activeIdentity?.author ?? uploadAuthor).trim();
    const trimmedDescription = uploadDescription.trim();
    if (!trimmedName) {
      setUploadError("请输入地图名称");
      audioManager.playSfx("error");
      return;
    }
    if (!trimmedAuthor) {
      setUploadError("请输入你的昵称或署名");
      audioManager.playSfx("error");
      return;
    }
    if (!activeIdentity) {
      const codeLen = [...uploadPasscode].length;
      if (codeLen < 4 || codeLen > 32) {
        setUploadError("请输入 4–32 位管理口令（用于保护昵称及后续跨设备管理）");
        audioManager.playSfx("error");
        return;
      }
    }
    setUploadSubmitting(true);
    setUploadError(null);
    try {
      const validated = parseLevelConfig(cloneLevel(latestLevelRef.current));
      const isUpdate =
        uploadMode === "update" &&
        validated.id.startsWith("community-") &&
        Boolean(activeIdentity);
      const result = isUpdate
        ? await updateWorkshopMap(validated.id, {
            name: trimmedName,
            author: trimmedAuthor,
            sessionToken: activeIdentity?.sessionToken,
            description: trimmedDescription,
            level: validated,
          })
        : await uploadWorkshopMap({
            name: trimmedName,
            author: trimmedAuthor,
            passcode: activeIdentity ? undefined : uploadPasscode,
            sessionToken: activeIdentity?.sessionToken,
            description: trimmedDescription,
            level: validated,
          });
      saveWorkshopIdentity(result.identity);
      setCreatorIdentity(result.identity);
      try {
        localStorage.setItem(CREATOR_NAME_KEY, result.identity.author);
      } catch {
        // Ignore restricted storage when saving creator name preference.
      }
      const syncedLevel: LevelConfig = {
        ...latestLevelRef.current,
        id: result.map.id,
        name: result.map.level.name,
        subtitle: result.map.level.subtitle,
        description: result.map.level.description,
      };
      latestLevelRef.current = syncedLevel;
      setLevel(syncedLevel);
      try {
        localStorage.setItem(DRAFT_KEY, JSON.stringify(syncedLevel));
        setDirty(false);
        setSaveLabel("已保存");
      } catch {
        // Ignore storage errors during post-upload draft sync.
      }
      setUploadedMap(result.map);
      setUploadedWasUpdate(isUpdate);
      audioManager.playSfx("complete");
      showNotice(isUpdate ? "地图已更新" : "地图已上传到创意工坊");
    } catch (error) {
      audioManager.playSfx("error");
      setUploadError(error instanceof Error ? error.message : "上传失败，请检查网络后重试");
    } finally {
      setUploadSubmitting(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if (uploadStateRef.current.open) {
        if (event.key === "Escape" && !uploadStateRef.current.submitting) {
          event.preventDefault();
          setUploadOpen(false);
        }
        return;
      }
      const target = event.target as HTMLElement | null;
      const editingText =
        target &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
          target.isContentEditable);
      if (editingText) return;

      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const code = event.code ?? "";
      const hasTextSelection =
        typeof window !== "undefined" &&
        typeof window.getSelection === "function" &&
        Boolean(window.getSelection()?.toString());

      if (mod && (key === "z" || code === "KeyZ")) {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (mod && (key === "y" || code === "KeyY")) {
        event.preventDefault();
        redo();
      } else if (mod && (key === "c" || code === "KeyC")) {
        if (hasTextSelection) return;
        if (copySelection()) event.preventDefault();
      } else if (mod && (key === "x" || code === "KeyX")) {
        if (hasTextSelection) return;
        if (resolveActiveItems().length > 0) {
          event.preventDefault();
          cutSelection();
        }
      } else if (mod && (key === "v" || code === "KeyV")) {
        if (!clipboardRef.current) return;
        event.preventDefault();
        pasteSelection();
      } else if (mod && (key === "d" || code === "KeyD")) {
        event.preventDefault();
        duplicateSelection();
      } else if (mod && (key === "a" || code === "KeyA")) {
        event.preventDefault();
        selectAllItems();
      } else if (mod && (key === "s" || code === "KeyS")) {
        event.preventDefault();
        saveNow();
      } else if (!mod && !event.altKey && (event.key === "Delete" || event.key === "Backspace")) {
        if (resolveActiveItems().length > 0 || selection) {
          event.preventDefault();
          deleteSelection();
        }
      } else if (!mod && !event.altKey && event.key === "Escape") {
        setRoadStartId(null);
        setSelection(null);
        setSelectedItems([]);
      } else if (!mod && !event.altKey && ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) {
        if (resolveActiveItems().length === 0) return;
        event.preventDefault();
        const step = event.shiftKey ? 20 : 2;
        if (event.key === "ArrowUp") nudgeSelection(0, -step);
        else if (event.key === "ArrowDown") nudgeSelection(0, step);
        else if (event.key === "ArrowLeft") nudgeSelection(-step, 0);
        else if (event.key === "ArrowRight") nudgeSelection(step, 0);
      } else if (!mod && !event.altKey && (event.key === "[" || event.key === "]" || code === "BracketLeft" || code === "BracketRight")) {
        if (resolveActiveItems().length === 0) return;
        event.preventDefault();
        const deg = event.shiftKey ? 5 : 15;
        const dir = event.key === "[" || code === "BracketLeft" ? -1 : 1;
        rotateSelectionBy((dir * deg * Math.PI) / 180);
      } else if (!mod && !event.altKey && !event.shiftKey && (key === "v" || code === "KeyV")) {
        setTool("select");
      } else if (!mod && !event.altKey && !event.shiftKey && (key === "m" || code === "KeyM")) {
        setTool("marquee");
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  const selectedStation =
    selection?.type === "station"
      ? level.stations.find((station) => station.id === selection.id)
      : null;
  const selectedEdge =
    selection?.type === "edge"
      ? level.edges.find((edge) => edge.id === selection.id)
      : null;
  const selectedDecoration =
    selection?.type === "decoration"
      ? level.decorations?.find((decoration) => decoration.id === selection.id)
      : null;
  const activeDemandWindow =
    level.demandWindows.find((window) => window.id === demandWindowId) ??
    level.demandWindows[0] ??
    null;
  const editableFlow = activeDemandWindow
    ? inferFlowConfig(level, activeDemandWindow)
    : null;
  const activeSourceRule =
    editableFlow?.sources.find((source) => source.kind === flowSourceKind) ??
    editableFlow?.sources[0] ??
    null;
  const updateDemandWindow = (
    id: string,
    update: (window: DemandWindow) => DemandWindow,
  ) => {
    commit({
      ...level,
      demandWindows: level.demandWindows.map((window) =>
        window.id === id ? update(window) : window,
      ),
    });
  };

  const applyFlow = (window: DemandWindow, flow: DemandFlowConfig) => {
    updateDemandWindow(window.id, (current) => ({
      ...current,
      flow,
      originWeights: undefined,
      destinationWeights: undefined,
    }));
  };

  const applyFlowPreset = (minute: number, label: string) => {
    if (!activeDemandWindow) return;
    applyFlow(
      activeDemandWindow,
      defaultFlowConfig({ ...activeDemandWindow, startMinute: minute }),
    );
    showNotice(`已应用${label}模板`);
  };

  const updateSourceShare = (kind: StationKind, share: number) => {
    if (!activeDemandWindow || !editableFlow) return;
    const sources = editableFlow.sources.some((source) => source.kind === kind)
      ? editableFlow.sources.map((source) =>
          source.kind === kind ? { ...source, share: Math.max(0, share) } : source,
        )
      : [
          ...editableFlow.sources,
          {
            kind,
            share: Math.max(0, share),
            destinationKindWeights: editableFlow.sources[0]?.destinationKindWeights ?? {
              life: 1,
            },
          },
        ];
    applyFlow(activeDemandWindow, { ...editableFlow, sources });
  };

  const updateDestinationWeight = (
    sourceKind: StationKind,
    destinationKind: StationKind,
    weight: number,
  ) => {
    if (!activeDemandWindow || !editableFlow) return;
    const sources = editableFlow.sources.map((source) =>
      source.kind === sourceKind
        ? {
            ...source,
            destinationKindWeights: {
              ...source.destinationKindWeights,
              [destinationKind]: Math.max(0, weight),
            },
          }
        : source,
    );
    applyFlow(activeDemandWindow, { ...editableFlow, sources });
  };

  if (!editorReady) {
    return <div className={styles.screen} role="status">正在载入地图编辑器…</div>;
  }

  return (
    <div className={styles.screen}>
      <header className={styles.header}>
        <button type="button" className={styles.backButton} onClick={onExit} aria-label="退出编辑器" title="退出编辑器">
          <Icon name="exit" size={18} />
        </button>
        <div className={styles.editorBrand}>
          <span><Icon name="map" size={19} /></span>
          <div><small>MAP STUDIO</small><strong>地图编辑器</strong></div>
        </div>
        <input
          className={styles.mapName}
          value={level.name}
          onChange={(event) => commit({ ...level, name: event.target.value })}
          aria-label="地图名称"
          placeholder="输入地图名称"
        />
        <span className={dirty ? styles.saveDirty : styles.saveState}>{saveLabel}</span>
        <div className={styles.headerActions}>
          <div className={styles.actionGroup}>
            <button type="button" data-sfx="none" onClick={undo} disabled={pastRef.current.length === 0} aria-label="撤销" title="撤销 (Ctrl+Z)">
              <Icon name="undo" size={16} />
            </button>
            <button type="button" data-sfx="none" onClick={redo} disabled={futureRef.current.length === 0} aria-label="重做" title="重做 (Ctrl+Y / Ctrl+Shift+Z)">
              <Icon name="redo" size={16} />
            </button>
            <button type="button" data-sfx="select" onClick={duplicateSelection} disabled={!selectedItems.some((item) => item.type === "station" || item.type === "decoration") && selection?.type !== "decoration" && selection?.type !== "station"} aria-label="复制所选内容" title="快速复制 (Ctrl+D) · 也可 Ctrl+C / Ctrl+V">
              <Icon name="copy" size={16} />
            </button>
          </div>
          <div className={styles.actionGroup}>
            <button type="button" data-sfx="none" onClick={saveNow} title="保存草稿 (Ctrl+S)">
              <Icon name="save" size={16} /><span>保存</span>
            </button>
            <button type="button" onClick={() => fileInputRef.current?.click()} title="导入 JSON 地图">
              <Icon name="upload" size={15} /><span>导入</span>
            </button>
            <button type="button" data-sfx="arrive" onClick={exportLevel} title="导出 JSON 地图">
              <Icon name="download" size={15} /><span>导出</span>
            </button>
            <button type="button" data-sfx="none" onClick={openUploadModal} title="上传地图到创意工坊">
              <Icon name="spark" size={15} /><span>上传</span>
            </button>
          </div>
          <button type="button" data-sfx="task" className={styles.playButton} onClick={playtest}>
            <Icon name="play" size={15} /><span>试玩</span>
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept={isNativeApp() ? ".json,application/json,text/plain,*/*" : ".json,application/json"}
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void importLevel(file);
          }}
        />
      </header>

      <main className={styles.workspace}>
        <aside className={styles.toolbar} aria-label="编辑工具栏">
          {(Object.keys(toolIcons) as EditorTool[]).map((item) => (
            <button
              type="button"
              key={item}
              data-sfx="select"
              className={tool === item ? styles.toolActive : ""}
              onClick={() => setTool(item)}
              aria-label={editorToolLabels[item]}
              title={editorToolLabels[item]}
            >
              <Icon name={toolIcons[item]} size={19} />
              <span>{editorToolLabels[item]}</span>
            </button>
          ))}
        </aside>

        <section className={styles.canvasPanel}>
          <EditorCanvas
            theme={theme}
            level={level}
            tool={tool}
            selection={selection}
            selectedItems={selectedItems}
            roadMode={roadMode}
            roadStartId={roadStartId}
            onSelect={setSelection}
            onSelectItems={setSelectedItems}
            onAddStation={addStation}
            onAddRoad={addRoad}
            onAddDecoration={addDecoration}
            decorationShape={decorationShape}
            onInsertEdgePoint={insertEdgePoint}
            onMoveStation={moveStation}
            onMoveDecoration={moveDecoration}
            onMoveEdgeControl={moveEdgeControl}
            onMoveSelected={moveSelected}
            onRotateSelected={(items, angle, pivot) => {
              const base = dragSnapshotRef.current ?? latestLevelRef.current;
              setDragLevel(() => rotateSelectedItems(base, items, angle, pivot));
              setDirty(true);
            }}
            onResizeSelected={(items, bounds, handle, handleId, preserveAspect) => {
              const base = dragSnapshotRef.current ?? latestLevelRef.current;
              setDragLevel(() => resizeSelectedItems(base, items, bounds, handle, handleId, preserveAspect));
              setDirty(true);
            }}
            onResizeCanvas={resizeCanvas}
            onBeginEdit={beginEdit}
            onEndEdit={endEdit}
            onPointerPosition={setPointer}
          />
          <div className={styles.canvasTitle}>
            <span>{level.stations.length} 站点</span>
            <i />
            <span>{level.edges.length} 路段</span>
            <i />
            <span>{level.decorations?.length ?? 0} 装饰</span>
          </div>

          {["water", "park", "building"].includes(tool) && (
            <aside
              className={styles.subToolbar}
              style={{
                "--subbar-top": tool === "water" ? "274px" : tool === "park" ? "332px" : "390px",
              } as CSSProperties}
              role="radiogroup"
              aria-label="选择图形"
            >
              <span className={styles.subBarLabel}>{editorToolLabels[tool]}图形</span>
              <div className={styles.subBarOptions}>
                {shapeOptions.map((shape) => {
                  const shapeClass = styles["shape" + shape.className[0]!.toUpperCase() + shape.className.slice(1)];
                  return (
                    <button
                      type="button"
                      key={shape.value}
                      className={decorationShape === shape.value ? styles.subOptionActive : styles.subOption}
                      onClick={() => setDecorationShape(shape.value)}
                      aria-label={shape.label}
                      title={shape.label}
                    >
                      <i className={`${styles.shapeSwatch} ${shapeClass}`} />
                      <span>{shape.label}</span>
                    </button>
                  );
                })}
              </div>
            </aside>
          )}

          {tool === "road" && (
            <aside
              className={styles.subToolbar}
              style={{ "--subbar-top": "218px" } as CSSProperties}
              role="radiogroup"
              aria-label="道路功能"
            >
              <span className={styles.subBarLabel}>道路模式</span>
              <div className={styles.subBarOptions}>
                <button
                  type="button"
                  className={roadMode === "connect" ? styles.subOptionActive : styles.subOption}
                  onClick={() => setRoadMode("connect")}
                >
                  连接站点
                </button>
                <button
                  type="button"
                  className={roadMode === "bend" ? styles.subOptionActive : styles.subOption}
                  onClick={() => setRoadMode("bend")}
                >
                  添加折点
                </button>
              </div>
            </aside>
          )}
        </section>

        <aside className={styles.inspector}>
          <div className={styles.inspectorTitle}>
            <span>INSPECTOR</span>
            <strong>
              {selectedStation?.name ??
                (selectedEdge ? "路段属性" : selectedDecoration ? "装饰属性" : "地图设置")}
            </strong>
          </div>

          {selectedStation ? selectedStation.isIntersection ? (
            <div className={styles.form}>
              <p className={styles.help}>路口仅作为道路连接节点，不参与运营或客流计算。</p>
              <div className={styles.formRow}>
                <label>X 坐标<input type="number" min="0" max={level.coordinateSystem.width} value={selectedStation.position.x} onChange={(event) => updateStation(selectedStation.id, { position: { ...selectedStation.position, x: Number(event.target.value) } })} /></label>
                <label>Y 坐标<input type="number" min="0" max={level.coordinateSystem.height} value={selectedStation.position.y} onChange={(event) => updateStation(selectedStation.id, { position: { ...selectedStation.position, y: Number(event.target.value) } })} /></label>
              </div>
              <button type="button" className={styles.deleteButton} onClick={deleteSelection}>删除路口</button>
            </div>
          ) : (
            <div className={styles.form}>
              <label>站点名称<input value={selectedStation.name} onChange={(event) => updateStation(selectedStation.id, { name: event.target.value })} /></label>
              <label>简称<input value={selectedStation.shortName} maxLength={6} onChange={(event) => updateStation(selectedStation.id, { shortName: event.target.value })} /></label>
              <div className={styles.formRow}>
                <label>X 坐标<input type="number" min="0" max={level.coordinateSystem.width} step="0.01" value={selectedStation.position.x} onChange={(event) => updateStation(selectedStation.id, { position: { ...selectedStation.position, x: Math.max(0, Math.min(level.coordinateSystem.width, Number(event.target.value))) } })} /></label>
                <label>Y 坐标<input type="number" min="0" max={level.coordinateSystem.height} step="0.01" value={selectedStation.position.y} onChange={(event) => updateStation(selectedStation.id, { position: { ...selectedStation.position, y: Math.max(0, Math.min(level.coordinateSystem.height, Number(event.target.value))) } })} /></label>
              </div>
              <div className={styles.formRow}>
                <label>区域<select value={selectedStation.kind} onChange={(event) => updateStation(selectedStation.id, { kind: event.target.value as StationKind })}>
                  {stationKinds.map((kind) => <option key={kind.value} value={kind.value}>{kind.label}</option>)}
                </select></label>
                <label>图标<select value={selectedStation.glyph ?? "food"} onChange={(event) => updateStation(selectedStation.id, { glyph: event.target.value as StationGlyph })}>
                  {stationGlyphs.map((glyph) => <option key={glyph.value} value={glyph.value}>{glyph.label}</option>)}
                </select></label>
              </div>
              <label>{stationPopulationLabels[selectedStation.kind]}<input type="number" min="0" step="1" value={selectedStation.population} onChange={(event) => updateStation(selectedStation.id, { population: Math.max(0, Number(event.target.value)) })} /></label>
              <p className={styles.help}>{stationKindFunctions[selectedStation.kind]}。同类站点的流动会按人数分摊。</p>
              <div className={styles.formRow}>
                <label>容量<input type="number" min="1" value={selectedStation.capacity} onChange={(event) => updateStation(selectedStation.id, { capacity: Math.max(1, Number(event.target.value)) })} /></label>
                <label>初始车辆<input type="number" min="0" max={level.unit.bikeLimit} value={selectedStation.initialAvailable} onChange={(event) => updateStation(selectedStation.id, { initialAvailable: Math.max(0, Math.min(level.unit.bikeLimit, Number(event.target.value))) })} /></label>
              </div>
              <details className={styles.advancedSection}>
                <summary>库存与人员</summary>
                <div className={styles.advancedContent}>
                  <div className={styles.formRow}>
                    <label>初始低电量<input type="number" min="0" value={selectedStation.initialLowBattery} onChange={(event) => updateStation(selectedStation.id, { initialLowBattery: Math.max(0, Number(event.target.value)) })} /></label>
                    <label>初始等待<input type="number" min="0" value={selectedStation.initialWaiting} onChange={(event) => updateStation(selectedStation.id, { initialWaiting: Math.max(0, Number(event.target.value)) })} /></label>
                  </div>
                  <div className={styles.formRow}>
                    <label>初始拖车<input type="number" min="0" max="12" value={stationTruckCount(level, selectedStation)} onChange={(event) => updateStationAllocation(selectedStation.id, "initialTrucks", Number(event.target.value))} /></label>
                    <label>初始维修工<input type="number" min="0" max="8" value={stationWorkerCount(level, selectedStation)} onChange={(event) => updateStationAllocation(selectedStation.id, "initialWorkers", Number(event.target.value))} /></label>
                  </div>
                </div>
              </details>
              <button type="button" className={styles.deleteButton} onClick={deleteSelection}>删除站点</button>
            </div>
          ) : selectedEdge ? (
            <div className={styles.form}>
              <div className={styles.edgeTitle}>
                <strong>{level.stations.find((station) => station.id === selectedEdge.from)?.shortName}</strong>
                <Icon name="arrow" size={15} />
                <strong>{level.stations.find((station) => station.id === selectedEdge.to)?.shortName}</strong>
              </div>
              <div className={styles.formRow}>
                <label>通行分钟<input type="number" min="0.2" step="0.1" value={selectedEdge.minutes} onChange={(event) => commit({ ...level, edges: level.edges.map((edge) => edge.id === selectedEdge.id ? { ...edge, minutes: Math.max(0.2, Number(event.target.value)) } : edge) })} /></label>
                <label>高峰倍率<input type="number" min="1" step="0.05" value={selectedEdge.peakCongestion} onChange={(event) => commit({ ...level, edges: level.edges.map((edge) => edge.id === selectedEdge.id ? { ...edge, peakCongestion: Math.max(1, Number(event.target.value)) } : edge) })} /></label>
              </div>
              <label className={styles.checkRow}><input type="checkbox" checked={selectedEdge.arterial} onChange={(event) => commit({ ...level, edges: level.edges.map((edge) => edge.id === selectedEdge.id ? { ...edge, arterial: event.target.checked } : edge) })} />主干道</label>
              <p className={styles.help}>在“道路 / 加折点”模式下点击路段添加折点。</p>
              {selectedEdge.points.length > 2 && (
                <div className={styles.pointList}>
                  <span>已有折点</span>
                  {selectedEdge.points.slice(1, -1).map((point, index) => (
                    <div className={styles.pointRow} key={selectedEdge.id + "-" + (index + 1)}>
                      <span>折点 {index + 1} · {Math.round(point.x)}, {Math.round(point.y)}</span>
                      <button type="button" onClick={() => removeEdgePoint(selectedEdge.id, index + 1)}>删除</button>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" className={styles.deleteButton} onClick={deleteSelection}>删除道路</button>
            </div>
          ) : selectedDecoration ? (
            <div className={styles.form}>
              <div className={styles.decorationType}>
                {selectedDecoration.type === "water" ? "水域" : selectedDecoration.type === "park" ? "绿地" : "建筑"}
              </div>
              <div className={styles.formRow}>
                <label>X 坐标<input type="number" min="0" max={level.coordinateSystem.width} step="0.01" value={selectedDecoration.x} onChange={(event) => commit({ ...level, decorations: (level.decorations ?? []).map((item) => item.id === selectedDecoration.id ? { ...item, x: Number(event.target.value) } : item) })} /></label>
                <label>Y 坐标<input type="number" min="0" max={level.coordinateSystem.height} step="0.01" value={selectedDecoration.y} onChange={(event) => commit({ ...level, decorations: (level.decorations ?? []).map((item) => item.id === selectedDecoration.id ? { ...item, y: Number(event.target.value) } : item) })} /></label>
              </div>
              <div className={styles.formRow}>
                <label>宽度<input type="number" min="1" max={level.coordinateSystem.width} step="0.01" value={selectedDecoration.width} onChange={(event) => commit({ ...level, decorations: (level.decorations ?? []).map((item) => item.id === selectedDecoration.id ? { ...item, width: Math.max(1, Number(event.target.value)) } : item) })} /></label>
                <label>高度<input type="number" min="1" max={level.coordinateSystem.height} step="0.01" value={selectedDecoration.height} onChange={(event) => commit({ ...level, decorations: (level.decorations ?? []).map((item) => item.id === selectedDecoration.id ? { ...item, height: Math.max(1, Number(event.target.value)) } : item) })} /></label>
              </div>
              <p className={styles.help}>拖动选框右上角旋转，右下角缩放；旋转围绕选框中心进行。</p>
              <button type="button" className={styles.deleteButton} onClick={deleteSelection}>删除装饰</button>
            </div>
          ) : (
            <div className={styles.form}>
              <label>地图名称<input value={level.name} onChange={(event) => commit({ ...level, name: event.target.value })} /></label>
              <label>地图说明<textarea value={level.description} onChange={(event) => commit({ ...level, description: event.target.value })} /></label>
              <div className={styles.formRow}>
                <label>初始资金<input type="number" value={level.startingFunds} onChange={(event) => commit({ ...level, startingFunds: Number(event.target.value) })} /></label>
                <label>拖车总数<input type="number" value={level.stations.reduce((sum, station) => sum + stationTruckCount(level, station), 0)} disabled /></label>
              </div>
              <div className={styles.formRow}>
                <label>单车容量<input type="number" min="1" value={level.unit.truckCapacity} onChange={(event) => commit({ ...level, unit: { ...level.unit, truckCapacity: Math.max(1, Math.round(Number(event.target.value))) } })} /></label>
                <label>站点单车上限<input type="number" min="1" value={level.unit.bikeLimit} onChange={(event) => commit({ ...level, unit: { ...level.unit, bikeLimit: Math.max(1, Math.round(Number(event.target.value))) } })} /></label>
              </div>
              <div className={styles.formRow}>
                <label>开始时间<input type="time" value={minuteToTime(level.startMinute)} onChange={(event) => {
                  const nextStart = timeToMinute(event.target.value, level.startMinute);
                  const rawEnd = level.endMinute % 1440;
                  const nextEnd = rawEnd <= nextStart ? rawEnd + 1440 : rawEnd;
                  commit({ ...level, startMinute: nextStart, endMinute: nextEnd });
                }} /></label>
                <label>结束时间<input type="time" value={minuteToTime(level.endMinute)} onChange={(event) => {
                  const rawEnd = timeToMinute(event.target.value, level.endMinute % 1440);
                  const nextEnd = rawEnd <= level.startMinute ? rawEnd + 1440 : rawEnd;
                  commit({ ...level, endMinute: nextEnd });
                }} /></label>
              </div>
              {activeDemandWindow && editableFlow && (
                <details className={styles.advancedSection}>
                  <summary>客流与人员流动</summary>
                  <div className={styles.flowEditor}>
                  <div className={styles.flowPresets}>
                    <span>选择最接近的出行场景</span>
                    <div>
                      {flowTemplatePresets.map((preset) => (
                        <button
                          type="button"
                          key={preset.label}
                          onClick={() => applyFlowPreset(preset.minute, preset.label)}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className={styles.flowPresetHint}>
                    系统会自动安排主要出行人群和目的地，通常无需调整权重。
                  </p>
                  <div className={styles.flowHeading}>
                    <span>编辑时段</span>
                    <select
                      value={activeDemandWindow.id}
                      onChange={(event) => setDemandWindowId(event.target.value)}
                      aria-label="选择客流时段"
                    >
                      {level.demandWindows.map((window) => (
                        <option key={window.id} value={window.id}>
                          {minuteToTime(window.startMinute)} {window.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className={styles.formRow}>
                    <label>时段名称<input value={activeDemandWindow.label} onChange={(event) => updateDemandWindow(activeDemandWindow.id, (window) => ({ ...window, label: event.target.value }))} /></label>
                    <label>
                      客流量 · {activeDemandWindow.baseRate < 2.5 ? "低" : activeDemandWindow.baseRate < 5 ? "适中" : activeDemandWindow.baseRate < 7 ? "高" : "极高"}
                      <input
                        type="range"
                        min="0.5"
                        max="10"
                        step="0.25"
                        value={activeDemandWindow.baseRate}
                        onChange={(event) => updateDemandWindow(activeDemandWindow.id, (window) => ({ ...window, baseRate: Math.max(0, Number(event.target.value)) }))}
                      />
                    </label>
                  </div>
                  <div className={styles.formRow}>
                    <label>时段开始<input type="time" value={minuteToTime(activeDemandWindow.startMinute)} onChange={(event) => updateDemandWindow(activeDemandWindow.id, (window) => ({ ...window, startMinute: timeToMinute(event.target.value, window.startMinute) }))} /></label>
                    <label>时段结束<input type="time" value={minuteToTime(activeDemandWindow.endMinute)} onChange={(event) => updateDemandWindow(activeDemandWindow.id, (window) => ({ ...window, endMinute: timeToMinute(event.target.value, window.endMinute) }))} /></label>
                  </div>
                    <details className={styles.weightDetails}>
                      <summary>高级规则（通常不用改）</summary>
                      <div className={styles.weightContent}>
                        <div className={styles.flowGrid}>
                          {stationKinds.map((kind) => {
                            const source = editableFlow.sources.find((item) => item.kind === kind.value);
                            return (
                              <label key={kind.value} title={stationKindFunctions[kind.value]}>
                                {kind.label}
                                <input type="number" min="0" step="0.05" value={source?.share ?? 0} onChange={(event) => updateSourceShare(kind.value, Number(event.target.value))} />
                              </label>
                            );
                          })}
                        </div>
                        <label>
                          来源类型
                          <select value={activeSourceRule?.kind ?? flowSourceKind} onChange={(event) => setFlowSourceKind(event.target.value as StationKind)}>
                            {stationKinds.filter((kind) => editableFlow.sources.some((source) => source.kind === kind.value)).map((kind) => (
                              <option key={kind.value} value={kind.value}>{kind.label}</option>
                            ))}
                          </select>
                        </label>
                        {activeSourceRule && (
                          <>
                            <div className={styles.flowGrid}>
                              {stationKinds.map((kind) => (
                                <label key={kind.value}>
                                  {kind.label}
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.05"
                                    value={activeSourceRule.destinationKindWeights[kind.value] ?? 0}
                                    onChange={(event) => updateDestinationWeight(activeSourceRule.kind, kind.value, Number(event.target.value))}
                                  />
                                </label>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    </details>
                  </div>
                </details>
              )}
              <div className={styles.formRow}>
                <label>维修工人总数<input type="number" value={level.stations.reduce((sum, station) => sum + stationWorkerCount(level, station), 0)} disabled /></label>
                <label>拖车日薪<input type="number" min="0" value={level.unit.truckWage} onChange={(event) => commit({ ...level, unit: { ...level.unit, truckWage: Math.max(0, Number(event.target.value)) } })} /></label>
              </div>
              <div className={styles.summary}>
                <span>运营时间</span><strong>{formatShiftRange(level.startMinute, level.endMinute)}</strong>
                <span>拖车日薪</span><strong>{level.unit.truckWage}</strong>
                <span>车队规模</span><strong>{level.unit.truckCount} 辆</strong>
                <span>维修工人</span><strong>{level.unit.workerCount} 人</strong>
              </div>
              <button type="button" className={styles.secondaryButton} onClick={() => { const created = createNewLevel(templateLevelRef.current); commit(created); setSelection(null); setDemandWindowId(null); setFlowSourceKind("dormitory"); }}>新建空白模板</button>
            </div>
          )}
        </aside>
      </main>

      <footer className={styles.statusbar}>
        <span>{editorToolLabels[tool]}</span>
        <i />
        <span>{pointer ? `${pointer.x.toFixed(2)}, ${pointer.y.toFixed(2)}` : "—"}</span>
        <b>
          {roadStartId
            ? "选择第二个站点完成道路"
            : `坐标 0–${level.coordinateSystem.width} × 0–${level.coordinateSystem.height} · 0.01 精度`}
        </b>
        <em>{dirty ? "草稿有未保存修改" : "草稿就绪"}</em>
      </footer>

      {notice && <div className={styles.notice}>{notice}</div>}

      {uploadOpen && (
        <div
          className={styles.uploadBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) closeUploadModal();
          }}
        >
          <section
            className={styles.uploadDialog}
            role="dialog"
            aria-modal="true"
            aria-label="上传地图到创意工坊"
          >
            <header className={styles.uploadHeader}>
              <div>
                <span>WORKSHOP PUBLISH</span>
                <h2>上传到创意工坊</h2>
              </div>
              <button
                type="button"
                data-sfx="none"
                className={styles.uploadClose}
                onClick={closeUploadModal}
                disabled={uploadSubmitting}
                aria-label="关闭上传窗口"
              >
                <Icon name="close" size={18} />
              </button>
            </header>

            {uploadedMap ? (
              <div className={styles.uploadSuccess}>
                <div className={styles.uploadSuccessBadge}>
                  <Icon name="check" size={22} />
                </div>
                <h3>{uploadedWasUpdate ? "更新成功" : "上传成功"}</h3>
                <p>
                  地图「<strong>{uploadedMap.level.name}</strong>」已{uploadedWasUpdate ? "在创意工坊更新" : "发布到创意工坊列表"}，署名
                  「<strong>{uploadedMap.creator.name}</strong>」。所有玩家现在都可以浏览、试玩与下载这张地图。
                </p>
                <div className={styles.uploadActions}>
                  <button type="button" className={styles.secondaryButton} onClick={closeUploadModal}>
                    继续编辑
                  </button>
                  <button
                    type="button"
                    data-sfx="task"
                    className={styles.primaryButton}
                    onClick={() => {
                      setUploadOpen(false);
                      onExit();
                    }}
                  >
                    前往创意工坊查看
                  </button>
                </div>
              </div>
            ) : (
              <form className={styles.uploadForm} onSubmit={(event) => void submitUpload(event)}>
                <p className={styles.uploadIntro}>
                  无需注册账号。首次使用昵称时设置一个好记的管理口令，即可防止昵称被冒用并在换设备时找回管理权限。
                </p>

                {useSavedIdentity && creatorIdentity ? (
                  <div className={styles.identityBanner}>
                    <div>
                      <small>当前创作者身份</small>
                      <strong>{creatorIdentity.author}</strong>
                    </div>
                    <button
                      type="button"
                      className={styles.secondaryButton}
                      disabled={uploadSubmitting}
                      onClick={() => {
                        setUseSavedIdentity(false);
                        setUploadMode("create");
                        setUploadPasscode("");
                        setUploadError(null);
                      }}
                    >
                      切换昵称
                    </button>
                  </div>
                ) : (
                  <>
                    <label>
                      <span>你的昵称 / 署名 <em>*</em></span>
                      <input
                        type="text"
                        maxLength={24}
                        required
                        value={uploadAuthor}
                        disabled={uploadSubmitting}
                        onChange={(event) => setUploadAuthor(event.target.value)}
                        placeholder="例如：张三"
                      />
                    </label>
                    <label>
                      <span>管理口令 <em>*</em></span>
                      <input
                        type="password"
                        minLength={4}
                        maxLength={32}
                        required
                        value={uploadPasscode}
                        disabled={uploadSubmitting}
                        onChange={(event) => setUploadPasscode(event.target.value)}
                        placeholder="4–32 位字符（首次使用自动认领此昵称）"
                      />
                    </label>
                  </>
                )}

                {useSavedIdentity && creatorIdentity && level.id.startsWith("community-") && (
                  <div className={styles.modeSwitch} role="radiogroup" aria-label="上传方式">
                    <button
                      type="button"
                      className={uploadMode === "update" ? styles.modeActive : undefined}
                      disabled={uploadSubmitting}
                      onClick={() => setUploadMode("update")}
                    >
                      覆盖更新原图
                    </button>
                    <button
                      type="button"
                      className={uploadMode === "create" ? styles.modeActive : undefined}
                      disabled={uploadSubmitting}
                      onClick={() => setUploadMode("create")}
                    >
                      发布为全新地图
                    </button>
                  </div>
                )}

                <label>
                  <span>地图名称 <em>*</em></span>
                  <input
                    type="text"
                    maxLength={40}
                    required
                    value={uploadName}
                    disabled={uploadSubmitting}
                    onChange={(event) => setUploadName(event.target.value)}
                    placeholder="例如：海韵湖早高峰挑战"
                  />
                </label>
                <label>
                  <span>地图简介（选填）</span>
                  <textarea
                    rows={3}
                    maxLength={240}
                    value={uploadDescription}
                    disabled={uploadSubmitting}
                    onChange={(event) => setUploadDescription(event.target.value)}
                    placeholder="简单介绍这张地图的地形、客流高峰或玩法亮点…"
                  />
                </label>
                <div className={styles.summary}>
                  <span>站点数量</span><strong>{level.stations.length} 个</strong>
                  <span>道路数量</span><strong>{level.edges.length} 条</strong>
                  <span>运营时段</span><strong>{formatShiftRange(level.startMinute, level.endMinute)}</strong>
                </div>
                {uploadError && <p className={styles.uploadError} role="alert">{uploadError}</p>}
                <div className={styles.uploadActions}>
                  <button
                    type="button"
                    className={styles.secondaryButton}
                    disabled={uploadSubmitting}
                    onClick={closeUploadModal}
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    data-sfx="task"
                    className={styles.primaryButton}
                    disabled={uploadSubmitting}
                  >
                    {uploadSubmitting ? "正在提交…" : uploadMode === "update" && useSavedIdentity ? "确认更新" : "确认上传"}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
