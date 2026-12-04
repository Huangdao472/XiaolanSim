import { useEffect, useRef, useState } from "react";
import { stationGlyphPaths } from "../lib/stationGlyphs";
import { stationGlyph } from "../lib/stationVisuals";
import type { MapTheme } from "../render/MapRenderer";
import type { DecorationConfig, LevelConfig, Point, StationConfig } from "../types/game";
import type { EditorItemSelection, EditorSelection, EditorTool } from "./editorTypes";
import styles from "./EditorCanvas.module.css";
import {
  decorationToWorld,
  getOrientedSelectionBounds,
  hitDecorationShape,
  inferSelectionAngle,
  selectionFrameToWorld,
  type ResizeHandleId,
  type SelectionBounds,
} from "./mapEdits";

const MAX_ZOOM = 5.6;
const editorGlyphPathCache = new Map<string, Path2D>();

interface ViewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface EditorPalette {
  backgroundStart: string;
  backgroundMid: string;
  backgroundEnd: string;
  grid: string;
  water: string;
  park: string;
  building: string;
  roadEdge: string;
  roadFill: string;
  roadDash: string;
  selected: string;
  handle: string;
  handleStroke: string;
  stationLabel: string;
  stationLabelStroke: string;
}

const editorPalettes: Record<MapTheme, EditorPalette> = {
  light: {
    backgroundStart: "#e7f2fb",
    backgroundMid: "#edf4f8",
    backgroundEnd: "#dce9ee",
    grid: "rgba(52, 105, 155, 0.1)",
    water: "#a9d7f4",
    park: "#b9d9b7",
    building: "#d3e0e7",
    roadEdge: "#7298b8",
    roadFill: "#f5fbff",
    roadDash: "rgba(91, 128, 158, 0.8)",
    selected: "#0b6ff2",
    handle: "#ffd04f",
    handleStroke: "#0a4b9c",
    stationLabel: "#123b62",
    stationLabelStroke: "rgba(245, 250, 255, 0.9)",
  },
  dark: {
    backgroundStart: "#102944",
    backgroundMid: "#194166",
    backgroundEnd: "#123454",
    grid: "rgba(158, 196, 232, 0.12)",
    water: "#28628f",
    park: "#2d665b",
    building: "#365c7e",
    roadEdge: "#6f9bc0",
    roadFill: "#244b70",
    roadDash: "rgba(181, 213, 239, 0.72)",
    selected: "#4ea8ff",
    handle: "#ffd45d",
    handleStroke: "#17395d",
    stationLabel: "#f2f8ff",
    stationLabelStroke: "rgba(13, 39, 67, 0.92)",
  },
};

interface EditorCanvasProps {
  theme: MapTheme;
  level: LevelConfig;
  tool: EditorTool;
  selection: EditorSelection;
  selectedItems?: EditorItemSelection[];
  roadStartId: string | null;
  roadMode?: "connect" | "bend";
  onSelect: (selection: EditorSelection) => void;
  onSelectItems?: (items: EditorItemSelection[]) => void;
  onAddStation: (position: Point, isIntersection?: boolean) => void;
  onAddRoad: (stationId: string) => void;
  onAddDecoration: (type: DecorationConfig["type"], position: Point, shape: NonNullable<DecorationConfig["shape"]>) => void;
  decorationShape: NonNullable<DecorationConfig["shape"]>;
  onInsertEdgePoint: (edgeId: string, position: Point) => void;
  onMoveStation: (stationId: string, position: Point) => void;
  onMoveDecoration: (decorationId: string, position: Point) => void;
  onMoveEdgeControl: (edgeId: string, position: Point, index: number) => void;
  onMoveSelected?: (items: EditorItemSelection[], delta: Point) => void;
  onRotateSelected?: (items: EditorItemSelection[], angle: number, pivot: Point) => void;
  onResizeSelected?: (
    items: EditorItemSelection[],
    bounds: SelectionBounds,
    handle: Point,
    handleId?: ResizeHandleId,
    preserveAspect?: boolean,
  ) => void;
  onResizeCanvas: (width: number, height: number) => void;
  onBeginEdit: () => void;
  onEndEdit: () => void;
  onPointerPosition?: (position: Point | null) => void;
}

type DragState =
  | { type: "station"; id: string; offset: Point }
  | { type: "decoration"; id: string; offset: Point }
  | { type: "resize"; items: EditorItemSelection[]; bounds: SelectionBounds; handle: ResizeHandleId }
  | { type: "edge"; id: string; index: number }
  | { type: "multi"; items: EditorItemSelection[]; start: Point }
  | { type: "canvas-resize" }
  | { type: "marquee"; start: Point; current: Point }
  | {
      type: "rotate";
      items: EditorItemSelection[];
      center: Point;
      startAngle: number;
      startFrameAngle: number;
      currentAngle: number;
      snapped: boolean;
      anchorDecoId: string | null;
      startAnchorRotation: number;
    }
  | { type: "pan"; startX: number; startY: number; moved: boolean }
  | { type: "add"; x: number; y: number; moved: boolean }
  | null;

interface SelectionHandleDescriptor {
  id: ResizeHandleId;
  local: Point;
  world: Point;
  kind: "corner" | "edge";
  baseAngle: number;
}

const ROTATE_SNAP_STEP = Math.PI / 12;

function getSelectionKey(items: EditorItemSelection[]) {
  return items
    .map((item) => (item.type === "edgePoint" ? `e:${item.id}:${item.index}` : `${item.type[0]}:${item.id}`))
    .sort()
    .join("|");
}

function getSelectionResizeHandles(bounds: SelectionBounds, scale: number): SelectionHandleDescriptor[] {
  const hw = bounds.width / 2;
  const hh = bounds.height / 2;
  const makeHandle = (
    id: ResizeHandleId,
    x: number,
    y: number,
    kind: "corner" | "edge",
    baseAngle: number,
  ): SelectionHandleDescriptor => ({
    id,
    local: { x, y },
    world: selectionFrameToWorld(bounds, { x, y }),
    kind,
    baseAngle,
  });
  const handles: SelectionHandleDescriptor[] = [
    makeHandle("nw", -hw, -hh, "corner", (-3 * Math.PI) / 4),
    makeHandle("ne", hw, -hh, "corner", -Math.PI / 4),
    makeHandle("se", hw, hh, "corner", Math.PI / 4),
    makeHandle("sw", -hw, hh, "corner", (3 * Math.PI) / 4),
  ];
  if (bounds.width * scale >= 34) {
    handles.push(
      makeHandle("n", 0, -hh, "edge", -Math.PI / 2),
      makeHandle("s", 0, hh, "edge", Math.PI / 2),
    );
  }
  if (bounds.height * scale >= 34) {
    handles.push(
      makeHandle("e", hw, 0, "edge", 0),
      makeHandle("w", -hw, 0, "edge", Math.PI),
    );
  }
  return handles;
}

function getRotateHandlePoint(bounds: SelectionBounds, scale: number): Point {
  return selectionFrameToWorld(bounds, { x: 0, y: -bounds.height / 2 - 24 / scale });
}

function cursorForResizeHandle(boundsAngle: number, baseAngle: number) {
  const normalized = (((boundsAngle + baseAngle) % Math.PI) + Math.PI) % Math.PI;
  const sector = Math.round(normalized / (Math.PI / 4)) % 4;
  return (["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"] as const)[sector]!;
}

function formatDegrees(radians: number) {
  let deg = Math.round((radians * 180) / Math.PI) % 360;
  if (deg > 180) deg -= 360;
  if (deg <= -180) deg += 360;
  return `${deg === 0 ? 0 : deg}°`;
}

function snap(value: number) {
  return Math.round(value * 100) / 100;
}

function distanceToSegment(point: Point, start: Point, end: Point) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  if (dx === 0 && dy === 0) return Math.hypot(point.x - start.x, point.y - start.y);
  const t = Math.max(
    0,
    Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / (dx * dx + dy * dy)),
  );
  return Math.hypot(point.x - (start.x + t * dx), point.y - (start.y + t * dy));
}

function roundedRectPath(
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

function getContentViewBounds(level: LevelConfig): ViewBounds {
  const minX = Math.min(
    ...level.stations.map((station) => station.position.x),
    ...level.edges.flatMap((edge) => edge.points.map((point) => point.x)),
    ...(level.decorations ?? []).map((decoration) => decoration.x),
  );
  const maxX = Math.max(
    ...level.stations.map((station) => station.position.x),
    ...level.edges.flatMap((edge) => edge.points.map((point) => point.x)),
    ...(level.decorations ?? []).map((decoration) => decoration.x + decoration.width),
  );
  const minY = Math.min(
    ...level.stations.map((station) => station.position.y),
    ...level.edges.flatMap((edge) => edge.points.map((point) => point.y)),
    ...(level.decorations ?? []).map((decoration) => decoration.y),
  );
  const maxY = Math.max(
    ...level.stations.map((station) => station.position.y),
    ...level.edges.flatMap((edge) => edge.points.map((point) => point.y)),
    ...(level.decorations ?? []).map((decoration) => decoration.y + decoration.height),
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

function getDecorationBounds(decoration: NonNullable<LevelConfig["decorations"]>[number]) {
  const centered = decoration.type === "water" || decoration.rotationOrigin === "center";
  const left = centered ? -decoration.width / 2 : 0;
  const top = centered ? -decoration.height / 2 : 0;
  const corners = [
    decorationToWorld(decoration, { x: left, y: top }),
    decorationToWorld(decoration, { x: left + decoration.width, y: top }),
    decorationToWorld(decoration, { x: left + decoration.width, y: top + decoration.height }),
    decorationToWorld(decoration, { x: left, y: top + decoration.height }),
  ];
  return {
    left: Math.min(...corners.map((point) => point.x)),
    right: Math.max(...corners.map((point) => point.x)),
    top: Math.min(...corners.map((point) => point.y)),
    bottom: Math.max(...corners.map((point) => point.y)),
  };
}

export function EditorCanvas({
  theme,
  level,
  tool,
  selection,
  selectedItems = selection && selection.type !== "edge" ? [selection] : [],
  roadStartId,
  roadMode = "connect",
  onSelect,
  onSelectItems = () => {},
  onAddStation,
  onAddRoad,
  onAddDecoration,
  decorationShape,
  onInsertEdgePoint,
  onMoveStation,
  onMoveDecoration,
  onMoveEdgeControl,
  onMoveSelected = () => {},
  onRotateSelected = () => {},
  onResizeSelected = () => {},
  onResizeCanvas,
  onBeginEdit,
  onEndEdit,
  onPointerPosition,
}: EditorCanvasProps) {
  const palette = editorPalettes[theme];
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const levelRef = useRef(level);
  const toolRef = useRef(tool);
  const selectionRef = useRef(selection);
  const selectedItemsRef = useRef(selectedItems);
  const roadStartRef = useRef(roadStartId);
  const viewBoundsRef = useRef(getContentViewBounds(level));
  const dragRef = useRef<DragState>(null);
  const hoverRef = useRef<Point | null>(null);
  const hoverHandleRef = useRef<ResizeHandleId | "rotate" | null>(null);
  const groupOrientationRef = useRef<{
    key: string;
    angle: number;
    anchorDecoId: string | null;
    anchorDecoRotation: number;
  }>({
    key: "",
    angle: 0,
    anchorDecoId: null,
    anchorDecoRotation: 0,
  });
  const marqueeRef = useRef<{ start: Point; current: Point } | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{
    distance: number;
    centerX: number;
    centerY: number;
  } | null>(null);
  const suppressGestureRef = useRef(false);
  const viewRef = useRef({
    zoom: 1,
    targetZoom: 1,
    panX: 0,
    panY: 0,
    targetPanX: 0,
    targetPanY: 0,
    width: 1,
    height: 1,
    dpr: 1,
  });
  const [zoomLabel, setZoomLabel] = useState(100);

  levelRef.current = level;
  toolRef.current = tool;
  selectionRef.current = selection;
  selectedItemsRef.current = selectedItems;
  roadStartRef.current = roadStartId;

  const getWorldSize = () => ({
    width: Math.max(1, levelRef.current.coordinateSystem.width),
    height: Math.max(1, levelRef.current.coordinateSystem.height),
  });

  const getTransform = () => {
    const view = viewRef.current;
    const bounds = viewBoundsRef.current;
    const fit = Math.min(view.width / bounds.width, view.height / bounds.height) * 0.9;
    const scale = fit * view.zoom;
    return {
      scale,
      x: (view.width - bounds.width * scale) / 2 + view.panX - bounds.x * scale,
      y: (view.height - bounds.height * scale) / 2 + view.panY - bounds.y * scale,
    };
  };

  const screenToWorld = (x: number, y: number): Point => {
    const transform = getTransform();
    return {
      x: (x - transform.x) / transform.scale,
      y: (y - transform.y) / transform.scale,
    };
  };

  const worldToScreen = (point: Point) => {
    const transform = getTransform();
    return { x: transform.x + point.x * transform.scale, y: transform.y + point.y * transform.scale };
  };

  const minimumZoom = () => {
    const view = viewRef.current;
    const bounds = viewBoundsRef.current;
    const fit = Math.min(view.width / bounds.width, view.height / bounds.height) * 0.9;
    const world = getWorldSize();
    return Math.max(0.04, Math.min(1, Math.min(view.width / world.width, view.height / world.height) / fit));
  };

  const centerCanvasAtZoom = () => {
    const view = viewRef.current;
    const bounds = viewBoundsRef.current;
    const world = getWorldSize();
    const scale = Math.min(view.width / bounds.width, view.height / bounds.height) * 0.9 * view.targetZoom;
    view.targetPanX = (view.width - world.width * scale) / 2 - (view.width - bounds.width * scale) / 2 + bounds.x * scale;
    view.targetPanY = (view.height - world.height * scale) / 2 - (view.height - bounds.height * scale) / 2 + bounds.y * scale;
  };

  const zoomAround = (
    screenX: number,
    screenY: number,
    factor: number,
    panDeltaX = 0,
    panDeltaY = 0,
  ) => {
    const view = viewRef.current;
    const anchor = screenToWorld(screenX, screenY);
    view.targetZoom = Math.max(
      minimumZoom(),
      Math.min(MAX_ZOOM, view.targetZoom * factor),
    );
    const bounds = viewBoundsRef.current;
    const fit = Math.min(view.width / bounds.width, view.height / bounds.height) * 0.9;
    const scale = fit * view.targetZoom;
    view.targetPanX =
      screenX -
      (anchor.x - bounds.x) * scale -
      (view.width - bounds.width * scale) / 2 +
      panDeltaX;
    view.targetPanY =
      screenY -
      (anchor.y - bounds.y) * scale -
      (view.height - bounds.height * scale) / 2 +
      panDeltaY;
    if (view.targetZoom <= minimumZoom() + 0.0001) centerCanvasAtZoom();
    setZoomLabel(Math.round(view.targetZoom * 100));
  };

  const hitStation = (position: Point) => {
    const transform = getTransform();
    return (
      [...levelRef.current.stations]
        .reverse()
        .find(
          (station) =>
            Math.hypot(
              station.position.x - position.x,
              station.position.y - position.y,
            ) * transform.scale <= 30,
        ) ?? null
    );
  };

  const hitDecoration = (position: Point) => {
    return (
      [...(levelRef.current.decorations ?? [])]
        .reverse()
        .find(
          (decoration) => hitDecorationShape(decoration, position),
        ) ?? null
    );
  };

  const hitEdge = (position: Point) => {
    const tolerance = 10 / getTransform().scale;
    return (
      [...levelRef.current.edges].reverse().find((edge) =>
        edge.points.some(
          (point, index) =>
            index > 0 &&
            distanceToSegment(position, edge.points[index - 1]!, point) <= tolerance,
        ),
      ) ?? null
    );
  };

  const selectedEdgeHandles = () => {
    const current = selectionRef.current;
    if (current?.type !== "edge") return [];
    const points = levelRef.current.edges.find((edge) => edge.id === current.id)?.points ?? [];
    if (points.length === 2) return [{ index: 1, x: (points[0]!.x + points[1]!.x) / 2, y: (points[0]!.y + points[1]!.y) / 2 }];
    return points.slice(1, -1).map((point, index) => ({ ...point, index: index + 1 }));
  };

  const resolveSelectionBounds = (currentLevel: LevelConfig, items: EditorItemSelection[]): SelectionBounds | null => {
    if (!items.length) {
      groupOrientationRef.current.key = "";
      return null;
    }
    if (items.length === 1 && items[0]!.type === "decoration") {
      const decoration = currentLevel.decorations?.find((candidate) => candidate.id === items[0]!.id);
      if (!decoration) return null;
      const angle = decoration.rotation ?? 0;
      groupOrientationRef.current = {
        key: getSelectionKey(items),
        angle,
        anchorDecoId: decoration.id,
        anchorDecoRotation: angle,
      };
      return getOrientedSelectionBounds(currentLevel, items, angle);
    }

    const key = getSelectionKey(items);
    const firstDecoItem = items.find((item) => item.type === "decoration");
    const anchorDeco = firstDecoItem
      ? currentLevel.decorations?.find((candidate) => candidate.id === firstDecoItem.id) ?? null
      : null;
    const state = groupOrientationRef.current;
    const activeDrag = dragRef.current;

    if (activeDrag?.type === "rotate" && getSelectionKey(activeDrag.items) === key) {
      let liveAngle = activeDrag.currentAngle;
      if (activeDrag.anchorDecoId) {
        const liveDeco = currentLevel.decorations?.find((candidate) => candidate.id === activeDrag.anchorDecoId);
        if (liveDeco) {
          liveAngle = activeDrag.startFrameAngle + ((liveDeco.rotation ?? 0) - activeDrag.startAnchorRotation);
        }
      }
      return getOrientedSelectionBounds(currentLevel, items, liveAngle);
    }

    if (state.key !== key) {
      const inferred = inferSelectionAngle(currentLevel, items);
      groupOrientationRef.current = {
        key,
        angle: inferred,
        anchorDecoId: anchorDeco?.id ?? null,
        anchorDecoRotation: anchorDeco?.rotation ?? 0,
      };
    } else if (state.anchorDecoId && anchorDeco && anchorDeco.id === state.anchorDecoId) {
      const currentRotation = anchorDeco.rotation ?? 0;
      const diff = currentRotation - state.anchorDecoRotation;
      if (Math.abs(diff) > 1e-6) {
        state.angle += diff;
        state.anchorDecoRotation = currentRotation;
      }
    }

    return getOrientedSelectionBounds(currentLevel, items, groupOrientationRef.current.angle);
  };

  const hitSelectionControl = (
    bounds: SelectionBounds,
    world: Point,
    scale: number,
  ): { type: "rotate" } | { type: "resize"; handle: SelectionHandleDescriptor } | null => {
    const rotatePoint = getRotateHandlePoint(bounds, scale);
    if (Math.hypot(world.x - rotatePoint.x, world.y - rotatePoint.y) * scale <= 16) {
      return { type: "rotate" };
    }
    const handles = getSelectionResizeHandles(bounds, scale);
    for (const handle of handles) {
      const radius = handle.kind === "corner" ? 14 : 13;
      if (Math.hypot(world.x - handle.world.x, world.y - handle.world.y) * scale <= radius) {
        return { type: "resize", handle };
      }
    }
    return null;
  };

  useEffect(() => {
    viewBoundsRef.current = getContentViewBounds(levelRef.current);
    viewRef.current.targetZoom = 1;
    viewRef.current.targetPanX = 0;
    viewRef.current.targetPanY = 0;
    setZoomLabel(100);
  }, [level.id]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const context = canvas.getContext("2d");
    if (!context) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const view = viewRef.current;
      view.width = rect.width;
      view.height = rect.height;
      view.dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(rect.width * view.dpr);
      canvas.height = Math.round(rect.height * view.dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
    };
    resize();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(container);
    window.addEventListener("resize", resize);

    let frame = 0;
    const draw = (time: number) => {
      const view = viewRef.current;
      const zoomDelta = view.targetZoom - view.zoom;
      const panXDelta = view.targetPanX - view.panX;
      const panYDelta = view.targetPanY - view.panY;
      if (Math.abs(zoomDelta) > 0.001) view.zoom += zoomDelta * 0.22;
      if (Math.abs(panXDelta) > 0.05) view.panX += panXDelta * 0.25;
      if (Math.abs(panYDelta) > 0.05) view.panY += panYDelta * 0.25;

      context.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
      context.clearRect(0, 0, view.width, view.height);
      const background = context.createLinearGradient(0, 0, view.width, view.height);
      background.addColorStop(0, palette.backgroundStart);
      background.addColorStop(0.55, palette.backgroundMid);
      background.addColorStop(1, palette.backgroundEnd);
      context.fillStyle = background;
      context.fillRect(0, 0, view.width, view.height);

      const transform = getTransform();
      context.save();
      context.translate(transform.x, transform.y);
      context.scale(transform.scale, transform.scale);

      context.strokeStyle = palette.grid;
      context.lineWidth = 1 / transform.scale;
      const world = getWorldSize();
      context.save();
      context.strokeStyle = palette.handleStroke;
      context.lineWidth = 2 / transform.scale;
      context.setLineDash([12 / transform.scale, 8 / transform.scale]);
      context.strokeRect(0, 0, world.width, world.height);
      context.setLineDash([]);
      context.fillStyle = palette.handle;
      context.fillRect(world.width - 10 / transform.scale, world.height - 10 / transform.scale, 20 / transform.scale, 20 / transform.scale);
      context.strokeStyle = palette.handleStroke;
      context.strokeRect(world.width - 10 / transform.scale, world.height - 10 / transform.scale, 20 / transform.scale, 20 / transform.scale);
      context.restore();
      for (let x = 0; x <= world.width; x += 40) {
        context.beginPath();
        context.moveTo(x, 0);
        context.lineTo(x, world.height);
        context.stroke();
      }
      for (let y = 0; y <= world.height; y += 40) {
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(world.width, y);
        context.stroke();
      }

      for (const decoration of levelRef.current.decorations ?? []) {
        context.save();
        const centered = decoration.type === "water" || decoration.rotationOrigin === "center";
        context.translate(centered ? decoration.x + decoration.width / 2 : decoration.x, centered ? decoration.y + decoration.height / 2 : decoration.y);
        context.rotate(decoration.rotation ?? 0);
        context.fillStyle = decoration.type === "water" ? palette.water : decoration.type === "park" ? palette.park : palette.building;
        context.beginPath();
        const shape = decoration.shape ?? (decoration.type === "water" ? "ellipse" : "rectangle");
        const offsetX = centered ? -decoration.width / 2 : 0;
        const offsetY = centered ? -decoration.height / 2 : 0;
        if (shape === "ellipse") {
          context.ellipse(offsetX + decoration.width / 2, offsetY + decoration.height / 2, decoration.width / 2, decoration.height / 2, 0, 0, Math.PI * 2);
        } else if (shape === "triangle") {
          context.moveTo(offsetX + decoration.width / 2, offsetY);
          context.lineTo(offsetX + decoration.width, offsetY + decoration.height);
          context.lineTo(offsetX, offsetY + decoration.height);
          context.closePath();
        } else {
          roundedRectPath(context, offsetX, offsetY, decoration.width, decoration.height, 4);
        }
        context.fill();
        context.restore();
      }

      for (const edge of levelRef.current.edges) {
        const selected = selectionRef.current?.type === "edge" && selectionRef.current.id === edge.id;
        const points = edge.points;
        const trace = () => {
          context.beginPath();
          context.moveTo(points[0]!.x, points[0]!.y);
          for (const point of points.slice(1)) {
            context.lineTo(point.x, point.y);
          }
        };
        context.lineCap = "round";
        context.lineJoin = "round";
        trace();
        context.strokeStyle = selected ? palette.selected : palette.roadEdge;
        context.lineWidth = (edge.arterial ? 11 : 8) / transform.scale;
        context.stroke();
        trace();
        context.strokeStyle = palette.roadFill;
        context.lineWidth = (edge.arterial ? 7 : 5) / transform.scale;
        context.stroke();
      }

      for (const edge of levelRef.current.edges) {
        if (edge.points.length < 2) continue;
        context.save();
        context.setLineDash([8 / transform.scale, 7 / transform.scale]);
        context.strokeStyle = palette.roadDash;
        context.lineWidth = 1.2 / transform.scale;
        context.beginPath();
        context.moveTo(edge.points[0]!.x, edge.points[0]!.y);
        for (const point of edge.points.slice(1)) {
          context.lineTo(point.x, point.y);
        }
        context.stroke();
        context.restore();
      }

      const stationById = new Map(levelRef.current.stations.map((station) => [station.id, station]));

      if (roadStartRef.current) {
        const start = stationById.get(roadStartRef.current);
        const end = hoverRef.current;
        if (start && end) {
          context.save();
          context.setLineDash([9 / transform.scale, 7 / transform.scale]);
          context.strokeStyle = palette.handle;
          context.lineWidth = 2.5 / transform.scale;
          context.beginPath();
          context.moveTo(start.position.x, start.position.y);
          context.lineTo(end.x, end.y);
          context.stroke();
          context.restore();
        }
      }

      for (const station of levelRef.current.stations) {
        const selected =
          selectionRef.current?.type === "station" && selectionRef.current.id === station.id;
        const point = {
          x: station.position.x,
          y: station.position.y,
        };
        const ratio = station.initialAvailable / Math.max(1, station.capacity);
        const color = ratio >= 0.5 ? "#1ba471" : ratio >= 0.22 ? "#dfa22f" : "#dd5c4e";
        const markerUnit = 1 / transform.scale;
        context.save();
        context.translate(point.x, point.y);
        if (station.isIntersection) {
          context.beginPath();
          context.arc(0, 0, 9 * markerUnit, 0, Math.PI * 2);
          context.fillStyle = palette.roadEdge;
          context.fill();
          context.strokeStyle = palette.roadFill;
          context.lineWidth = 3 * markerUnit;
          context.stroke();
          context.fillStyle = palette.stationLabel;
          context.font = `700 ${Math.max(16, 16 * markerUnit)}px "Microsoft YaHei", sans-serif`;
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.strokeStyle = palette.stationLabelStroke;
          context.lineWidth = 4 * markerUnit;
          context.strokeText("路口", 0, 25 * markerUnit);
          context.fillText("路口", 0, 25 * markerUnit);
          context.restore();
          continue;
        }
        if (selected) {
          context.beginPath();
          context.arc(
            0,
            0,
            (29 + Math.sin(time / 240) * 2) * markerUnit,
            0,
            Math.PI * 2,
          );
          context.fillStyle = "rgba(27, 122, 246, 0.16)";
          context.fill();
        }
        context.beginPath();
        context.arc(0, 0, 20 * markerUnit, 0, Math.PI * 2);
        context.fillStyle = color;
        context.fill();
        context.strokeStyle = "#ffffff";
        context.lineWidth = 4 * markerUnit;
        context.stroke();
        if (typeof Path2D !== "undefined") {
          const glyphKey = stationGlyph(station);
          let glyphPath = editorGlyphPathCache.get(glyphKey);
          if (!glyphPath) {
            glyphPath = new Path2D(stationGlyphPaths[glyphKey]);
            editorGlyphPathCache.set(glyphKey, glyphPath);
          }
          context.save();
          context.scale(0.82 * markerUnit, 0.82 * markerUnit);
          context.translate(-12, -12);
          context.strokeStyle = "#ffffff";
          context.lineWidth = 2.2;
          context.lineJoin = "round";
          context.lineCap = "round";
          context.stroke(glyphPath);
          context.restore();
        } else {
          context.fillStyle = "#ffffff";
          context.beginPath();
          context.arc(0, 0, 5 * markerUnit, 0, Math.PI * 2);
          context.fill();
        }
        context.fillStyle = palette.stationLabel;
        context.font = `700 ${Math.max(16, 16 * markerUnit)}px "Microsoft YaHei", sans-serif`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.strokeStyle = palette.stationLabelStroke;
        context.lineWidth = 4 * markerUnit;
        context.strokeText(station.shortName, 0, 34 * markerUnit);
        context.fillText(station.shortName, 0, 34 * markerUnit);
        context.restore();
      }

      for (const edgeHandle of selectedEdgeHandles()) {
        context.save();
        context.beginPath();
        context.arc(
          edgeHandle.x,
          edgeHandle.y,
          7 / transform.scale,
          0,
          Math.PI * 2,
        );
        context.fillStyle = palette.handle;
        context.fill();
        context.strokeStyle = palette.handleStroke;
        context.lineWidth = 2 / transform.scale;
        context.stroke();
        context.restore();
      }

      context.restore();
      context.save();
      context.translate(transform.x, transform.y);
      context.scale(transform.scale, transform.scale);
      for (const item of selectedItemsRef.current) {
        if (item.type === "edgePoint") {
          const point = levelRef.current.edges.find((edge) => edge.id === item.id)?.points[item.index];
          if (point) {
            context.save();
            context.strokeStyle = palette.selected;
            context.lineWidth = 2 / transform.scale;
            context.beginPath();
            context.arc(point.x, point.y, 9 / transform.scale, 0, Math.PI * 2);
            context.stroke();
            context.restore();
          }
        }
      }
      const selectionBounds = resolveSelectionBounds(levelRef.current, selectedItemsRef.current);
      const activeDrag = dragRef.current;
      if (selectionBounds && selectedItemsRef.current.length > 0) {
        const invScale = 1 / transform.scale;
        const hw = selectionBounds.width / 2;
        const hh = selectionBounds.height / 2;
        const handles = getSelectionResizeHandles(selectionBounds, transform.scale);
        const activeHandleId =
          activeDrag?.type === "resize"
            ? activeDrag.handle
            : activeDrag?.type === "rotate"
              ? "rotate"
              : hoverHandleRef.current;

        context.save();
        context.translate(selectionBounds.center.x, selectionBounds.center.y);
        context.rotate(selectionBounds.angle);

        // Subtle oriented selection tint + crisp dashed outline
        context.fillStyle = theme === "dark" ? "rgba(78, 168, 255, 0.08)" : "rgba(11, 111, 242, 0.055)";
        context.fillRect(-hw, -hh, selectionBounds.width, selectionBounds.height);

        context.strokeStyle = palette.selected;
        context.lineWidth = 1.9 * invScale;
        context.setLineDash([7 * invScale, 5 * invScale]);
        context.strokeRect(-hw, -hh, selectionBounds.width, selectionBounds.height);
        context.setLineDash([]);

        // Center pivot crosshair while rotating
        if (activeDrag?.type === "rotate") {
          const cross = 6 * invScale;
          context.strokeStyle = palette.selected;
          context.lineWidth = 1.6 * invScale;
          context.beginPath();
          context.moveTo(-cross, 0);
          context.lineTo(cross, 0);
          context.moveTo(0, -cross);
          context.lineTo(0, cross);
          context.stroke();
          context.beginPath();
          context.arc(0, 0, 3 * invScale, 0, Math.PI * 2);
          context.fillStyle = palette.handle;
          context.fill();
          context.stroke();
        }

        // Orbiting top-center rotate stem + knob
        const rotateY = -hh - 24 * invScale;
        const rotateHot = activeHandleId === "rotate";
        const rotateRadius = (rotateHot ? 11.2 : 10) * invScale;
        context.beginPath();
        context.moveTo(0, -hh);
        context.lineTo(0, rotateY + rotateRadius);
        context.strokeStyle = palette.selected;
        context.lineWidth = 1.8 * invScale;
        context.stroke();

        context.beginPath();
        context.arc(0, rotateY, rotateRadius, 0, Math.PI * 2);
        context.fillStyle = palette.handle;
        context.fill();
        context.strokeStyle = palette.handleStroke;
        context.lineWidth = 2 * invScale;
        context.stroke();

        context.beginPath();
        context.arc(0, rotateY, 4.8 * invScale, Math.PI * 0.15, Math.PI * 1.45);
        context.strokeStyle = palette.handleStroke;
        context.lineWidth = 1.7 * invScale;
        context.stroke();
        context.beginPath();
        context.moveTo(3.2 * invScale, rotateY - 4.2 * invScale);
        context.lineTo(5.2 * invScale, rotateY + 0.6 * invScale);
        context.lineTo(0.4 * invScale, rotateY - 1.2 * invScale);
        context.stroke();

        // Oriented resize handles (4 corners + edge midpoints)
        for (const handle of handles) {
          const isHot = activeHandleId === handle.id;
          context.fillStyle = isHot ? palette.handle : "#ffffff";
          context.strokeStyle = isHot ? palette.handleStroke : palette.selected;
          context.lineWidth = 1.9 * invScale;
          if (handle.kind === "corner") {
            const size = (isHot ? 12 : 10) * invScale;
            roundedRectPath(context, handle.local.x - size / 2, handle.local.y - size / 2, size, size, 2.5 * invScale);
            context.fill();
            context.stroke();
          } else {
            const horizontal = handle.id === "n" || handle.id === "s";
            const pillW = (horizontal ? (isHot ? 16 : 14) : (isHot ? 6.5 : 5.5)) * invScale;
            const pillH = (horizontal ? (isHot ? 6.5 : 5.5) : (isHot ? 16 : 14)) * invScale;
            roundedRectPath(context, handle.local.x - pillW / 2, handle.local.y - pillH / 2, pillW, pillH, 3 * invScale);
            context.fill();
            context.stroke();
          }
        }
        context.restore();

        // Upright live rotation angle readout pill while dragging rotation
        if (activeDrag?.type === "rotate") {
          const tipWorld = getRotateHandlePoint(selectionBounds, transform.scale);
          const tipScreenX = transform.x + tipWorld.x * transform.scale;
          const tipScreenY = transform.y + tipWorld.y * transform.scale;
          const label = activeDrag.snapped
            ? `${formatDegrees(selectionBounds.angle)} · 对齐`
            : formatDegrees(selectionBounds.angle);
          context.save();
          context.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
          context.font = '700 12px "Microsoft YaHei", sans-serif';
          const textWidth = context.measureText(label).width;
          const pillW = textWidth + 16;
          const pillH = 24;
          const px = Math.max(8, Math.min(view.width - pillW - 8, tipScreenX - pillW / 2));
          const py = Math.max(8, tipScreenY - 36);
          roundedRectPath(context, px, py, pillW, pillH, 12);
          context.fillStyle = theme === "dark" ? "rgba(9, 28, 52, 0.94)" : "rgba(14, 46, 88, 0.92)";
          context.fill();
          context.strokeStyle = palette.handle;
          context.lineWidth = 1.4;
          context.stroke();
          context.fillStyle = "#ffffff";
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.fillText(label, px + pillW / 2, py + pillH / 2 + 0.5);
          context.restore();
        }
      }
      context.restore();
      const marquee = marqueeRef.current;
      if (marquee) {
        const left = Math.min(marquee.start.x, marquee.current.x);
        const top = Math.min(marquee.start.y, marquee.current.y);
        const width = Math.abs(marquee.current.x - marquee.start.x);
        const height = Math.abs(marquee.current.y - marquee.start.y);
        context.save();
        context.fillStyle = "rgba(78, 168, 255, 0.14)";
        context.strokeStyle = palette.selected;
        context.lineWidth = 1.5;
        context.setLineDash([6, 4]);
        context.fillRect(left, top, width, height);
        context.strokeRect(left, top, width, height);
        context.restore();
      }
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);

    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const view = viewRef.current;
      const rect = canvas.getBoundingClientRect();
      const mouseX = event.clientX - rect.left;
      const mouseY = event.clientY - rect.top;
      zoomAround(mouseX, mouseY, event.deltaY > 0 ? 0.9 : 1.1);
    };
    canvas.addEventListener("wheel", wheel, { passive: false });

    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("wheel", wheel);
    };
  }, [palette, theme]);

  const pointerPosition = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const finishDragEdit = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag && ["station", "decoration", "resize", "edge", "multi", "rotate", "canvas-resize"].includes(drag.type)) {
      onEndEdit();
    }
  };

  const cancelGesture = () => {
    finishDragEdit();
    hoverHandleRef.current = null;
    pointersRef.current.clear();
    pinchRef.current = null;
    marqueeRef.current = null;
    suppressGestureRef.current = false;
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const screen = pointerPosition(event);
    pointersRef.current.set(event.pointerId, screen);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (pointersRef.current.size >= 2) {
      finishDragEdit();
      const [first, second] = [...pointersRef.current.values()];
      if (first && second) {
        pinchRef.current = {
          distance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
          centerX: (first.x + second.x) / 2,
          centerY: (first.y + second.y) / 2,
        };
        suppressGestureRef.current = true;
        dragRef.current = null;
      }
      return;
    }
    const world = screenToWorld(screen.x, screen.y);
    const station = hitStation(world);
    const decoration = hitDecoration(world);
    const edge = hitEdge(world);
    const activeTool = toolRef.current;

    if (event.button === 1 || event.button === 2) {
      dragRef.current = {
        type: "pan",
        startX: screen.x,
        startY: screen.y,
        moved: false,
      };
      return;
    }

    const worldSize = getWorldSize();
    if (activeTool === "select" && Math.hypot(world.x - worldSize.width, world.y - worldSize.height) * getTransform().scale <= 24) {
      onBeginEdit();
      dragRef.current = { type: "canvas-resize" };
      return;
    }

    if (activeTool === "road") {
      if (station) onAddRoad(station.id);
      else if (roadMode === "bend" && edge) onInsertEdgePoint(edge.id, { x: snap(world.x), y: snap(world.y) });
      return;
    }

    const transform = getTransform();
    const selectedItems = selectedItemsRef.current;
    const selectionBounds = resolveSelectionBounds(levelRef.current, selectedItems);
    if ((activeTool === "select" || activeTool === "marquee") && selectionBounds && selectedItems.length > 0) {
      const controlHit = hitSelectionControl(selectionBounds, world, transform.scale);
      if (controlHit?.type === "rotate") {
        const firstDecoItem = selectedItems.find((item) => item.type === "decoration");
        const anchorDeco = firstDecoItem
          ? levelRef.current.decorations?.find((candidate) => candidate.id === firstDecoItem.id) ?? null
          : null;
        onBeginEdit();
        dragRef.current = {
          type: "rotate",
          items: selectedItems,
          center: selectionBounds.center,
          startAngle: Math.atan2(world.y - selectionBounds.center.y, world.x - selectionBounds.center.x),
          startFrameAngle: selectionBounds.angle,
          currentAngle: selectionBounds.angle,
          snapped: false,
          anchorDecoId: anchorDeco?.id ?? null,
          startAnchorRotation: anchorDeco?.rotation ?? 0,
        };
        hoverHandleRef.current = "rotate";
        event.currentTarget.style.cursor = "grabbing";
        return;
      }
      if (controlHit?.type === "resize") {
        onBeginEdit();
        dragRef.current = {
          type: "resize",
          items: selectedItems,
          bounds: selectionBounds,
          handle: controlHit.handle.id,
        };
        hoverHandleRef.current = controlHit.handle.id;
        event.currentTarget.style.cursor = cursorForResizeHandle(selectionBounds.angle, controlHit.handle.baseAngle);
        return;
      }
    }
    const edgeHandle = selectedEdgeHandles().find((handle) =>
      Math.hypot(world.x - handle.x, world.y - handle.y) * transform.scale <= 14,
    );
    const selectedControlPoint = selectedItems.find((item) => {
      if (item.type !== "edgePoint") return false;
      const point = levelRef.current.edges.find((candidate) => candidate.id === item.id)?.points[item.index];
      return point ? Math.hypot(world.x - point.x, world.y - point.y) * transform.scale <= 14 : false;
    });
    if (selectedControlPoint) {
      onBeginEdit();
      dragRef.current = { type: "multi", items: selectedItems, start: { x: world.x, y: world.y } };
      return;
    }
    if (edgeHandle) {
      const current = selectionRef.current;
      if (current?.type === "edge") {
        onBeginEdit();
        dragRef.current = { type: "edge", id: current.id, index: edgeHandle.index };
        return;
      }
    }

    const selected = selectionRef.current;
    const canEditExisting = activeTool === "select";
    if (station && (canEditExisting || (selected?.type === "station" && selected.id === station.id))) {
      onSelect({ type: "station", id: station.id });
      onSelectItems(
        selectedItemsRef.current.some((item) => item.type === "station" && item.id === station.id)
          ? selectedItemsRef.current
          : [{ type: "station", id: station.id }],
      );
      onBeginEdit();
      if (selectedItemsRef.current.some((item) => item.type === "station" && item.id === station.id) && selectedItemsRef.current.length > 1) {
        dragRef.current = { type: "multi", items: selectedItemsRef.current, start: { x: world.x, y: world.y } };
        return;
      }
      dragRef.current = {
        type: "station",
        id: station.id,
        offset: {
          x: world.x - station.position.x,
          y: world.y - station.position.y,
        },
      };
      return;
    }
    if (decoration && (canEditExisting || (selected?.type === "decoration" && selected.id === decoration.id))) {
      onSelect({ type: "decoration", id: decoration.id });
      onSelectItems(
        selectedItemsRef.current.some((item) => item.type === "decoration" && item.id === decoration.id)
          ? selectedItemsRef.current
          : [{ type: "decoration", id: decoration.id }],
      );
      onBeginEdit();
      if (selectedItemsRef.current.some((item) => item.type === "decoration" && item.id === decoration.id) && selectedItemsRef.current.length > 1) {
        dragRef.current = { type: "multi", items: selectedItemsRef.current, start: { x: world.x, y: world.y } };
        return;
      }
      dragRef.current = {
        type: "decoration",
        id: decoration.id,
        offset: { x: world.x - decoration.x, y: world.y - decoration.y },
      };
      return;
    }
    if (edge && (canEditExisting || (selected?.type === "edge" && selected.id === edge.id))) {
      onSelectItems([]);
      onSelect({ type: "edge", id: edge.id });
      return;
    }
    if (["station", "intersection", "water", "park", "building"].includes(activeTool)) {
      dragRef.current = { type: "add", x: screen.x, y: screen.y, moved: false };
      return;
    }
    if (activeTool === "marquee" && event.button === 0) {
      marqueeRef.current = { start: screen, current: screen };
      dragRef.current = { type: "marquee", start: screen, current: screen };
      return;
    }
    dragRef.current = { type: "pan", startX: screen.x, startY: screen.y, moved: false };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const screen = pointerPosition(event);
    if (pointersRef.current.has(event.pointerId)) {
      pointersRef.current.set(event.pointerId, screen);
    }
    if (pointersRef.current.size >= 2 && pinchRef.current) {
      const [first, second] = [...pointersRef.current.values()];
      if (!first || !second) return;
      const distance = Math.max(1, Math.hypot(second.x - first.x, second.y - first.y));
      const centerX = (first.x + second.x) / 2;
      const centerY = (first.y + second.y) / 2;
      zoomAround(
        centerX,
        centerY,
        distance / Math.max(1, pinchRef.current.distance),
        centerX - pinchRef.current.centerX,
        centerY - pinchRef.current.centerY,
      );
      pinchRef.current = { distance, centerX, centerY };
      return;
    }
    const world = screenToWorld(screen.x, screen.y);
    const hoverWorldSize = getWorldSize();
    hoverRef.current = {
      x: Math.max(0, Math.min(hoverWorldSize.width, world.x)),
      y: Math.max(0, Math.min(hoverWorldSize.height, world.y)),
    };
    onPointerPosition?.(hoverRef.current);
    const drag = dragRef.current;
    if (!drag) {
      const currentTool = toolRef.current;
      hoverHandleRef.current = null;
      if (currentTool === "select" || currentTool === "marquee") {
        const transform = getTransform();
        const bounds = resolveSelectionBounds(levelRef.current, selectedItemsRef.current);
        if (bounds && selectedItemsRef.current.length > 0) {
          const controlHit = hitSelectionControl(bounds, world, transform.scale);
          if (controlHit?.type === "rotate") {
            hoverHandleRef.current = "rotate";
            event.currentTarget.style.cursor = "grab";
            return;
          }
          if (controlHit?.type === "resize") {
            hoverHandleRef.current = controlHit.handle.id;
            event.currentTarget.style.cursor = cursorForResizeHandle(bounds.angle, controlHit.handle.baseAngle);
            return;
          }
        }
      }
      event.currentTarget.style.cursor =
        currentTool === "select"
          ? hitStation(world) || hitDecoration(world)
            ? "pointer"
            : "grab"
          : "crosshair";
      return;
    }
    if (drag.type === "pan") {
      const dx = screen.x - drag.startX;
      const dy = screen.y - drag.startY;
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
      const view = viewRef.current;
      view.panX += dx;
      view.panY += dy;
      view.targetPanX += dx;
      view.targetPanY += dy;
      drag.startX = screen.x;
      drag.startY = screen.y;
      return;
    }
    if (drag.type === "add") {
      if (Math.abs(screen.x - drag.x) + Math.abs(screen.y - drag.y) > 4) drag.moved = true;
      return;
    }

    if (drag.type === "marquee") {
      drag.current = screen;
      marqueeRef.current = { start: drag.start, current: screen };
      return;
    }

    const worldSize = getWorldSize();
    if (drag.type === "multi") {
      onMoveSelected(drag.items, {
        x: snap(world.x - drag.start.x),
        y: snap(world.y - drag.start.y),
      });
      return;
    }
    if (drag.type === "rotate") {
      const rawDelta = Math.atan2(world.y - drag.center.y, world.x - drag.center.x) - drag.startAngle;
      const snapped = Boolean(event.shiftKey);
      const nextFrameAngle = snapped
        ? Math.round((drag.startFrameAngle + rawDelta) / ROTATE_SNAP_STEP) * ROTATE_SNAP_STEP
        : drag.startFrameAngle + rawDelta;
      const delta = nextFrameAngle - drag.startFrameAngle;
      drag.currentAngle = nextFrameAngle;
      drag.snapped = snapped;
      groupOrientationRef.current = {
        key: getSelectionKey(drag.items),
        angle: nextFrameAngle,
        anchorDecoId: drag.anchorDecoId,
        anchorDecoRotation: drag.startAnchorRotation + delta,
      };
      onRotateSelected(drag.items, delta, drag.center);
      return;
    }
    const position = {
      x: snap(Math.max(1, Math.min(worldSize.width - 1, world.x))),
      y: snap(Math.max(1, Math.min(worldSize.height - 1, world.y))),
    };
    if (drag.type === "canvas-resize") {
      onResizeCanvas(
        Math.max(720, Math.min(5000, Math.round(world.x))),
        Math.max(720, Math.min(5000, Math.round(world.y))),
      );
      return;
    }
    if (drag.type === "station") {
      onMoveStation(drag.id, {
        x: snap(
          Math.max(
            1,
            Math.min(worldSize.width - 1, position.x - drag.offset.x),
          ),
        ),
        y: snap(
          Math.max(
            1,
            Math.min(worldSize.height - 1, position.y - drag.offset.y),
          ),
        ),
      });
    }
    if (drag.type === "edge") onMoveEdgeControl(drag.id, position, drag.index);
    if (drag.type === "decoration") {
      onMoveDecoration(drag.id, {
        x: Math.max(0, Math.min(worldSize.width - 1, position.x - drag.offset.x)),
        y: Math.max(0, Math.min(worldSize.height - 1, position.y - drag.offset.y)),
      });
    }
    if (drag.type === "resize") {
      onResizeSelected(drag.items, drag.bounds, position, drag.handle, Boolean(event.shiftKey));
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const screen = pointerPosition(event);
    pointersRef.current.delete(event.pointerId);
    const world = screenToWorld(screen.x, screen.y);
    const worldSize = getWorldSize();
    const position = {
      x: snap(Math.max(1, Math.min(worldSize.width - 1, world.x))),
      y: snap(Math.max(1, Math.min(worldSize.height - 1, world.y))),
    };
    const drag = suppressGestureRef.current ? null : dragRef.current;
    if (drag?.type === "marquee") {
      const start = screenToWorld(drag.start.x, drag.start.y);
      const end = screenToWorld(drag.current.x, drag.current.y);
      const left = Math.min(start.x, end.x);
      const right = Math.max(start.x, end.x);
      const top = Math.min(start.y, end.y);
      const bottom = Math.max(start.y, end.y);
      const items: EditorItemSelection[] = [
        ...levelRef.current.stations
          .filter((station) => station.position.x >= left && station.position.x <= right && station.position.y >= top && station.position.y <= bottom)
          .map((station) => ({ type: "station" as const, id: station.id })),
        ...(levelRef.current.decorations ?? [])
          .filter((decoration) => {
            const bounds = getDecorationBounds(decoration);
            return bounds.left <= right && bounds.right >= left && bounds.top <= bottom && bounds.bottom >= top;
          })
          .map((decoration) => ({ type: "decoration" as const, id: decoration.id })),
        ...levelRef.current.edges.flatMap((edge) => edge.points.flatMap((point, index) => {
          const radius = 12 / getTransform().scale;
          return index > 0 && index < edge.points.length - 1 && point.x + radius >= left && point.x - radius <= right && point.y + radius >= top && point.y - radius <= bottom
            ? [{ type: "edgePoint" as const, id: edge.id, index }]
            : [];
        })),
      ];
      onSelectItems(items);
      const first = items[0];
      onSelect(first?.type === "station" ? { type: "station", id: first.id } : first?.type === "decoration" ? { type: "decoration", id: first.id } : null);
      marqueeRef.current = null;
    }
    if (drag?.type === "add" && !drag.moved) {
      if (toolRef.current === "station") onAddStation(position, false);
      else if (toolRef.current === "intersection") onAddStation(position, true);
      else if (toolRef.current === "water") onAddDecoration("water", position, decorationShape);
      else if (toolRef.current === "park") onAddDecoration("park", position, decorationShape);
      else if (toolRef.current === "building") onAddDecoration("building", position, decorationShape);
    }
    if (
      drag &&
      ["station", "decoration", "resize", "edge", "multi", "rotate", "canvas-resize"].includes(drag.type)
    ) {
      onEndEdit();
    } else if (drag?.type === "pan" && !drag.moved) {
      onSelectItems([]);
      onSelect(null);
    }
    dragRef.current = null;
    if (drag?.type !== "marquee") marqueeRef.current = null;
    if (pointersRef.current.size === 1) {
      pinchRef.current = null;
    } else if (pointersRef.current.size === 0) {
      pinchRef.current = null;
      suppressGestureRef.current = false;
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const zoom = (factor: number) => {
    const view = viewRef.current;
    view.targetZoom = Math.max(minimumZoom(), Math.min(MAX_ZOOM, view.targetZoom * factor));
    if (view.targetZoom <= minimumZoom() + 0.0001) centerCanvasAtZoom();
    setZoomLabel(Math.round(view.targetZoom * 100));
  };

  return (
    <div className={styles.container} ref={containerRef}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={cancelGesture}
        onLostPointerCapture={(event) => {
          if (pointersRef.current.has(event.pointerId)) cancelGesture();
        }}
        onContextMenu={(event) => event.preventDefault()}
        aria-label="可视化地图编辑画布"
      />
      <div className={styles.zoomControls}>
        <button type="button" onClick={() => zoom(1.15)} aria-label="放大地图">+</button>
        <span>{zoomLabel}%</span>
        <button type="button" onClick={() => zoom(0.87)} aria-label="缩小地图">−</button>
        <button
          type="button"
          onClick={() => {
            const view = viewRef.current;
            view.targetZoom = 1;
            view.targetPanX = 0;
            view.targetPanY = 0;
            setZoomLabel(100);
          }}
          aria-label="重置编辑器视图"
        >
          ⌂
        </button>
      </div>
      <p className={styles.hint}>滚轮缩放 · 空白拖动 · Ctrl+C/V/X 复制粘贴 · Ctrl+Z/Y 撤销重做 · 方向键微调 · [ ] 旋转</p>
    </div>
  );
}
