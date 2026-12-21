import { findShortestPath, pointAlongPath, pointAlongPathRightOffset, pointAlongTimedPath, pointAlongTimedPathRightOffset } from "../sim/pathfinding";
import { stationBikeLimit, stationOccupancy } from "../sim/GameEngine";
import { stationDemandColor, stationGlyph } from "../lib/stationVisuals";
import { resolveDemandWeights, type ResolvedDemandWeights } from "../sim/personFlow";
import { stationGlyphPaths } from "../lib/stationGlyphs";
import type { EdgeConfig, GameState, LevelConfig, Point, StationConfig, StationGlyph, StationState } from "../types/game";

const WORLD_WIDTH = 1200;
const WORLD_HEIGHT = 720;
export const MAX_MAP_ZOOM = 5.0;
export type MapFitMode = "contain" | "cover";

export type MapTheme = "light" | "dark";

interface MapPalette {
  backdropStart: string;
  backdropMid: string;
  backdropEnd: string;
  glow: string;
  grid: string;
  water: string;
  waterLine: string;
  park: string;
  parkAlt: string;
  building: string;
  buildingLine: string;
  roadEdge: string;
  roadFill: string;
  roadDash: string;
  peakLine: string;
  label: string;
  labelText: string;
  labelShadow: string;
  selectedLabel: string;
  selectedLabelText: string;
  nodeShell: string;
  trip: string;
  tripGlow: string;
  truck: string;
  truckLight: string;
}

function contentViewBounds(state: GameState) {
  const minX = Math.min(
    ...state.level.stations.map((station) => station.position.x),
    ...state.level.edges.flatMap((edge) => edge.points.map((point) => point.x)),
    ...(state.level.decorations ?? []).map((decoration) => decoration.x),
  );
  const maxX = Math.max(
    ...state.level.stations.map((station) => station.position.x),
    ...state.level.edges.flatMap((edge) => edge.points.map((point) => point.x)),
    ...(state.level.decorations ?? []).map((decoration) => decoration.x + decoration.width),
  );
  const minY = Math.min(
    ...state.level.stations.map((station) => station.position.y),
    ...state.level.edges.flatMap((edge) => edge.points.map((point) => point.y)),
    ...(state.level.decorations ?? []).map((decoration) => decoration.y),
  );
  const maxY = Math.max(
    ...state.level.stations.map((station) => station.position.y),
    ...state.level.edges.flatMap((edge) => edge.points.map((point) => point.y)),
    ...(state.level.decorations ?? []).map((decoration) => decoration.y + decoration.height),
  );
  const paddingX = Math.max(220, (maxX - minX) * 0.12);
  const paddingY = Math.max(180, (maxY - minY) * 0.12);
  return {
    x: minX - paddingX,
    y: minY - paddingY,
    width: Math.max(1, maxX - minX + paddingX * 2),
    height: Math.max(1, maxY - minY + paddingY * 2),
  };
}

function nearestRoadLaneOffset(level: LevelConfig, point: Point) {
  let closestDistance = Number.POSITIVE_INFINITY;
  let laneWidth = 15;
  for (const edge of level.edges) {
    for (let index = 1; index < edge.points.length; index += 1) {
      const start = edge.points[index - 1];
      const end = edge.points[index];
      if (!start || !end) continue;
      const dx = end.x - start.x;
      const dy = end.y - start.y;
      const lengthSquared = dx * dx + dy * dy;
      const progress = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1,
        ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared));
      const distance = Math.hypot(point.x - (start.x + dx * progress), point.y - (start.y + dy * progress));
      if (distance < closestDistance) {
        closestDistance = distance;
        laneWidth = edge.arterial ? 19 : 15;
      }
    }
  }
  return laneWidth / 4;
}

const palettes: Record<MapTheme, MapPalette> = {
  light: {
    backdropStart: "#dff0ff",
    backdropMid: "#edf6ff",
    backdropEnd: "#e5f1ff",
    glow: "rgba(109, 177, 255, 0.2)",
    grid: "rgba(52, 107, 174, 0.09)",
    water: "#9ed1ff",
    waterLine: "rgba(255, 255, 255, 0.78)",
    park: "#c4e8b7",
    parkAlt: "#b8e2d0",
    building: "#ffffff",
    buildingLine: "rgba(54, 102, 158, 0.24)",
    roadEdge: "#7c9ec2",
    roadFill: "#e6eef7",
    roadDash: "#5f88b5",
    peakLine: "rgba(239, 153, 54, 0.34)",
    label: "rgba(255, 255, 255, 0.94)",
    labelText: "#16375c",
    labelShadow: "rgba(22, 67, 119, 0.12)",
    selectedLabel: "#1167e8",
    selectedLabelText: "#ffffff",
    nodeShell: "#ffffff",
    trip: "#1578ff",
    tripGlow: "rgba(21, 120, 255, 0.17)",
    truck: "#1268ed",
    truckLight: "#dcecff",
  },
  dark: {
    backdropStart: "#102944",
    backdropMid: "#194166",
    backdropEnd: "#123454",
    glow: "rgba(70, 140, 220, 0.16)",
    grid: "rgba(150, 190, 230, 0.11)",
    water: "#0e3457",
    waterLine: "rgba(155, 207, 255, 0.2)",
    park: "#0d2d33",
    parkAlt: "#122d42",
    building: "#244b70",
    buildingLine: "rgba(128, 179, 235, 0.12)",
    roadEdge: "#385e86",
    roadFill: "#102844",
    roadDash: "#79a8dc",
    peakLine: "rgba(255, 183, 83, 0.35)",
    label: "rgba(13, 37, 66, 0.95)",
    labelText: "#edf6ff",
    labelShadow: "rgba(0, 0, 0, 0.27)",
    selectedLabel: "#2b83ff",
    selectedLabelText: "#ffffff",
    nodeShell: "#0a1b31",
    trip: "#4b9cff",
    tripGlow: "rgba(74, 157, 255, 0.2)",
    truck: "#2f86ff",
    truckLight: "#dcecff",
  },
};

export interface DragDispatchPreview {
  sourceId: string;
  currentScreen: Point;
  targetId: string | null;
  count: number;
  statusText: string;
  valid: boolean;
}

export interface TutorialCanvasGuide {
  kind: "tap-station" | "route-arrow" | "drag-demo";
  fromStationId?: string;
  targetStationId: string;
  label?: string;
}

export interface MapDrawOptions {
  selectedStationId: string | null;
  selectedUnitId?: string | null;
  hoveredStationId: string | null;
  previewPath: Point[] | null;
  dispatchSourceId: string | null;
  dragDispatch?: DragDispatchPreview | null;
  tutorialGuide?: TutorialCanvasGuide | null;
  showGrid: boolean;
  showRoutes: boolean;
  timeSeconds: number;
  staticAtmosphere?: boolean;
}

interface ViewState {
  zoom: number;
  panX: number;
  panY: number;
}

interface Transform {
  scale: number;
  offsetX: number;
  offsetY: number;
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

const WORKER_WRENCH_PATH_DATA =
  "M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z";

interface SkyKeyframe {
  minute: number;
  start: [number, number, number];
  mid: [number, number, number];
  end: [number, number, number];
  glow: [number, number, number, number];
  glowX: number;
  glowY: number;
}

const LIGHT_SKY_KEYFRAMES: SkyKeyframe[] = [
  // Deep night / pre-dawn
  { minute: 0, start: [122, 154, 198], mid: [138, 168, 210], end: [108, 140, 186], glow: [170, 206, 255, 0.26], glowX: 0.78, glowY: 0.18 },
  { minute: 330, start: [148, 174, 212], mid: [176, 192, 224], end: [152, 178, 214], glow: [255, 194, 132, 0.24], glowX: 0.2, glowY: 0.22 },
  // Warm golden-peach dawn (06:30 - 07:45)
  { minute: 420, start: [255, 219, 172], mid: [255, 236, 212], end: [236, 222, 240], glow: [255, 182, 82, 0.42], glowX: 0.16, glowY: 0.18 },
  // Fresh morning brightening (08:45)
  { minute: 525, start: [224, 240, 255], mid: [240, 248, 255], end: [218, 238, 255], glow: [255, 234, 168, 0.26], glowX: 0.28, glowY: 0.14 },
  // Bright coastal midday (11:30 - 15:30)
  { minute: 720, start: [198, 230, 255], mid: [226, 244, 255], end: [204, 234, 255], glow: [132, 206, 255, 0.28], glowX: 0.52, glowY: 0.14 },
  { minute: 930, start: [206, 234, 255], mid: [232, 246, 255], end: [216, 238, 255], glow: [255, 226, 162, 0.22], glowX: 0.74, glowY: 0.18 },
  // Vivid coastal golden-orange sunset (17:45 - 18:45)
  { minute: 1095, start: [255, 190, 138], mid: [255, 218, 182], end: [216, 198, 238], glow: [255, 124, 66, 0.44], glowX: 0.84, glowY: 0.22 },
  // Cool blue-violet dusk (19:30)
  { minute: 1170, start: [164, 180, 222], mid: [184, 194, 230], end: [142, 168, 212], glow: [220, 152, 186, 0.28], glowX: 0.86, glowY: 0.26 },
  // Evening nightfall (20:30 - 24:00)
  { minute: 1245, start: [122, 154, 198], mid: [138, 168, 210], end: [108, 140, 186], glow: [170, 206, 255, 0.26], glowX: 0.78, glowY: 0.18 },
  { minute: 1440, start: [122, 154, 198], mid: [138, 168, 210], end: [108, 140, 186], glow: [170, 206, 255, 0.26], glowX: 0.78, glowY: 0.18 },
];

const DARK_SKY_KEYFRAMES: SkyKeyframe[] = [
  { minute: 0, start: [6, 17, 34], mid: [10, 27, 52], end: [5, 13, 28], glow: [78, 144, 228, 0.18], glowX: 0.76, glowY: 0.18 },
  { minute: 345, start: [16, 28, 56], mid: [24, 38, 70], end: [12, 23, 48], glow: [232, 148, 86, 0.18], glowX: 0.18, glowY: 0.22 },
  // Dawn amber-indigo
  { minute: 420, start: [46, 44, 78], mid: [62, 52, 86], end: [28, 39, 72], glow: [255, 158, 78, 0.34], glowX: 0.16, glowY: 0.18 },
  // Crisp cyan-blue daytime dark mode
  { minute: 540, start: [16, 52, 92], mid: [25, 72, 118], end: [14, 44, 80], glow: [82, 178, 255, 0.26], glowX: 0.45, glowY: 0.16 },
  { minute: 930, start: [18, 54, 94], mid: [28, 74, 120], end: [16, 46, 82], glow: [104, 184, 255, 0.22], glowX: 0.7, glowY: 0.18 },
  // Sunset plum-amber
  { minute: 1095, start: [62, 36, 76], mid: [82, 48, 84], end: [36, 32, 68], glow: [255, 118, 66, 0.38], glowX: 0.84, glowY: 0.22 },
  // Dusk transition
  { minute: 1180, start: [22, 30, 60], mid: [30, 42, 76], end: [15, 24, 50], glow: [168, 124, 224, 0.22], glowX: 0.82, glowY: 0.22 },
  // Midnight deep blue
  { minute: 1260, start: [6, 17, 34], mid: [10, 27, 52], end: [5, 13, 28], glow: [78, 144, 228, 0.18], glowX: 0.76, glowY: 0.18 },
  { minute: 1440, start: [6, 17, 34], mid: [10, 27, 52], end: [5, 13, 28], glow: [78, 144, 228, 0.18], glowX: 0.76, glowY: 0.18 },
];

function lerpChannel(a: number, b: number, t: number) {
  return Math.round(a + (b - a) * t);
}

function sampleSkyAtmosphere(renderMinute: number, theme: MapTheme) {
  const minute = ((renderMinute % 1440) + 1440) % 1440;
  const frames = theme === "dark" ? DARK_SKY_KEYFRAMES : LIGHT_SKY_KEYFRAMES;
  let prev = frames[0]!;
  let next = frames[frames.length - 1]!;
  for (let i = 1; i < frames.length; i += 1) {
    const candidate = frames[i]!;
    if (minute <= candidate.minute) {
      prev = frames[i - 1]!;
      next = candidate;
      break;
    }
  }
  const span = Math.max(1, next.minute - prev.minute);
  const t = Math.max(0, Math.min(1, (minute - prev.minute) / span));
  const rgb = (a: [number, number, number], b: [number, number, number]) =>
    `rgb(${lerpChannel(a[0], b[0], t)}, ${lerpChannel(a[1], b[1], t)}, ${lerpChannel(a[2], b[2], t)})`;
  const glowAlpha = prev.glow[3] + (next.glow[3] - prev.glow[3]) * t;
  return {
    start: rgb(prev.start, next.start),
    mid: rgb(prev.mid, next.mid),
    end: rgb(prev.end, next.end),
    glow: `rgba(${lerpChannel(prev.glow[0], next.glow[0], t)}, ${lerpChannel(prev.glow[1], next.glow[1], t)}, ${lerpChannel(prev.glow[2], next.glow[2], t)}, ${glowAlpha.toFixed(3)})`,
    glowZero: `rgba(${lerpChannel(prev.glow[0], next.glow[0], t)}, ${lerpChannel(prev.glow[1], next.glow[1], t)}, ${lerpChannel(prev.glow[2], next.glow[2], t)}, 0)`,
    glowX: prev.glowX + (next.glowX - prev.glowX) * t,
    glowY: prev.glowY + (next.glowY - prev.glowY) * t,
  };
}

export class MapRenderer {
  private canvas: HTMLCanvasElement;
  private context: CanvasRenderingContext2D;
  private baseCanvas = document.createElement("canvas");
  private baseContext: CanvasRenderingContext2D;
  private layerCanvas = document.createElement("canvas");
  private layerContext: CanvasRenderingContext2D | null;
  private baseLayerKey = "";
  private baseLevel: GameState["level"] | null = null;
  private cachedLevel: LevelConfig | null = null;
  private cachedDemandKey = "";
  private cachedDemandBaseRate = 0;
  private cachedDemandWeights: ResolvedDemandWeights | null = null;
  private stationConfigMap = new Map<string, StationConfig>();
  private stationMinNeighborDist = new Map<string, number>();
  private cachedViewBounds: { x: number; y: number; width: number; height: number } | null = null;
  private glyphPathCache = new Map<StationGlyph, Path2D>();
  private workerWrenchPath: Path2D | null = null;
  private baseResolution = 2;
  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;
  private worldWidth = WORLD_WIDTH;
  private worldHeight = WORLD_HEIGHT;
  private viewOriginX = 0;
  private viewOriginY = 0;
  private viewWidth = WORLD_WIDTH;
  private viewHeight = WORLD_HEIGHT;
  private view: ViewState = { zoom: 1, panX: 0, panY: 0 };
  private targetZoom = 1;
  private targetPanX = 0;
  private targetPanY = 0;
  private fitMode: MapFitMode = "contain";

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext("2d");
    const baseContext = this.baseCanvas.getContext("2d");
    if (!context || !baseContext) throw new Error("当前浏览器不支持 Canvas 2D");
    this.context = context;
    this.baseContext = baseContext;
    this.layerContext = this.layerCanvas.getContext("2d");
    this.baseCanvas.width = WORLD_WIDTH * this.baseResolution;
    this.baseCanvas.height = WORLD_HEIGHT * this.baseResolution;
    this.layerCanvas.width = WORLD_WIDTH * this.baseResolution;
    this.layerCanvas.height = WORLD_HEIGHT * this.baseResolution;
  }

  resize(width: number, height: number, dpr: number) {
    this.cssWidth = Math.max(1, width);
    this.cssHeight = Math.max(1, height);
    this.dpr = dpr;
    this.canvas.width = Math.max(1, Math.ceil(this.cssWidth * dpr));
    this.canvas.height = Math.max(1, Math.ceil(this.cssHeight * dpr));
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
  }

  resetView() {
    this.targetZoom = this.defaultZoom();
    this.targetPanX = 0;
    this.targetPanY = 0;
  }

  /** Immediately commit target zoom/pan without waiting for easing frames. */
  snapView() {
    this.view.zoom = this.targetZoom;
    this.view.panX = this.targetPanX;
    this.view.panY = this.targetPanY;
  }

  /**
   * "contain" fits the whole campus into the viewport (landscape default).
   * "cover" zooms in so the map fills a tall portrait viewport; players pan sideways.
   */
  setFitMode(mode: MapFitMode) {
    if (this.fitMode === mode) return;
    this.fitMode = mode;
    this.resetView();
  }

  getFitMode() {
    return this.fitMode;
  }

  private defaultZoom() {
    if (this.fitMode !== "cover") return 1;
    const widthRatio = this.cssWidth / Math.max(1, this.viewWidth);
    const heightRatio = this.cssHeight / Math.max(1, this.viewHeight);
    const contain = Math.min(widthRatio, heightRatio);
    const cover = Math.max(widthRatio, heightRatio);
    return Math.max(1, Math.min(MAX_MAP_ZOOM * 0.55, (cover / Math.max(1e-6, contain)) * 0.62));
  }

  panBy(dx: number, dy: number) {
    this.view.panX += dx;
    this.view.panY += dy;
    this.targetPanX += dx;
    this.targetPanY += dy;
  }

  zoomAt(screenX: number, screenY: number, factor: number) {
    const anchor = this.screenToWorld(screenX, screenY);
    this.targetZoom = Math.max(0.55, Math.min(MAX_MAP_ZOOM, this.targetZoom * factor));
    const fitScale = Math.min(this.cssWidth / this.viewWidth, this.cssHeight / this.viewHeight) * 0.85;
    const scale = fitScale * this.targetZoom;
    const centerLift = this.fitMode === "contain" ? -12 : 0;
    this.targetPanX =
      screenX -
      (anchor.x - this.viewOriginX) * scale -
      (this.cssWidth - this.viewWidth * scale) / 2;
    this.targetPanY =
      screenY -
      (anchor.y - this.viewOriginY) * scale -
      ((this.cssHeight - this.viewHeight * scale) / 2 + centerLift);
  }

  getZoom() {
    return this.targetZoom;
  }

  getViewportSize() {
    return { width: this.cssWidth, height: this.cssHeight };
  }

  getViewSignature() {
    return `${this.view.zoom.toFixed(3)}|${this.view.panX.toFixed(1)}|${this.view.panY.toFixed(1)}|${this.cssWidth}x${this.cssHeight}`;
  }

  private ensureLevelCache(level: LevelConfig) {
    if (this.cachedLevel === level) return;
    this.cachedLevel = level;
    this.stationConfigMap.clear();
    this.stationMinNeighborDist.clear();
    const operational: StationConfig[] = [];
    for (const station of level.stations) {
      this.stationConfigMap.set(station.id, station);
      if (!station.isIntersection) operational.push(station);
    }
    for (let i = 0; i < operational.length; i += 1) {
      const current = operational[i]!;
      let minDist = Number.POSITIVE_INFINITY;
      for (let j = 0; j < operational.length; j += 1) {
        if (i === j) continue;
        const other = operational[j]!;
        const dist = Math.hypot(
          current.position.x - other.position.x,
          current.position.y - other.position.y,
        );
        if (dist < minDist) minDist = dist;
      }
      this.stationMinNeighborDist.set(current.id, minDist);
    }
    this.cachedViewBounds = null;
  }

  getStationScreenPosition(stationId: string, state: GameState) {
    this.ensureLevelCache(state.level);
    this.configureWorld(state);
    this.configureViewBounds(state);
    const config = this.stationConfigMap.get(stationId);
    return config ? this.stationScreenPoint(config.position) : null;
  }

  screenToWorld(screenX: number, screenY: number): Point {
    const transform = this.getTransform();
    return {
      x: (screenX - transform.offsetX) / transform.scale,
      y: (screenY - transform.offsetY) / transform.scale,
    };
  }

  hitTest(screenX: number, screenY: number, state: GameState) {
    this.ensureLevelCache(state.level);
    this.configureWorld(state);
    this.configureViewBounds(state);
    const transform = this.getTransform();
    let closestCircle: StationState | null = null;
    let closestCircleDistance = Number.POSITIVE_INFINITY;
    let closestAux: StationState | null = null;
    let closestAuxDistance = Number.POSITIVE_INFINITY;

    for (const station of state.stations) {
      const config = this.stationConfigMap.get(station.id);
      if (!config || config.isIntersection) continue;
      const position = this.stationScreenPoint(config.position, transform);
      const dx = screenX - position.x;
      const dy = screenY - position.y;
      const distance = Math.hypot(dx, dy);
      const compact = this.isCompactStation(station, state, transform.scale);
      const overview = this.isOverviewStation(station, state, transform.scale);

      // 优先命中站点主体圆圈（常规 38px / 紧凑 26px，兼顾触屏手指与密集站点防误触）
      const hitRadius = compact ? 26 : 38;
      if (distance <= hitRadius && distance < closestCircleDistance) {
        closestCircle = station;
        closestCircleDistance = distance;
        continue;
      }

      // 次级命中站点名称牌与状态角标（点击站名牌、等待数或低电角标同样可选中该站点）
      let auxDistance = Number.POSITIVE_INFINITY;
      if (compact) {
        if (!overview) {
          const labelWidth = Math.max(58, config.shortName.length * 18 + 18);
          if (Math.abs(dx) <= labelWidth / 2 + 5 && dy >= 12 && dy <= 46) {
            auxDistance = Math.min(auxDistance, Math.hypot(dx, dy - 29));
          }
        }
        if (station.waitingStudents > 0) {
          const waitDist = Math.hypot(dx - 16, dy + 16);
          if (waitDist <= 15) auxDistance = Math.min(auxDistance, waitDist);
        }
      } else {
        const labelWidth = Math.max(82, config.shortName.length * 18 + 28);
        if (Math.abs(dx) <= labelWidth / 2 + 6 && dy >= 24 && dy <= 66) {
          auxDistance = Math.min(auxDistance, Math.hypot(dx, dy - 47));
        }
        if (station.waitingStudents > 0) {
          const waitWidth = station.waitingStudents >= 10 ? 38 : 32;
          if (dx >= 14 && dx <= 19 + waitWidth + 6 && dy >= -38 && dy <= -5) {
            auxDistance = Math.min(auxDistance, Math.hypot(dx - (19 + waitWidth / 2), dy + 21.5));
          }
        }
        if (station.lowBatteryBikes > 0) {
          const lowDist = Math.hypot(dx + 27, dy - 20);
          if (lowDist <= 16) auxDistance = Math.min(auxDistance, lowDist);
        }
      }

      if (auxDistance < closestAuxDistance) {
        closestAux = station;
        closestAuxDistance = auxDistance;
      }
    }

    return closestCircle ?? closestAux;
  }

  draw(
    state: GameState,
    options: MapDrawOptions,
    renderMinute: number,
    theme: MapTheme,
  ) {
    this.updateAnimation();
    this.ensureLevelCache(state.level);
    this.configureWorld(state);
    this.configureViewBounds(state);
    const context = this.context;
    const palette = palettes[theme];
    context.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    context.clearRect(0, 0, this.cssWidth + 2, this.cssHeight + 2);
    this.drawBackdropAtmosphere(context, options.staticAtmosphere ? 720 : renderMinute, theme);
    const transform = this.getTransform();
    this.renderBaseLayer(state, options, palette, theme);

    context.save();
    context.translate(transform.offsetX, transform.offsetY);
    context.scale(transform.scale, transform.scale);
    if (options.showGrid) this.drawGrid(context, palette);
    context.drawImage(
      this.baseCanvas,
      0,
      0,
      this.baseCanvas.width,
      this.baseCanvas.height,
      0,
      0,
      this.worldWidth,
      this.worldHeight,
    );
    this.drawRouteOverlay(context, state, options, palette);
    this.drawLoopCorridors(context, state, options);
    context.restore();

    if (options.showRoutes) this.drawRouteTimes(context, state, palette, transform);
    this.drawTrips(context, state, renderMinute, palette, transform);
    this.drawTrucks(context, state, renderMinute, options, palette, transform);
    this.drawWorkers(context, state, renderMinute, transform);
    for (const station of state.stations) {
      this.drawStation(context, state, station, options, palette, transform);
    }
    if (options.dragDispatch) {
      this.drawDragDispatch(context, state, options.dragDispatch, options.timeSeconds, transform);
    } else if (options.tutorialGuide) {
      this.drawTutorialGuide(context, options.tutorialGuide, options.timeSeconds, transform);
    }
  }

  private drawLoopCorridors(
    context: CanvasRenderingContext2D,
    state: GameState,
    options: MapDrawOptions,
  ) {
    const loopingUnits = state.units.filter((unit) => unit.loop);
    if (loopingUnits.length === 0) return;

    const seenPairs = new Set<string>();
    for (const unit of loopingUnits) {
      const loop = unit.loop;
      if (!loop) continue;
      const pairKey = `${loop.sourceId}>${loop.targetId}`;
      if (seenPairs.has(pairKey)) continue;
      seenPairs.add(pairKey);

      const path = findShortestPath(state.level, loop.sourceId, loop.targetId, state.gameMinute);
      if (!path || path.points.length < 2) continue;

      const waiting = loop.status !== "active" && !unit.task;
      context.save();
      context.beginPath();
      context.moveTo(path.points[0]!.x, path.points[0]!.y);
      for (let i = 1; i < path.points.length; i += 1) {
        context.lineTo(path.points[i]!.x, path.points[i]!.y);
      }
      context.strokeStyle = waiting
        ? "rgba(108, 138, 178, 0.36)"
        : "rgba(31, 124, 255, 0.42)";
      context.lineWidth = Math.max(8, this.worldWidth * 0.0055);
      context.lineCap = "round";
      context.lineJoin = "round";
      context.setLineDash([this.worldWidth * 0.012, this.worldWidth * 0.009]);
      context.lineDashOffset = waiting ? 0 : -options.timeSeconds * this.worldWidth * 0.022;
      context.stroke();
      context.restore();
    }
  }

  private drawDragDispatch(
    context: CanvasRenderingContext2D,
    state: GameState,
    drag: DragDispatchPreview,
    timeSeconds: number,
    transform: Transform,
  ) {
    const sourceCfg = this.stationConfigMap.get(drag.sourceId);
    if (!sourceCfg) return;
    const from = this.stationScreenPoint(sourceCfg.position, transform);
    const targetCfg = drag.targetId ? this.stationConfigMap.get(drag.targetId) : null;
    const to = targetCfg ? this.stationScreenPoint(targetCfg.position, transform) : drag.currentScreen;

    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dist = Math.hypot(dx, dy);

    context.save();
    // 起点光环
    context.beginPath();
    context.arc(from.x, from.y, 35 + Math.sin(timeSeconds * 6) * 2, 0, Math.PI * 2);
    context.fillStyle = "rgba(31, 124, 255, 0.14)";
    context.fill();
    context.strokeStyle = "#1f7cff";
    context.lineWidth = 2.5;
    context.stroke();

    // 目标站吸附环
    if (targetCfg) {
      context.beginPath();
      context.arc(to.x, to.y, 39 + Math.sin(timeSeconds * 7) * 2.5, 0, Math.PI * 2);
      context.fillStyle = drag.valid ? "rgba(31, 124, 255, 0.18)" : "rgba(229, 78, 66, 0.16)";
      context.fill();
      context.strokeStyle = drag.valid ? "#1f7cff" : "#e54e42";
      context.lineWidth = 2.8;
      context.stroke();
    }

    if (dist > 14) {
      // 轻柔弧线连接起点与落点
      const lift = Math.min(44, dist * 0.16);
      const nx = -dy / dist;
      const ny = dx / dist;
      const ctrlX = (from.x + to.x) / 2 + nx * lift;
      const ctrlY = (from.y + to.y) / 2 + ny * lift;

      const strokeColor = targetCfg ? (drag.valid ? "#1f7cff" : "#e54e42") : "rgba(31, 124, 255, 0.72)";
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.quadraticCurveTo(ctrlX, ctrlY, to.x, to.y);
      context.strokeStyle = "rgba(255, 255, 255, 0.85)";
      context.lineWidth = 7;
      context.lineCap = "round";
      context.stroke();

      context.beginPath();
      context.moveTo(from.x, from.y);
      context.quadraticCurveTo(ctrlX, ctrlY, to.x, to.y);
      context.strokeStyle = strokeColor;
      context.lineWidth = 3.5;
      context.setLineDash([10, 7]);
      context.lineDashOffset = -timeSeconds * 42;
      context.stroke();
      context.setLineDash([]);

      // 终点实心箭头
      const angle = Math.atan2(to.y - ctrlY, to.x - ctrlX);
      const tipX = targetCfg ? to.x - Math.cos(angle) * 32 : to.x;
      const tipY = targetCfg ? to.y - Math.sin(angle) * 32 : to.y;
      context.save();
      context.translate(tipX, tipY);
      context.rotate(angle);
      context.beginPath();
      context.moveTo(4, 0);
      context.lineTo(-10, -7);
      context.lineTo(-7, 0);
      context.lineTo(-10, 7);
      context.closePath();
      context.fillStyle = strokeColor;
      context.fill();
      context.restore();

      // 曲线中点悬浮状态胶囊
      const midX = 0.25 * from.x + 0.5 * ctrlX + 0.25 * to.x;
      const midY = 0.25 * from.y + 0.5 * ctrlY + 0.25 * to.y - 16;
      const label = drag.statusText || `${sourceCfg.shortName} → 目标站`;
      context.font = '800 13px "PingFang SC", "Microsoft YaHei", sans-serif';
      const textWidth = context.measureText(label).width;
      const pillW = Math.max(88, textWidth + 24);
      const pillH = 28;
      roundedRect(context, midX - pillW / 2, midY - pillH / 2, pillW, pillH, 14);
      context.shadowColor = "rgba(18, 52, 108, 0.22)";
      context.shadowBlur = 10;
      context.shadowOffsetY = 3;
      context.fillStyle = targetCfg ? (drag.valid ? "#1f7cff" : "#e54e42") : "rgba(18, 42, 78, 0.86)";
      context.fill();
      context.shadowColor = "transparent";
      context.fillStyle = "#ffffff";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(label, midX, midY + 0.5);
    } else if (state.stations.length > 0) {
      // 长按刚激活尚未拖出时的小提示
      const label = "拖向目标站发车";
      context.font = '800 12px "PingFang SC", "Microsoft YaHei", sans-serif';
      const pillW = context.measureText(label).width + 22;
      roundedRect(context, from.x - pillW / 2, from.y - 56, pillW, 24, 12);
      context.fillStyle = "#1f7cff";
      context.fill();
      context.fillStyle = "#ffffff";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(label, from.x, from.y - 43.5);
    }
    context.restore();
  }

  private drawTutorialGuide(
    context: CanvasRenderingContext2D,
    guide: TutorialCanvasGuide,
    timeSeconds: number,
    transform: Transform,
  ) {
    const targetCfg = this.stationConfigMap.get(guide.targetStationId);
    if (!targetCfg) return;
    const to = this.stationScreenPoint(targetCfg.position, transform);
    const fromCfg = guide.fromStationId ? this.stationConfigMap.get(guide.fromStationId) : null;
    const from = fromCfg ? this.stationScreenPoint(fromCfg.position, transform) : null;

    const drawBeaconRings = (pt: Point, accent = "#1e7bff") => {
      for (let i = 0; i < 2; i += 1) {
        const wave = (timeSeconds * 0.78 + i * 0.5) % 1;
        const radius = 29 + wave * 28;
        const alpha = (1 - wave) * 0.65;
        context.beginPath();
        context.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
        context.strokeStyle =
          accent === "#1e7bff"
            ? `rgba(30, 123, 255, ${alpha.toFixed(3)})`
            : `rgba(22, 168, 107, ${alpha.toFixed(3)})`;
        context.lineWidth = 2.8 - wave * 1.2;
        context.stroke();
      }
      context.beginPath();
      context.arc(pt.x, pt.y, 33 + Math.sin(timeSeconds * 5) * 2, 0, Math.PI * 2);
      context.fillStyle = "rgba(30, 123, 255, 0.12)";
      context.fill();
      context.strokeStyle = "#1e7bff";
      context.lineWidth = 2.4;
      context.stroke();
    };

    const drawFloatingCue = (x: number, y: number, text: string, pointDown: boolean) => {
      const bob = Math.sin(timeSeconds * 5.2) * 4;
      const cy = y + bob;
      context.font = '800 12.5px "PingFang SC", "Microsoft YaHei", sans-serif';
      const tw = context.measureText(text).width;
      const pillW = Math.max(76, tw + 22);
      const pillH = 26;
      const clampedX = Math.max(pillW / 2 + 12, Math.min(this.cssWidth - pillW / 2 - 12, x));
      const clampedY = Math.max(pillH / 2 + 64, Math.min(this.cssHeight - pillH / 2 - 64, cy));

      context.save();
      context.shadowColor = "rgba(18, 66, 148, 0.34)";
      context.shadowBlur = 12;
      context.shadowOffsetY = 4;
      roundedRect(context, clampedX - pillW / 2, clampedY - pillH / 2, pillW, pillH, 13);
      context.fillStyle = "#1e7bff";
      context.fill();
      if (pointDown) {
        context.beginPath();
        context.moveTo(clampedX - 6, clampedY + pillH / 2 - 1);
        context.lineTo(clampedX + 6, clampedY + pillH / 2 - 1);
        context.lineTo(clampedX, clampedY + pillH / 2 + 6);
        context.closePath();
        context.fill();
      }
      context.shadowColor = "transparent";
      context.fillStyle = "#ffffff";
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(text, clampedX, clampedY + 0.5);
      context.restore();
    };

    context.save();
    if (guide.kind === "tap-station") {
      drawBeaconRings(to);
      drawFloatingCue(to.x, to.y - 58, guide.label ?? `点这里 ${targetCfg.shortName}`, true);
      context.restore();
      return;
    }

    if (from) {
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.max(1, Math.hypot(dx, dy));
      const lift = Math.min(68, Math.max(22, dist * 0.2));
      const ctrlX = (from.x + to.x) / 2 - (dy / dist) * lift * 0.32;
      const ctrlY = (from.y + to.y) / 2 - lift;

      // 起点柔和标识环
      context.beginPath();
      context.arc(from.x, from.y, 32, 0, Math.PI * 2);
      context.fillStyle = "rgba(30, 123, 255, 0.1)";
      context.fill();
      context.strokeStyle = "rgba(30, 123, 255, 0.72)";
      context.lineWidth = 2.2;
      context.stroke();

      // 引导虚线轨迹
      context.beginPath();
      context.moveTo(from.x, from.y);
      context.quadraticCurveTo(ctrlX, ctrlY, to.x, to.y);
      context.strokeStyle = "rgba(255, 255, 255, 0.86)";
      context.lineWidth = 6.5;
      context.lineCap = "round";
      context.stroke();

      context.beginPath();
      context.moveTo(from.x, from.y);
      context.quadraticCurveTo(ctrlX, ctrlY, to.x, to.y);
      context.strokeStyle = "#1e7bff";
      context.lineWidth = 3.2;
      context.setLineDash([9, 7]);
      context.lineDashOffset = -timeSeconds * 44;
      context.stroke();
      context.setLineDash([]);

      // 箭头指向终点
      const angle = Math.atan2(to.y - ctrlY, to.x - ctrlX);
      const tipX = to.x - Math.cos(angle) * 34;
      const tipY = to.y - Math.sin(angle) * 34;
      context.save();
      context.translate(tipX, tipY);
      context.rotate(angle);
      context.beginPath();
      context.moveTo(5, 0);
      context.lineTo(-10, -7);
      context.lineTo(-7, 0);
      context.lineTo(-10, 7);
      context.closePath();
      context.fillStyle = "#1e7bff";
      context.fill();
      context.restore();

      if (guide.kind === "drag-demo") {
        // 循环演示手势：起点按下 → 沿曲线平滑拖至终点 → 终点释放光波
        const cycle = (timeSeconds * 0.56) % 1;
        let t = 0;
        if (cycle < 0.16) {
          t = 0;
        } else if (cycle < 0.76) {
          const u = (cycle - 0.16) / 0.6;
          t = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
        } else {
          t = 1;
        }
        const inv = 1 - t;
        const gx = inv * inv * from.x + 2 * inv * t * ctrlX + t * t * to.x;
        const gy = inv * inv * from.y + 2 * inv * t * ctrlY + t * t * to.y;

        if (cycle < 0.16) {
          const p = cycle / 0.16;
          context.beginPath();
          context.arc(from.x, from.y, 14 + p * 18, 0, Math.PI * 2);
          context.strokeStyle = `rgba(30, 123, 255, ${(1 - p * 0.7).toFixed(3)})`;
          context.lineWidth = 2.6;
          context.stroke();
        } else if (cycle >= 0.76) {
          const p = (cycle - 0.76) / 0.24;
          context.beginPath();
          context.arc(to.x, to.y, 24 + p * 28, 0, Math.PI * 2);
          context.strokeStyle = `rgba(22, 168, 107, ${(1 - p).toFixed(3)})`;
          context.lineWidth = 3;
          context.stroke();
        }

        // 演示拖拽光球手势点
        context.save();
        context.shadowColor = "rgba(18, 80, 180, 0.36)";
        context.shadowBlur = 10;
        context.beginPath();
        context.arc(gx, gy, 13, 0, Math.PI * 2);
        context.fillStyle = "#ffffff";
        context.fill();
        context.lineWidth = 3.5;
        context.strokeStyle = "#1e7bff";
        context.stroke();
        context.beginPath();
        context.arc(gx, gy, 4.5, 0, Math.PI * 2);
        context.fillStyle = "#1e7bff";
        context.fill();
        context.restore();

        const midX = 0.25 * from.x + 0.5 * ctrlX + 0.25 * to.x;
        const midY = 0.25 * from.y + 0.5 * ctrlY + 0.25 * to.y - 24;
        drawFloatingCue(midX, midY, guide.label ?? `按住 ${fromCfg?.shortName ?? ""} 拖向 ${targetCfg.shortName}`, false);
      } else {
        drawBeaconRings(to);
        drawFloatingCue(to.x, to.y - 58, guide.label ?? `点这里 ${targetCfg.shortName}`, true);
      }
    } else {
      drawBeaconRings(to);
      drawFloatingCue(to.x, to.y - 58, guide.label ?? `点这里 ${targetCfg.shortName}`, true);
    }
    context.restore();
  }

  private drawBackdropAtmosphere(
    context: CanvasRenderingContext2D,
    renderMinute: number,
    theme: MapTheme,
  ) {
    const sky = sampleSkyAtmosphere(renderMinute, theme);
    const fillW = Math.ceil(this.cssWidth) + 2;
    const fillH = Math.ceil(this.cssHeight) + 2;
    context.save();
    if (typeof context.createLinearGradient === "function") {
      const gradient = context.createLinearGradient(0, 0, fillW, fillH);
      gradient.addColorStop(0, sky.start);
      gradient.addColorStop(0.52, sky.mid);
      gradient.addColorStop(1, sky.end);
      context.fillStyle = gradient;
    } else {
      context.fillStyle = sky.mid;
    }
    context.fillRect(0, 0, fillW, fillH);

    if (typeof context.createRadialGradient === "function") {
      const cx = fillW * sky.glowX;
      const cy = fillH * sky.glowY;
      const radius = Math.max(fillW, fillH) * 0.78;
      const sunGlow = context.createRadialGradient(cx, cy, 0, cx, cy, radius);
      sunGlow.addColorStop(0, sky.glow);
      sunGlow.addColorStop(1, sky.glowZero);
      context.fillStyle = sunGlow;
      context.fillRect(0, 0, fillW, fillH);
    }
    context.restore();
  }

  private renderBaseLayer(
    state: GameState,
    options: MapDrawOptions,
    palette: MapPalette,
    theme: MapTheme,
  ) {
    const key = `${state.level.id}|${theme}|${this.worldWidth}x${this.worldHeight}`;
    if (key === this.baseLayerKey && state.level === this.baseLevel) return;
    const context = this.baseContext;
    context.setTransform(this.baseResolution, 0, 0, this.baseResolution, 0, 0);
    context.clearRect(0, 0, this.worldWidth, this.worldHeight);
    if (this.layerContext && typeof context.drawImage === "function") {
      // Composite each decoration category via an opaque offscreen group buffer so
      // overlapping editor shapes fuse into one seamless silhouette without double-alpha seams,
      // while still letting the underlying time-of-day sky tint them naturally.
      const groups: Array<{
        type: "water" | "park" | "building";
        alpha: number;
        carve: boolean;
      }> = theme === "light"
        ? [
            { type: "water", alpha: 0.72, carve: false },
            { type: "park", alpha: 0.62, carve: true },
            { type: "building", alpha: 0.5, carve: true },
          ]
        : [
            { type: "water", alpha: 0.86, carve: false },
            { type: "park", alpha: 0.84, carve: true },
            { type: "building", alpha: 0.86, carve: true },
          ];
      for (const group of groups) {
        const hasAny = (state.level.decorations ?? []).some((item) => item.type === group.type);
        if (!hasAny) continue;
        this.layerContext.setTransform(this.baseResolution, 0, 0, this.baseResolution, 0, 0);
        this.layerContext.clearRect(0, 0, this.worldWidth, this.worldHeight);
        this.drawCampusTexture(this.layerContext, state, palette, group.type);
        context.save();
        if (group.carve) {
          context.globalCompositeOperation = "destination-out";
          context.globalAlpha = 1;
          context.drawImage(
            this.layerCanvas,
            0,
            0,
            this.layerCanvas.width,
            this.layerCanvas.height,
            0,
            0,
            this.worldWidth,
            this.worldHeight,
          );
          context.globalCompositeOperation = "source-over";
        }
        context.globalAlpha = group.alpha;
        context.drawImage(
          this.layerCanvas,
          0,
          0,
          this.layerCanvas.width,
          this.layerCanvas.height,
          0,
          0,
          this.worldWidth,
          this.worldHeight,
        );
        context.restore();
      }
    } else {
      this.drawCampusTexture(context, state, palette);
    }
    this.drawEdges(context, state, options, palette);
    this.baseLayerKey = key;
    this.baseLevel = state.level;
  }

  private updateAnimation() {
    const ease = 0.2;
    const zoomDelta = this.targetZoom - this.view.zoom;
    const panXDelta = this.targetPanX - this.view.panX;
    const panYDelta = this.targetPanY - this.view.panY;
    if (
      Math.abs(zoomDelta) < 0.001 &&
      Math.abs(panXDelta) < 0.08 &&
      Math.abs(panYDelta) < 0.08
    ) {
      this.view.zoom = this.targetZoom;
      this.view.panX = this.targetPanX;
      this.view.panY = this.targetPanY;
      return;
    }
    this.view.zoom += zoomDelta * ease;
    this.view.panX += panXDelta * ease;
    this.view.panY += panYDelta * ease;
  }

  private getTransform(): Transform {
    const fitScale = Math.min(this.cssWidth / this.viewWidth, this.cssHeight / this.viewHeight) * 0.85;
    const scale = fitScale * this.view.zoom;
    const centerLift = this.fitMode === "contain" ? -12 : 0;
    return {
      scale,
      offsetX:
        (this.cssWidth - this.viewWidth * scale) / 2 +
        this.view.panX -
        this.viewOriginX * scale,
      offsetY:
        (this.cssHeight - this.viewHeight * scale) / 2 +
        centerLift +
        this.view.panY -
        this.viewOriginY * scale,
    };
  }

  private configureWorld(state: GameState) {
    const width = Math.max(1, state.level.coordinateSystem.width);
    const height = Math.max(1, state.level.coordinateSystem.height);
    if (width === this.worldWidth && height === this.worldHeight) return;
    this.worldWidth = width;
    this.worldHeight = height;
    this.baseResolution = width * height > 4_000_000 ? 1 : 2;
    this.baseCanvas.width = Math.round(width * this.baseResolution);
    this.baseCanvas.height = Math.round(height * this.baseResolution);
    this.layerCanvas.width = this.baseCanvas.width;
    this.layerCanvas.height = this.baseCanvas.height;
    this.baseLayerKey = "";
    this.baseLevel = null;
    this.resetView();
  }

  private stationScreenPoint(point: Point, transform = this.getTransform()) {
    return {
      x: transform.offsetX + point.x * transform.scale,
      y: transform.offsetY + point.y * transform.scale,
    };
  }

  private configureViewBounds(state: GameState) {
    const bounds = this.cachedViewBounds ?? (this.cachedViewBounds = contentViewBounds(state));
    if (
      bounds.x === this.viewOriginX &&
      bounds.y === this.viewOriginY &&
      bounds.width === this.viewWidth &&
      bounds.height === this.viewHeight
    ) {
      return;
    }
    this.viewOriginX = bounds.x;
    this.viewOriginY = bounds.y;
    this.viewWidth = bounds.width;
    this.viewHeight = bounds.height;
    this.resetView();
  }

  private isCompactStation(station: StationState, state: GameState, scale = this.getTransform().scale) {
    this.ensureLevelCache(state.level);
    const config = this.stationConfigMap.get(station.id);
    if (!config || config.isIntersection) return false;
    if (this.view.zoom <= 0.8) return true;
    return (this.stationMinNeighborDist.get(station.id) ?? Number.POSITIVE_INFINITY) * scale < 88;
  }

  private isOverviewStation(station: StationState, state: GameState, scale = this.getTransform().scale) {
    this.ensureLevelCache(state.level);
    const config = this.stationConfigMap.get(station.id);
    if (!config || config.isIntersection) return false;
    if (this.view.zoom <= 0.65) return true;
    return (this.stationMinNeighborDist.get(station.id) ?? Number.POSITIVE_INFINITY) * scale < 52;
  }

  private drawCampusTexture(
    context: CanvasRenderingContext2D,
    state: GameState,
    palette: MapPalette,
    filterType?: "water" | "park" | "building",
  ) {
    const decorations = filterType
      ? (state.level.decorations ?? []).filter((item) => item.type === filterType)
      : (state.level.decorations ?? []);
    const traceShape = (
      shape: "rectangle" | "ellipse" | "triangle",
      type: "water" | "park" | "building",
      offsetX: number,
      offsetY: number,
      width: number,
      height: number,
    ) => {
      context.beginPath();
      if (shape === "ellipse") {
        context.ellipse(offsetX + width / 2, offsetY + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
      } else if (shape === "triangle") {
        context.moveTo(offsetX + width / 2, offsetY);
        context.lineTo(offsetX + width, offsetY + height);
        context.lineTo(offsetX, offsetY + height);
        context.closePath();
      } else {
        roundedRect(context, offsetX, offsetY, width, height, type === "building" ? 2 : 16);
      }
    };

    // When rendering the fused building group layer, stroke perimeters first and fill all
    // shapes opaque second so overlapping shapes merge cleanly with zero internal seams.
    if (filterType === "building") {
      for (const decoration of decorations) {
        const { x, y, width, height } = decoration;
        const shape = decoration.shape ?? "rectangle";
        const centered = decoration.rotationOrigin === "center";
        context.save();
        context.translate(centered ? x + width / 2 : x, centered ? y + height / 2 : y);
        context.rotate(decoration.rotation ?? 0);
        traceShape(shape, "building", centered ? -width / 2 : 0, centered ? -height / 2 : 0, width, height);
        context.strokeStyle = palette.buildingLine;
        context.lineWidth = 2.6;
        context.stroke();
        context.restore();
      }
      for (const decoration of decorations) {
        const { x, y, width, height } = decoration;
        const shape = decoration.shape ?? "rectangle";
        const centered = decoration.rotationOrigin === "center";
        context.save();
        context.translate(centered ? x + width / 2 : x, centered ? y + height / 2 : y);
        context.rotate(decoration.rotation ?? 0);
        traceShape(shape, "building", centered ? -width / 2 : 0, centered ? -height / 2 : 0, width, height);
        context.fillStyle = palette.building;
        context.fill();
        context.restore();
      }
      return;
    }

    let parkIndex = 0;
    for (const decoration of decorations) {
      const x = decoration.x;
      const y = decoration.y;
      const width = decoration.width;
      const height = decoration.height;
      const shape = decoration.shape ?? (decoration.type === "water" ? "ellipse" : "rectangle");
      if (decoration.type === "water") {
        context.save();
        context.translate(x + width / 2, y + height / 2);
        context.rotate(decoration.rotation ?? 0);
        context.fillStyle = palette.water;
        traceShape(shape, "water", -width / 2, -height / 2, width, height);
        context.fill();
        context.strokeStyle = palette.waterLine;
        context.lineWidth = 2;
        const rings = decoration.rings ?? 4;
        for (let index = 0; shape === "ellipse" && index < rings; index += 1) {
          context.beginPath();
          context.ellipse(
            0,
            0,
            Math.max(8, width / 2 - index * 24),
            Math.max(5, height / 2 - index * 10),
            0,
            0,
            Math.PI * 2,
          );
          context.stroke();
        }
        context.restore();
      } else if (decoration.type === "park") {
        context.save();
        const centered = decoration.rotationOrigin === "center";
        context.translate(centered ? x + width / 2 : x, centered ? y + height / 2 : y);
        context.rotate(decoration.rotation ?? 0);
        context.fillStyle = filterType === "park" ? palette.park : parkIndex % 2 === 0 ? palette.park : palette.parkAlt;
        traceShape(shape, "park", centered ? -width / 2 : 0, centered ? -height / 2 : 0, width, height);
        context.fill();
        context.restore();
        parkIndex += 1;
      } else {
        context.save();
        const centered = decoration.rotationOrigin === "center";
        context.translate(centered ? x + width / 2 : x, centered ? y + height / 2 : y);
        context.rotate(decoration.rotation ?? 0);
        context.fillStyle = palette.building;
        traceShape(shape, "building", centered ? -width / 2 : 0, centered ? -height / 2 : 0, width, height);
        context.fill();
        context.strokeStyle = palette.buildingLine;
        context.lineWidth = 1.4;
        context.stroke();
        context.restore();
      }
    }
  }

  private drawGrid(context: CanvasRenderingContext2D, palette: MapPalette) {
    context.save();
    context.strokeStyle = palette.grid;
    context.lineWidth = 1;
    for (let x = 0; x <= this.worldWidth; x += 50) {
      context.beginPath();
      context.moveTo(x, 0);
      context.lineTo(x, this.worldHeight);
      context.stroke();
    }
    for (let y = 0; y <= this.worldHeight; y += 50) {
      context.beginPath();
      context.moveTo(0, y);
      context.lineTo(this.worldWidth, y);
      context.stroke();
    }
    context.restore();
  }

  private worldEdgePoints(edge: EdgeConfig) {
    return edge.points.map((point) => ({
      x: point.x,
      y: point.y,
    }));
  }

  private tracePoints(
    context: CanvasRenderingContext2D,
    points: Array<{ x: number; y: number }>,
  ) {
    const first = points[0];
    if (!first) return;
    context.beginPath();
    context.moveTo(first.x, first.y);
    for (let index = 1; index < points.length; index += 1) {
      const point = points[index];
      if (point) context.lineTo(point.x, point.y);
    }
  }

  private drawEdges(
    context: CanvasRenderingContext2D,
    state: GameState,
    _options: MapDrawOptions,
    palette: MapPalette,
  ) {
    const coordinateScale = 1;
    const edgeData = state.level.edges.map((edge) => ({
      edge,
      points: this.worldEdgePoints(edge),
      outerWidth: (edge.arterial ? 19 : 15) * coordinateScale,
      innerWidth: (edge.arterial ? 13 : 10) * coordinateScale,
    }));

    interface IntersectionArm {
      edgeKey: string;
      dir: Point;
      angle: number;
      segLen: number;
      outerHalf: number;
      innerHalf: number;
      clearDist: number;
    }

    interface CornerFillet {
      center: Point;
      aAxis: Point;
      bAxis: Point;
      aOuter: Point;
      cOuter: Point;
      bOuter: Point;
      aInner: Point;
      cInner: Point;
      bInner: Point;
    }

    const intersectionStations = state.level.stations.filter((station) => station.isIntersection);
    const intersectionIds = new Set(intersectionStations.map((station) => station.id));
    const armsByIntersection = new Map<string, IntersectionArm[]>();
    for (const station of intersectionStations) {
      armsByIntersection.set(station.id, []);
    }

    const pushArm = (
      intersectionId: string,
      edgeKey: string,
      points: Point[],
      fromStart: boolean,
      outerHalf: number,
      innerHalf: number,
    ) => {
      const list = armsByIntersection.get(intersectionId);
      if (!list || points.length < 2) return;
      const anchor = fromStart ? points[0]! : points[points.length - 1]!;
      let target: Point | null = null;
      if (fromStart) {
        for (let i = 1; i < points.length; i += 1) {
          if (Math.hypot(points[i]!.x - anchor.x, points[i]!.y - anchor.y) > 0.5) {
            target = points[i]!;
            break;
          }
        }
      } else {
        for (let i = points.length - 2; i >= 0; i -= 1) {
          if (Math.hypot(points[i]!.x - anchor.x, points[i]!.y - anchor.y) > 0.5) {
            target = points[i]!;
            break;
          }
        }
      }
      if (!target) return;
      const dx = target.x - anchor.x;
      const dy = target.y - anchor.y;
      const segLen = Math.hypot(dx, dy);
      if (segLen <= 0.5) return;
      list.push({
        edgeKey,
        dir: { x: dx / segLen, y: dy / segLen },
        angle: Math.atan2(dy, dx),
        segLen,
        outerHalf,
        innerHalf,
        clearDist: 0,
      });
    };

    for (const item of edgeData) {
      if (intersectionIds.has(item.edge.from)) {
        pushArm(
          item.edge.from,
          `${item.edge.id}:from`,
          item.points,
          true,
          item.outerWidth / 2,
          item.innerWidth / 2,
        );
      }
      if (intersectionIds.has(item.edge.to)) {
        pushArm(
          item.edge.to,
          `${item.edge.id}:to`,
          item.points,
          false,
          item.outerWidth / 2,
          item.innerWidth / 2,
        );
      }
    }

    const fillets: CornerFillet[] = [];
    const dashTrimByArm = new Map<string, number>();
    const isolatedIntersections: Point[] = [];

    for (const station of intersectionStations) {
      const arms = armsByIntersection.get(station.id) ?? [];
      if (arms.length === 0) {
        isolatedIntersections.push(station.position);
        continue;
      }
      arms.sort((a, b) => a.angle - b.angle);
      const maxOuterHalf = Math.max(...arms.map((arm) => arm.outerHalf));
      const baseClear = arms.length >= 3 ? maxOuterHalf + 3 : 0;
      for (const arm of arms) arm.clearDist = baseClear;

      if (arms.length >= 2) {
        for (let i = 0; i < arms.length; i += 1) {
          const armA = arms[i]!;
          const armB = arms[(i + 1) % arms.length]!;
          const delta =
            i + 1 < arms.length ? armB.angle - armA.angle : armB.angle + Math.PI * 2 - armA.angle;
          if (delta <= 0.55 || delta >= 2.65) continue;
          const sinD = Math.sin(delta);
          const cosD = Math.cos(delta);
          const tOut = (armB.outerHalf + armA.outerHalf * cosD) / sinD;
          const sOut = (armA.outerHalf + armB.outerHalf * cosD) / sinD;
          const tIn = (armB.innerHalf + armA.innerHalf * cosD) / sinD;
          const sIn = (armA.innerHalf + armB.innerHalf * cosD) / sinD;
          if (tOut < 0 || sOut < 0 || tIn < 0 || sIn < 0) continue;

          const maxAlongA = Math.min(armA.segLen * 0.48, 30 * coordinateScale);
          const maxAlongB = Math.min(armB.segLen * 0.48, 30 * coordinateScale);
          const availF = Math.min(maxAlongA - tOut, maxAlongB - sOut);
          if (availF <= 0.5) continue;

          const desiredRadius = 6 * coordinateScale;
          const fOut = Math.min(desiredRadius / Math.max(0.25, Math.tan(delta / 2)), availF);
          const distA = tOut + fOut;
          const distB = sOut + fOut;
          const nAcw = { x: -armA.dir.y, y: armA.dir.x };
          const nBccw = { x: armB.dir.y, y: -armB.dir.x };
          const center = station.position;
          const aAxis = { x: center.x + distA * armA.dir.x, y: center.y + distA * armA.dir.y };
          const bAxis = { x: center.x + distB * armB.dir.x, y: center.y + distB * armB.dir.y };

          fillets.push({
            center,
            aAxis,
            bAxis,
            aOuter: { x: aAxis.x + armA.outerHalf * nAcw.x, y: aAxis.y + armA.outerHalf * nAcw.y },
            cOuter: {
              x: center.x + tOut * armA.dir.x + armA.outerHalf * nAcw.x,
              y: center.y + tOut * armA.dir.y + armA.outerHalf * nAcw.y,
            },
            bOuter: { x: bAxis.x + armB.outerHalf * nBccw.x, y: bAxis.y + armB.outerHalf * nBccw.y },
            aInner: { x: aAxis.x + armA.innerHalf * nAcw.x, y: aAxis.y + armA.innerHalf * nAcw.y },
            cInner: {
              x: center.x + tIn * armA.dir.x + armA.innerHalf * nAcw.x,
              y: center.y + tIn * armA.dir.y + armA.innerHalf * nAcw.y,
            },
            bInner: { x: bAxis.x + armB.innerHalf * nBccw.x, y: bAxis.y + armB.innerHalf * nBccw.y },
          });

          armA.clearDist = Math.max(armA.clearDist, Math.min(20 * coordinateScale, distA * 0.85));
          armB.clearDist = Math.max(armB.clearDist, Math.min(20 * coordinateScale, distB * 0.85));
        }
      }

      for (const arm of arms) {
        dashTrimByArm.set(arm.edgeKey, arm.clearDist);
      }
    }

    const trimPolylineEnds = (points: Point[], trimStart: number, trimEnd: number): Point[] => {
      if (points.length < 2) return [];
      const trimFront = (pts: Point[], amount: number): Point[] => {
        if (amount <= 0) return pts;
        let remaining = amount;
        for (let i = 0; i < pts.length - 1; i += 1) {
          const a = pts[i]!;
          const b = pts[i + 1]!;
          const len = Math.hypot(b.x - a.x, b.y - a.y);
          if (len <= 1e-6) continue;
          if (remaining < len) {
            const ratio = remaining / len;
            return [{ x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio }, ...pts.slice(i + 1)];
          }
          remaining -= len;
        }
        return [];
      };
      const afterStart = trimFront(points, trimStart);
      if (afterStart.length < 2) return [];
      const afterEnd = trimFront([...afterStart].reverse(), trimEnd);
      return afterEnd.length >= 2 ? afterEnd.reverse() : [];
    };

    const fillCornerWedge = (
      center: Point,
      aAxis: Point,
      aEdge: Point,
      corner: Point,
      bEdge: Point,
      bAxis: Point,
    ) => {
      context.beginPath();
      context.moveTo(center.x, center.y);
      context.lineTo(aAxis.x, aAxis.y);
      context.lineTo(aEdge.x, aEdge.y);
      context.quadraticCurveTo(corner.x, corner.y, bEdge.x, bEdge.y);
      context.lineTo(bAxis.x, bAxis.y);
      context.closePath();
      context.fill();
    };

    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";

    // Pass 1: unified road outer curb + smooth concave intersection corner fillets
    context.strokeStyle = palette.roadEdge;
    context.fillStyle = palette.roadEdge;
    for (const item of edgeData) {
      this.tracePoints(context, item.points);
      context.lineWidth = item.outerWidth;
      context.stroke();
    }
    for (const fillet of fillets) {
      fillCornerWedge(
        fillet.center,
        fillet.aAxis,
        fillet.aOuter,
        fillet.cOuter,
        fillet.bOuter,
        fillet.bAxis,
      );
    }
    for (const point of isolatedIntersections) {
      context.beginPath();
      context.arc(point.x, point.y, 7.5 * coordinateScale, 0, Math.PI * 2);
      context.fill();
    }

    // Pass 2: unified inner road asphalt so intersections fuse seamlessly with an open interior
    context.strokeStyle = palette.roadFill;
    context.fillStyle = palette.roadFill;
    for (const item of edgeData) {
      this.tracePoints(context, item.points);
      context.lineWidth = item.innerWidth;
      context.stroke();
    }
    for (const fillet of fillets) {
      fillCornerWedge(
        fillet.center,
        fillet.aAxis,
        fillet.aInner,
        fillet.cInner,
        fillet.bInner,
        fillet.bAxis,
      );
    }
    for (const point of isolatedIntersections) {
      context.beginPath();
      context.arc(point.x, point.y, 5 * coordinateScale, 0, Math.PI * 2);
      context.fill();
    }

    // Pass 3: center dashed lane lines, stopping cleanly before open intersections
    context.strokeStyle = palette.roadDash;
    for (const item of edgeData) {
      const trimStart = dashTrimByArm.get(`${item.edge.id}:from`) ?? 0;
      const trimEnd = dashTrimByArm.get(`${item.edge.id}:to`) ?? 0;
      const dashPoints =
        trimStart > 0 || trimEnd > 0
          ? trimPolylineEnds(item.points, trimStart, trimEnd)
          : item.points;
      if (dashPoints.length < 2) continue;
      this.tracePoints(context, dashPoints);
      context.lineWidth = (item.edge.arterial ? 1.7 : 1.3) * coordinateScale;
      context.setLineDash(
        item.edge.arterial
          ? [12 * coordinateScale, 10 * coordinateScale]
          : [7 * coordinateScale, 9 * coordinateScale],
      );
      context.stroke();
    }
    context.setLineDash([]);
    context.restore();
  }

  private drawRouteTimes(
    context: CanvasRenderingContext2D,
    state: GameState,
    palette: MapPalette,
    transform: Transform,
  ) {
    context.save();
    context.font = '750 16px "DIN Alternate", "Microsoft YaHei", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (const edge of state.level.edges) {
      const midpoint = edge.points[Math.floor(edge.points.length / 2)];
      if (!midpoint) continue;
      const screen = this.stationScreenPoint(midpoint, transform);
      context.lineWidth = 4;
      context.strokeStyle = palette.nodeShell;
      context.strokeText(`${edge.minutes.toFixed(1)} min`, screen.x, screen.y - 12);
      context.fillStyle = palette.labelText;
      context.fillText(`${edge.minutes.toFixed(1)} min`, screen.x, screen.y - 12);
    }
    context.restore();
  }

  private drawRouteOverlay(
    context: CanvasRenderingContext2D,
    state: GameState,
    options: MapDrawOptions,
    palette: MapPalette,
  ) {
    const coordinateScale = 1;
    const routes = options.previewPath
      ? [{ route: options.previewPath, selected: true }]
      : state.units
          .filter((unit) => unit.task && unit.task.phase !== "loading")
          .map((unit) => ({
            route: unit.task?.route ?? [],
            selected: !options.selectedUnitId || options.selectedUnitId === unit.id,
          }));
    for (const item of routes) {
      if (item.route.length < 2) continue;
      const points = item.route.map((point) => ({ x: point.x, y: point.y }));
      context.save();
      this.tracePoints(context, points);
      context.strokeStyle = item.selected
        ? "rgba(47, 132, 255, 0.24)"
        : "rgba(48, 155, 190, 0.12)";
      context.lineWidth = (item.selected ? 18 : 12) * coordinateScale;
      context.lineCap = "round";
      context.lineJoin = "round";
      context.stroke();
      this.tracePoints(context, points);
      context.strokeStyle = item.selected ? palette.trip : "rgba(48, 155, 190, 0.48)";
      context.lineWidth = (item.selected ? 7 : 4) * coordinateScale;
      context.setLineDash(item.selected ? [14 * coordinateScale, 10 * coordinateScale] : [8 * coordinateScale, 12 * coordinateScale]);
      context.lineDashOffset = -(options.timeSeconds * 22 * coordinateScale) % (24 * coordinateScale);
      context.stroke();
      context.restore();
    }
  }

  private drawTrips(
    context: CanvasRenderingContext2D,
    state: GameState,
    renderMinute: number,
    palette: MapPalette,
    transform: Transform,
  ) {
    const laneOffsetForSegment = (segment: { arterial?: boolean }) =>
      (segment.arterial ? 19 : 15) / 4;
    for (const trip of state.trips) {
      const duration = Math.max(0.1, trip.arrivesAt - trip.startedAt);
      const progress = (renderMinute - trip.startedAt) / duration;
      const elapsed = Math.max(0, renderMinute - trip.startedAt);
      let routePosition: Point;
      if (trip.routeSegments?.length && trip.routeSegments.every((segment) => segment.arterial !== undefined)) {
        routePosition =
          pointAlongTimedPathRightOffset(trip.routeSegments, elapsed, laneOffsetForSegment) ??
          pointAlongPath(trip.route, progress);
      } else {
        const routePoint = trip.routeSegments?.length
          ? pointAlongTimedPath(trip.routeSegments, elapsed) ?? pointAlongPath(trip.route, progress)
          : pointAlongPath(trip.route, progress);
        const laneOffset = nearestRoadLaneOffset(state.level, routePoint);
        routePosition = trip.routeSegments?.length
          ? pointAlongTimedPathRightOffset(trip.routeSegments, elapsed, laneOffset) ?? routePoint
          : pointAlongPathRightOffset(trip.route, progress, laneOffset);
      }
      const point = this.stationScreenPoint(routePosition, transform);
      const trailElapsed = Math.max(0, elapsed - 0.13);
      if (trailElapsed < elapsed) {
        const trailProgress = Math.max(0, (renderMinute - 0.13 - trip.startedAt) / duration);
        const trailWorld =
          trip.routeSegments?.length && trip.routeSegments.every((segment) => segment.arterial !== undefined)
            ? pointAlongTimedPathRightOffset(trip.routeSegments, trailElapsed, laneOffsetForSegment)
            : pointAlongPath(trip.route, trailProgress);
        if (trailWorld) {
          const trailPoint = this.stationScreenPoint(trailWorld, transform);
          if (Math.hypot(point.x - trailPoint.x, point.y - trailPoint.y) >= 1.5) {
            context.beginPath();
            context.moveTo(trailPoint.x, trailPoint.y);
            context.lineTo(point.x, point.y);
            context.strokeStyle = palette.tripGlow;
            context.lineWidth = 5.4;
            context.lineCap = "round";
            context.stroke();
          }
        }
      }
      context.beginPath();
      context.arc(point.x, point.y, 11.5, 0, Math.PI * 2);
      context.fillStyle = palette.tripGlow;
      context.fill();
      context.beginPath();
      context.arc(point.x, point.y, 5, 0, Math.PI * 2);
      context.fillStyle = palette.trip;
      context.fill();
    }
  }

  private drawTrucks(
    context: CanvasRenderingContext2D,
    state: GameState,
    renderMinute: number,
    options: MapDrawOptions,
    palette: MapPalette,
    transform: Transform,
  ) {
    state.units.forEach((unit, index) => {
      let point: Point | null = null;
      const task = unit.task;
      if (task) {
        if (task.phase === "loading") {
          point = this.stationConfigMap.get(task.sourceId)?.position ?? null;
        } else if (task.phase === "moving" || task.phase === "pickup") {
          const interpolatedRemaining = Math.max(
            0,
            task.phaseMinutesRemaining - (renderMinute - state.gameMinute),
          );
          const progress = 1 - interpolatedRemaining / Math.max(0.2, task.routeMinutes);
          const elapsed = Math.max(0, task.routeMinutes - interpolatedRemaining);
          point = task.routeSegments?.length
            ? pointAlongTimedPath(task.routeSegments, elapsed) ?? pointAlongPath(task.route, progress)
            : pointAlongPath(task.route, progress);
        } else {
          point = this.stationConfigMap.get(task.targetId)?.position ?? null;
        }
      } else {
        point = this.stationConfigMap.get(unit.stationId)?.position ?? null;
      }
      if (!point) return;

      const position = this.stationScreenPoint(point, transform);
      const offsetY = -38 - (index % 3) * 17;
      const offsetX = (index % 2 === 0 ? -1 : 1) * (index > 1 ? 5 : 0);
      context.save();
      context.translate(position.x + offsetX, position.y + offsetY);
      context.globalAlpha =
        options.selectedUnitId && options.selectedUnitId !== unit.id ? 0.72 : 1;
      context.fillStyle = palette.truck;
      roundedRect(context, -18, -11, 23, 20, 5);
      context.fill();
      roundedRect(context, 3, -6, 14, 15, 4);
      context.fill();
      context.fillStyle = palette.truckLight;
      roundedRect(context, 6, -3, 8, 8, 2);
      context.fill();
      context.beginPath();
      context.arc(-11, 10, 3.4, 0, Math.PI * 2);
      context.arc(11, 10, 3.4, 0, Math.PI * 2);
      context.fillStyle = palette.labelText;
      context.fill();
      roundedRect(context, -15, -31, 32, 20, 6);
      context.fillStyle = palette.selectedLabel;
      context.fill();
      context.fillStyle = palette.selectedLabelText;
      context.font = '800 16px "Microsoft YaHei", sans-serif';
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.fillText(String(index + 1).padStart(2, "0"), 1, -20.5);
      if (task && task.kind === "transfer" && task.loadedCount > 0) {
        roundedRect(context, -16, 14, 34, 17, 7);
        context.fillStyle = "#f7c438";
        context.fill();
        context.fillStyle = "#123257";
        context.font = '850 11px "DIN Alternate", "Microsoft YaHei", sans-serif';
        context.fillText(`+${task.loadedCount}`, 1, 22.8);
      } else if (task && task.phase === "pickup") {
        roundedRect(context, -16, 14, 34, 17, 7);
        context.fillStyle = "#e8f2ff";
        context.fill();
        context.fillStyle = "#1268ed";
        context.font = '800 10.5px "Microsoft YaHei", sans-serif';
        context.fillText("接车", 1, 22.8);
      } else if (unit.loop) {
        const tag =
          unit.loop.status === "waiting_bikes"
            ? "蓄车"
            : unit.loop.status === "waiting_space"
              ? "待位"
              : "循环";
        roundedRect(context, -16, 14, 34, 17, 7);
        context.fillStyle = unit.loop.status === "active" ? "#1f7cff" : "#6b85a8";
        context.fill();
        context.fillStyle = "#ffffff";
        context.font = '800 10.5px "Microsoft YaHei", sans-serif';
        context.fillText(tag, 1, 22.8);
      }
      context.restore();
    });
  }

  private drawWorkers(
    context: CanvasRenderingContext2D,
    state: GameState,
    renderMinute: number,
    transform: Transform,
  ) {
    state.workers.forEach((worker, index) => {
      let point: Point | null = null;
      if (worker.task?.phase === "moving") {
        const progress =
          1 - Math.max(
            0,
            worker.task.phaseMinutesRemaining - (renderMinute - state.gameMinute),
          ) / Math.max(0.2, worker.task.routeMinutes);
        const elapsed = Math.max(0, worker.task.routeMinutes - worker.task.phaseMinutesRemaining + (renderMinute - state.gameMinute));
        point = worker.task.routeSegments?.length
          ? pointAlongTimedPath(worker.task.routeSegments, elapsed) ?? pointAlongPath(worker.task.route, progress)
          : pointAlongPath(worker.task.route, progress);
      } else {
        const stationId = worker.task?.targetId ?? worker.stationId;
        point = this.stationConfigMap.get(stationId)?.position ?? null;
      }
      if (!point) return;
      const position = this.stationScreenPoint(point, transform);
      context.save();
      context.translate(
        position.x + 42 + (index % 2) * 30,
        position.y - 38 - Math.floor(index / 2) * 26,
      );
      roundedRect(context, -14, -14, 28, 28, 8);
      context.fillStyle = "#f3aa35";
      context.fill();
      context.strokeStyle = "#ffffff";
      context.lineWidth = 2.5;
      context.stroke();
      context.fillStyle = "#ffffff";
      context.save();
      context.translate(-12, -12);
      if (typeof Path2D !== "undefined") {
        if (!this.workerWrenchPath) this.workerWrenchPath = new Path2D(WORKER_WRENCH_PATH_DATA);
        context.fill(this.workerWrenchPath);
      }
      context.restore();
      context.restore();
    });
  }

  private drawGlyph(
    context: CanvasRenderingContext2D,
    glyph: StationGlyph,
  ) {
    if (typeof Path2D === "undefined") return;
    let path = this.glyphPathCache.get(glyph);
    if (!path) {
      path = new Path2D(stationGlyphPaths[glyph]);
      this.glyphPathCache.set(glyph, path);
    }
    context.save();
    context.translate(-12, -12);
    context.strokeStyle = "#ffffff";
    context.lineWidth = 1.8;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.stroke(path);
    context.restore();
  }

  private getStationDemand(state: GameState, stationId: string) {
    const windows = state?.level?.demandWindows;
    if (!Array.isArray(windows) || typeof state.gameMinute !== "number") return null;
    let active = null;
    for (const window of windows) {
      if (
        state.gameMinute >= window.startMinute &&
        state.gameMinute < window.endMinute &&
        (!active || window.startMinute >= active.startMinute)
      ) {
        active = window;
      }
    }
    if (!active) return { outflowRate: 0, inflowRate: 0 };
    const key = `${state.level.id}|${active.id}|${active.startMinute}|${active.baseRate}`;
    if (key !== this.cachedDemandKey || this.cachedLevel !== state.level) {
      this.cachedDemandKey = key;
      this.cachedDemandBaseRate = active.baseRate;
      this.cachedDemandWeights = resolveDemandWeights(state.level, active);
    }
    return {
      outflowRate: this.cachedDemandBaseRate * (this.cachedDemandWeights?.originWeights[stationId] ?? 0),
      inflowRate: this.cachedDemandBaseRate * (this.cachedDemandWeights?.destinationWeights[stationId] ?? 0),
    };
  }

  private drawStation(
    context: CanvasRenderingContext2D,
    state: GameState,
    station: StationState,
    options: MapDrawOptions,
    palette: MapPalette,
    transform: Transform,
  ) {
    const config = this.stationConfigMap.get(station.id);
    if (!config) return;
    const point = this.stationScreenPoint(config.position, transform);
    if (config.isIntersection) {
      return;
    }
    const bikeLimit = stationBikeLimit(state.level, config.id);
    const color = stationDemandColor(station, bikeLimit, this.getStationDemand(state, config.id));
    const glyph = stationGlyph(config);
    const compact = this.isCompactStation(station, state, transform.scale);
    const overview = this.isOverviewStation(station, state, transform.scale);
    const occupancy = stationOccupancy(station);
    const occupancyRatio = Math.min(1, occupancy / Math.max(1, bikeLimit));
    const urgency = Math.max(
      station.waitingStudents > 0 ? station.waitingStudents / 12 : 0,
      station.blockedReturning / 8,
    );
    const isSelected = options.selectedStationId === station.id;
    const isHovered = options.hoveredStationId === station.id;
    const isSource = options.dispatchSourceId === station.id;

    context.save();
    context.translate(point.x, point.y);

    if (isSelected || isHovered || isSource) {
      context.beginPath();
      context.arc(0, 0, compact ? 21 : 34, 0, Math.PI * 2);
      context.fillStyle = isSource ? "rgba(255, 185, 58, 0.2)" : "rgba(47, 125, 246, 0.16)";
      context.fill();
    }

    if (options.dispatchSourceId && !isSource && !compact) {
      context.save();
      context.beginPath();
      context.arc(0, 0, 34 + Math.sin(options.timeSeconds * 5) * 2, 0, Math.PI * 2);
      context.strokeStyle = "rgba(31, 124, 255, 0.55)";
      context.lineWidth = 2;
      context.setLineDash([5, 5]);
      context.stroke();
      context.restore();
    }

    if (urgency > 0.1 && !compact) {
      context.beginPath();
      context.arc(0, 0, 31 + Math.sin(options.timeSeconds * 4) * 2, 0, Math.PI * 2);
      context.strokeStyle = station.waitingStudents >= 10 ? "#ee6c52" : "#f0a43b";
      context.lineWidth = 2;
      context.stroke();

      if (urgency > 0.35) {
        const wave = (options.timeSeconds * 0.85) % 1;
        const radius = 27 + wave * 20;
        const alpha = (1 - wave) * 0.45;
        context.beginPath();
        context.arc(0, 0, radius, 0, Math.PI * 2);
        context.strokeStyle =
          station.waitingStudents >= 10
            ? `rgba(238, 108, 82, ${alpha.toFixed(3)})`
            : `rgba(240, 164, 59, ${alpha.toFixed(3)})`;
        context.lineWidth = 2.2;
        context.stroke();
      }
    }

    if (compact) {
      context.beginPath();
      context.arc(0, 0, 15, 0, Math.PI * 2);
      context.fillStyle = palette.nodeShell;
      context.fill();
      context.lineWidth = 3;
      context.strokeStyle = color.fill;
      context.stroke();
      context.fillStyle = palette.labelText;
      context.font = '800 16px "DIN Alternate", "Microsoft YaHei", sans-serif';
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.lineWidth = 3;
      context.strokeStyle = palette.nodeShell;
      context.strokeText(String(station.availableBikes), 0, 0.5);
      context.fillStyle = color.deep;
      context.fillText(String(station.availableBikes), 0, 0.5);
      if (station.waitingStudents > 0) {
        context.beginPath();
        context.arc(16, -16, 11, 0, Math.PI * 2);
        context.fillStyle = "#ee743f";
        context.fill();
        context.fillStyle = "#ffffff";
        context.font = '800 16px "Microsoft YaHei", sans-serif';
        context.fillText(String(station.waitingStudents), 16, -15.5);
      }
      if (!overview || isSelected || isHovered) {
        const labelWidth = Math.max(58, config.shortName.length * 18 + 18);
        roundedRect(context, -labelWidth / 2, 17, labelWidth, 24, 10);
        context.fillStyle = palette.label;
        context.fill();
        context.fillStyle = palette.labelText;
        context.font = '700 16px "Microsoft YaHei", sans-serif';
        context.fillText(config.shortName, 0, 29);
      }
      context.restore();
      return;
    }

    context.beginPath();
    context.arc(0, 0, 25, 0, Math.PI * 2);
    context.fillStyle = palette.nodeShell;
    context.fill();
    context.strokeStyle = color.pale;
    context.lineWidth = 5;
    context.stroke();

    context.beginPath();
    context.arc(0, 0, 20, 0, Math.PI * 2);
    context.fillStyle = color.fill;
    context.fill();

    context.beginPath();
    context.arc(0, 0, 27, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * occupancyRatio);
    context.strokeStyle = color.deep;
    context.lineWidth = 3.5;
    context.lineCap = "round";
    context.stroke();

    this.drawGlyph(context, glyph);

    context.font = '800 16px "DIN Alternate", "Microsoft YaHei", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.lineWidth = 4;
    context.strokeStyle = palette.nodeShell;
    context.strokeText(String(station.availableBikes), 15, 17);
    context.fillStyle = color.deep;
    context.fillText(String(station.availableBikes), 15, 17);

    const labelWidth = Math.max(82, config.shortName.length * 18 + 28);
    roundedRect(context, -labelWidth / 2, 32, labelWidth, 29, 13);
    context.shadowColor = palette.labelShadow;
    context.shadowBlur = 5;
    context.shadowOffsetY = 2;
    context.fillStyle = isSelected ? palette.selectedLabel : palette.label;
    context.fill();
    context.shadowColor = "transparent";
    context.fillStyle = isSelected ? palette.selectedLabelText : palette.labelText;
    context.font = '750 16px "Microsoft YaHei", sans-serif';
    context.fillText(config.shortName, 0, 47);

    if (station.waitingStudents > 0) {
      const waitWidth = station.waitingStudents >= 10 ? 38 : 32;
      roundedRect(context, 19, -34, waitWidth, 25, 11);
      context.fillStyle = station.waitingStudents >= 10 ? "#ee6744" : "#f0a13d";
      context.fill();
      context.fillStyle = "#ffffff";
      context.font = '800 16px "Microsoft YaHei", sans-serif';
      context.fillText(String(station.waitingStudents), 19 + waitWidth / 2, -21.5);
    }

    if (station.lowBatteryBikes > 0) {
      context.beginPath();
      context.arc(-27, 20, 12, 0, Math.PI * 2);
      context.fillStyle = "#ee6744";
      context.fill();
      context.fillStyle = "#ffffff";
      context.font = '800 16px "Microsoft YaHei", sans-serif';
      context.fillText(String(station.lowBatteryBikes), -27, 20.5);
    }
    context.restore();
  }
}

export { WORLD_HEIGHT, WORLD_WIDTH };
