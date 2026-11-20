import { pointAlongPath, pointAlongPathRightOffset, pointAlongTimedPath, pointAlongTimedPathRightOffset } from "../sim/pathfinding";
import { stationBikeLimit, stationOccupancy } from "../sim/GameEngine";
import { stationGlyph, supplyColor } from "../lib/stationVisuals";
import { stationGlyphPaths } from "../lib/stationGlyphs";
import type { EdgeConfig, GameState, LevelConfig, Point, StationGlyph, StationState } from "../types/game";

const WORLD_WIDTH = 1200;
const WORLD_HEIGHT = 720;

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
    water: "#c7e5ff",
    waterLine: "rgba(255, 255, 255, 0.74)",
    park: "#dceecf",
    parkAlt: "#cfe7ec",
    building: "#eff5f8",
    buildingLine: "rgba(72, 120, 171, 0.12)",
    roadEdge: "#83a5c6",
    roadFill: "#f5f9ff",
    roadDash: "#638cb9",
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

export interface MapDrawOptions {
  selectedStationId: string | null;
  selectedUnitId?: string | null;
  hoveredStationId: string | null;
  previewPath: Point[] | null;
  dispatchSourceId: string | null;
  showGrid: boolean;
  showRoutes: boolean;
  timeSeconds: number;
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

export class MapRenderer {
  private canvas: HTMLCanvasElement;
  private context: CanvasRenderingContext2D;
  private baseCanvas = document.createElement("canvas");
  private baseContext: CanvasRenderingContext2D;
  private baseLayerKey = "";
  private baseLevel: GameState["level"] | null = null;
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

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const context = canvas.getContext("2d");
    const baseContext = this.baseCanvas.getContext("2d");
    if (!context || !baseContext) throw new Error("当前浏览器不支持 Canvas 2D");
    this.context = context;
    this.baseContext = baseContext;
    this.baseCanvas.width = WORLD_WIDTH * this.baseResolution;
    this.baseCanvas.height = WORLD_HEIGHT * this.baseResolution;
  }

  resize(width: number, height: number, dpr: number) {
    this.cssWidth = Math.max(1, width);
    this.cssHeight = Math.max(1, height);
    this.dpr = dpr;
    this.canvas.width = Math.round(this.cssWidth * dpr);
    this.canvas.height = Math.round(this.cssHeight * dpr);
    this.canvas.style.width = `${this.cssWidth}px`;
    this.canvas.style.height = `${this.cssHeight}px`;
  }

  resetView() {
    this.targetZoom = 1;
    this.targetPanX = 0;
    this.targetPanY = 0;
  }

  panBy(dx: number, dy: number) {
    this.view.panX += dx;
    this.view.panY += dy;
    this.targetPanX += dx;
    this.targetPanY += dy;
  }

  zoomAt(screenX: number, screenY: number, factor: number) {
    const anchor = this.screenToWorld(screenX, screenY);
    this.targetZoom = Math.max(0.55, Math.min(2.5, this.targetZoom * factor));
    const fitScale = Math.min(this.cssWidth / this.viewWidth, this.cssHeight / this.viewHeight) * 0.9;
    const scale = fitScale * this.targetZoom;
    this.targetPanX =
      screenX -
      (anchor.x - this.viewOriginX) * scale -
      (this.cssWidth - this.viewWidth * scale) / 2;
    this.targetPanY =
      screenY -
      (anchor.y - this.viewOriginY) * scale -
      (this.cssHeight - this.viewHeight * scale) / 2;
  }

  getZoom() {
    return this.targetZoom;
  }

  getViewportSize() {
    return { width: this.cssWidth, height: this.cssHeight };
  }

  getStationScreenPosition(stationId: string, state: GameState) {
    const config = state.level.stations.find((station) => station.id === stationId);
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
    let closest: StationState | null = null;
    let closestDistance = Number.POSITIVE_INFINITY;
    for (const station of state.stations) {
      const config = state.level.stations.find((item) => item.id === station.id);
      if (!config || config.isIntersection) continue;
      const position = this.stationScreenPoint(config.position);
      const distance = Math.hypot(screenX - position.x, screenY - position.y);
      const hitRadius = this.isCompactStation(station, state) ? 17 : 31;
      if (distance <= hitRadius && distance < closestDistance) {
        closest = station;
        closestDistance = distance;
      }
    }
    return closest;
  }

  draw(
    state: GameState,
    options: MapDrawOptions,
    renderMinute: number,
    theme: MapTheme,
  ) {
    this.updateAnimation();
    this.configureWorld(state);
    this.configureViewBounds(state);
    const context = this.context;
    const palette = palettes[theme];
    context.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    context.clearRect(0, 0, this.cssWidth, this.cssHeight);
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
    context.restore();

    if (options.showRoutes) this.drawRouteTimes(context, state, palette);
    this.drawTrips(context, state, renderMinute, palette);
    this.drawTrucks(context, state, renderMinute, options, palette);
    this.drawWorkers(context, state, renderMinute);
    for (const station of state.stations) {
      this.drawStation(context, state, station, options, palette);
    }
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
    this.drawCampusTexture(context, state, palette);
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
    const fitScale = Math.min(this.cssWidth / this.viewWidth, this.cssHeight / this.viewHeight) * 0.9;
    const scale = fitScale * this.view.zoom;
    return {
      scale,
      offsetX:
        (this.cssWidth - this.viewWidth * scale) / 2 +
        this.view.panX -
        this.viewOriginX * scale,
      offsetY:
        (this.cssHeight - this.viewHeight * scale) / 2 +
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
    this.baseLayerKey = "";
    this.baseLevel = null;
    this.resetView();
  }

  private stationScreenPoint(point: Point) {
    const transform = this.getTransform();
    return {
      x: transform.offsetX + point.x * transform.scale,
      y: transform.offsetY + point.y * transform.scale,
    };
  }

  private configureViewBounds(state: GameState) {
    const bounds = contentViewBounds(state);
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

  private isCompactStation(station: StationState, state: GameState) {
    if (state.level.stations.find((item) => item.id === station.id)?.isIntersection) return false;
    if (this.view.zoom <= 0.8) return true;
    const point = this.stationScreenPoint(
      state.level.stations.find((item) => item.id === station.id)?.position ?? { x: 0, y: 0 },
    );
    return state.stations.some((other) => {
      if (other.id === station.id) return false;
      const config = state.level.stations.find((item) => item.id === other.id);
      if (!config || config.isIntersection) return false;
      const otherPoint = this.stationScreenPoint(config.position);
      return Math.hypot(point.x - otherPoint.x, point.y - otherPoint.y) < 88;
    });
  }

  private isOverviewStation(station: StationState, state: GameState) {
    if (state.level.stations.find((item) => item.id === station.id)?.isIntersection) return false;
    if (this.view.zoom <= 0.65) return true;
    const config = state.level.stations.find((item) => item.id === station.id);
    if (!config) return false;
    const point = this.stationScreenPoint(config.position);
    return state.stations.some((other) => {
      if (other.id === station.id) return false;
      const otherConfig = state.level.stations.find((item) => item.id === other.id);
      if (!otherConfig || otherConfig.isIntersection) return false;
      const otherPoint = this.stationScreenPoint(otherConfig.position);
      return Math.hypot(point.x - otherPoint.x, point.y - otherPoint.y) < 52;
    });
  }

  private drawCampusTexture(
    context: CanvasRenderingContext2D,
    state: GameState,
    palette: MapPalette,
  ) {
    let parkIndex = 0;
    for (const decoration of state.level.decorations ?? []) {
      const x = decoration.x;
      const y = decoration.y;
      const width = decoration.width;
      const height = decoration.height;
      const shape = decoration.shape ?? (decoration.type === "water" ? "ellipse" : "rectangle");
      const drawShape = (offsetX: number, offsetY: number) => {
        context.beginPath();
        if (shape === "ellipse") {
          context.ellipse(offsetX + width / 2, offsetY + height / 2, width / 2, height / 2, 0, 0, Math.PI * 2);
        } else if (shape === "triangle") {
          context.moveTo(offsetX + width / 2, offsetY);
          context.lineTo(offsetX + width, offsetY + height);
          context.lineTo(offsetX, offsetY + height);
          context.closePath();
        } else {
          roundedRect(context, offsetX, offsetY, width, height, decoration.type === "building" ? 3 : 16);
        }
        context.fill();
      };
      if (decoration.type === "water") {
        context.save();
        context.translate(x + width / 2, y + height / 2);
        context.rotate(decoration.rotation ?? 0);
        context.fillStyle = palette.water;
        drawShape(-width / 2, -height / 2);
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
        context.fillStyle = parkIndex % 2 === 0 ? palette.park : palette.parkAlt;
        drawShape(centered ? -width / 2 : 0, centered ? -height / 2 : 0);
        context.restore();
        parkIndex += 1;
      } else {
        context.save();
        const centered = decoration.rotationOrigin === "center";
        context.translate(centered ? x + width / 2 : x, centered ? y + height / 2 : y);
        context.rotate(decoration.rotation ?? 0);
        context.fillStyle = palette.building;
        drawShape(centered ? -width / 2 : 0, centered ? -height / 2 : 0);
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
    options: MapDrawOptions,
    palette: MapPalette,
  ) {
    const coordinateScale = 1;
    context.save();
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const edge of state.level.edges) {
      const points = this.worldEdgePoints(edge);
      const outerWidth = (edge.arterial ? 19 : 15) * coordinateScale;
      const innerWidth = (edge.arterial ? 13 : 10) * coordinateScale;

      this.tracePoints(context, points);
      context.strokeStyle = palette.roadEdge;
      context.lineWidth = outerWidth;
      context.stroke();

      this.tracePoints(context, points);
      context.strokeStyle = palette.roadFill;
      context.lineWidth = innerWidth;
      context.stroke();

      this.tracePoints(context, points);
      context.strokeStyle = palette.roadDash;
      context.lineWidth = (edge.arterial ? 1.7 : 1.3) * coordinateScale;
      context.setLineDash(edge.arterial ? [12 * coordinateScale, 10 * coordinateScale] : [7 * coordinateScale, 9 * coordinateScale]);
      context.stroke();
      context.setLineDash([]);

    }
    context.restore();
  }

  private drawRouteTimes(
    context: CanvasRenderingContext2D,
    state: GameState,
    palette: MapPalette,
  ) {
    context.save();
    context.font = '750 16px "DIN Alternate", "Microsoft YaHei", sans-serif';
    context.textAlign = "center";
    context.textBaseline = "middle";
    for (const edge of state.level.edges) {
      const points = this.worldEdgePoints(edge);
      const midpoint = points[Math.floor(points.length / 2)];
      if (!midpoint) continue;
      const screen = this.stationScreenPoint({
        x: midpoint.x,
        y: midpoint.y,
      });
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
  ) {
    for (const trip of state.trips) {
      const duration = Math.max(0.1, trip.arrivesAt - trip.startedAt);
      const progress = (renderMinute - trip.startedAt) / duration;
      const elapsed = Math.max(0, renderMinute - trip.startedAt);
      const routePoint = trip.routeSegments?.length
        ? pointAlongTimedPath(trip.routeSegments, elapsed) ?? pointAlongPath(trip.route, progress)
        : pointAlongPath(trip.route, progress);
      const laneOffset = nearestRoadLaneOffset(state.level, routePoint);
      const routePosition = trip.routeSegments?.length
        ? pointAlongTimedPathRightOffset(trip.routeSegments, elapsed, laneOffset) ?? routePoint
        : pointAlongPathRightOffset(trip.route, progress, laneOffset);
      const point = this.stationScreenPoint(routePosition);
      context.beginPath();
      context.arc(point.x, point.y, 12, 0, Math.PI * 2);
      context.fillStyle = palette.tripGlow;
      context.fill();
      context.beginPath();
      context.arc(point.x, point.y, 5.2, 0, Math.PI * 2);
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
  ) {
    state.units.forEach((unit, index) => {
      let point: Point | null = null;
      const task = unit.task;
      if (task) {
        if (task.phase === "loading") {
          point = state.level.stations.find((station) => station.id === task.sourceId)?.position ?? null;
        } else if (task.phase === "moving") {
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
          point = state.level.stations.find((station) => station.id === task.targetId)?.position ?? null;
        }
      } else {
        point = state.level.stations.find((station) => station.id === unit.stationId)?.position ?? null;
      }
      if (!point) return;

      const position = this.stationScreenPoint(point);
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
      context.restore();
    });
  }

  private drawWorkers(
    context: CanvasRenderingContext2D,
    state: GameState,
    renderMinute: number,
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
        point = state.level.stations.find((station) => station.id === stationId)?.position ?? null;
      }
      if (!point) return;
      const position = this.stationScreenPoint(point);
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
      context.fill(new Path2D(
        "M22.7 19l-9.1-9.1c.9-2.3.4-5-1.5-6.9-2-2-5-2.4-7.4-1.3L9 6 6 9 1.6 4.7C.4 7.1.9 10.1 2.9 12.1c1.9 1.9 4.6 2.4 6.9 1.5l9.1 9.1c.4.4 1 .4 1.4 0l2.3-2.3c.5-.4.5-1.1.1-1.4z",
      ));
      context.restore();
      context.restore();
    });
  }

  private drawGlyph(
    context: CanvasRenderingContext2D,
    glyph: StationGlyph,
  ) {
    const path = new Path2D(stationGlyphPaths[glyph]);
    context.save();
    context.translate(-12, -12);
    context.strokeStyle = "#ffffff";
    context.lineWidth = 1.8;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.stroke(path);
    context.restore();
  }

  private drawStation(
    context: CanvasRenderingContext2D,
    state: GameState,
    station: StationState,
    options: MapDrawOptions,
    palette: MapPalette,
  ) {
    const config = state.level.stations.find((item) => item.id === station.id);
    if (!config) return;
    const point = this.stationScreenPoint(config.position);
    if (config.isIntersection) {
      context.beginPath();
      context.arc(point.x, point.y, 8, 0, Math.PI * 2);
      context.fillStyle = palette.nodeShell;
      context.fill();
      context.strokeStyle = palette.roadEdge;
      context.lineWidth = 2;
      context.stroke();
      return;
    }
    const bikeLimit = stationBikeLimit(state.level, config.id);
    const color = supplyColor(station.availableBikes, bikeLimit);
    const glyph = stationGlyph(config);
    const compact = this.isCompactStation(station, state);
    const overview = this.isOverviewStation(station, state);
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

    if (urgency > 0.1 && !compact) {
      context.beginPath();
      context.arc(0, 0, 31 + Math.sin(options.timeSeconds * 4) * 2, 0, Math.PI * 2);
      context.strokeStyle = station.waitingStudents >= 10 ? "#ee6c52" : "#f0a43b";
      context.lineWidth = 2;
      context.stroke();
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
