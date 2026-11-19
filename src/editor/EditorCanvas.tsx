import { useEffect, useRef, useState } from "react";
import { stationGlyphPaths } from "../lib/stationGlyphs";
import { stationGlyph } from "../lib/stationVisuals";
import type { MapTheme } from "../render/MapRenderer";
import type { DecorationConfig, LevelConfig, Point, StationConfig } from "../types/game";
import type { EditorSelection, EditorTool } from "./editorTypes";
import styles from "./EditorCanvas.module.css";
import { decorationOrigin, decorationResizeHandle, hitDecorationShape, resizeDecorationFromHandle } from "./mapEdits";

const MIN_ZOOM = 0.55;
const MAX_ZOOM = 2.8;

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
    water: "rgba(136, 204, 249, 0.55)",
    park: "rgba(154, 209, 174, 0.48)",
    building: "rgba(182, 205, 220, 0.62)",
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
    water: "rgba(37, 112, 177, 0.55)",
    park: "rgba(42, 112, 103, 0.52)",
    building: "rgba(73, 108, 144, 0.56)",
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
  roadStartId: string | null;
  onSelect: (selection: EditorSelection) => void;
  onAddStation: (position: Point) => void;
  onAddRoad: (stationId: string) => void;
  onAddDecoration: (type: DecorationConfig["type"], position: Point) => void;
  onMoveStation: (stationId: string, position: Point) => void;
  onMoveDecoration: (decorationId: string, position: Point) => void;
  onResizeDecoration: (decorationId: string, width: number, height: number, position: Point) => void;
  onMoveEdgeControl: (edgeId: string, position: Point, index: number) => void;
  onBeginEdit: () => void;
  onEndEdit: () => void;
  onPointerPosition?: (position: Point | null) => void;
}

type DragState =
  | { type: "station"; id: string; offset: Point }
  | { type: "decoration"; id: string; offset: Point }
  | { type: "resize"; id: string }
  | { type: "edge"; id: string; index: number }
  | { type: "pan"; startX: number; startY: number; moved: boolean }
  | { type: "add"; x: number; y: number; moved: boolean }
  | null;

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

export function EditorCanvas({
  theme,
  level,
  tool,
  selection,
  roadStartId,
  onSelect,
  onAddStation,
  onAddRoad,
  onAddDecoration,
  onMoveStation,
  onMoveDecoration,
  onResizeDecoration,
  onMoveEdgeControl,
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
  const roadStartRef = useRef(roadStartId);
  const viewBoundsRef = useRef(getContentViewBounds(level));
  const dragRef = useRef<DragState>(null);
  const hoverRef = useRef<Point | null>(null);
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
      MIN_ZOOM,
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

  const selectedDecoration = () => {
    const current = selectionRef.current;
    if (current?.type !== "decoration") return null;
    return levelRef.current.decorations?.find((decoration) => decoration.id === current.id) ?? null;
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
        if (decoration.type === "water") {
          context.translate(
            decoration.x + decoration.width / 2,
            decoration.y + decoration.height / 2,
          );
          context.rotate(decoration.rotation ?? 0);
          context.fillStyle = palette.water;
          context.beginPath();
          context.ellipse(
            0,
            0,
            decoration.width / 2,
            decoration.height / 2,
            0,
            0,
            Math.PI * 2,
          );
          context.fill();
        } else {
          context.translate(decoration.x, decoration.y);
          context.rotate(decoration.rotation ?? 0);
          context.fillStyle = decoration.type === "park" ? palette.park : palette.building;
          roundedRectPath(
            context,
            0,
            0,
            decoration.width,
            decoration.height,
            4,
          );
          context.fill();
        }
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

      for (const decoration of levelRef.current.decorations ?? []) {
        if (
          selectionRef.current?.type === "decoration" &&
          selectionRef.current.id === decoration.id
        ) {
          const x = decoration.type === "water" ? -decoration.width / 2 : 0;
          const y = decoration.type === "water" ? -decoration.height / 2 : 0;
          const width = decoration.width;
          const height = decoration.height;
          context.save();
          const origin = decorationOrigin(decoration);
          context.translate(origin.x, origin.y);
          context.rotate(decoration.rotation ?? 0);
          context.strokeStyle = palette.selected;
          context.lineWidth = 2 / transform.scale;
          context.setLineDash([6 / transform.scale, 4 / transform.scale]);
          context.strokeRect(x, y, width, height);
          context.setLineDash([]);
          context.fillStyle = palette.handle;
          context.strokeStyle = palette.handleStroke;
          context.lineWidth = 2 / transform.scale;
          context.fillRect(x + width - 7, y + height - 7, 14, 14);
          context.strokeRect(x + width - 7, y + height - 7, 14, 14);
          context.restore();
        }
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
          const glyphPath = new Path2D(stationGlyphPaths[stationGlyph(station)]);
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
    if (drag && ["station", "decoration", "resize", "edge"].includes(drag.type)) onEndEdit();
  };

  const cancelGesture = () => {
    finishDragEdit();
    pointersRef.current.clear();
    pinchRef.current = null;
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

    if (activeTool === "station" || activeTool === "water" || activeTool === "park" || activeTool === "building") {
      dragRef.current = { type: "add", x: screen.x, y: screen.y, moved: false };
      return;
    }

    if (activeTool === "road") {
      if (station) onAddRoad(station.id);
      return;
    }

    const transform = getTransform();
    const edgeHandle = selectedEdgeHandles().find((handle) =>
      Math.hypot(world.x - handle.x, world.y - handle.y) * transform.scale <= 14,
    );
    if (edgeHandle) {
      const current = selectionRef.current;
      if (current?.type === "edge") {
        onBeginEdit();
        dragRef.current = { type: "edge", id: current.id, index: edgeHandle.index };
        return;
      }
    }

    const selectedDecorationConfig = selectedDecoration();
    if (selectedDecorationConfig) {
      const { x: handleX, y: handleY } = decorationResizeHandle(selectedDecorationConfig);
      if (
        Math.hypot(world.x - handleX, world.y - handleY) *
          transform.scale <=
        18
      ) {
        onBeginEdit();
        dragRef.current = { type: "resize", id: selectedDecorationConfig.id };
        return;
      }
    }

    if (station) {
      onSelect({ type: "station", id: station.id });
      onBeginEdit();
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
    if (decoration) {
      onSelect({ type: "decoration", id: decoration.id });
      onBeginEdit();
      dragRef.current = {
        type: "decoration",
        id: decoration.id,
        offset: { x: world.x - decoration.x, y: world.y - decoration.y },
      };
      return;
    }
    if (edge) {
      onSelect({ type: "edge", id: edge.id });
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
      event.currentTarget.style.cursor =
        toolRef.current === "select"
          ? hitStation(world)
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

    const worldSize = getWorldSize();
    const position = {
      x: snap(Math.max(1, Math.min(worldSize.width - 1, world.x))),
      y: snap(Math.max(1, Math.min(worldSize.height - 1, world.y))),
    };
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
      const decoration = levelRef.current.decorations?.find((item) => item.id === drag.id);
      if (decoration) {
        const resized = resizeDecorationFromHandle(decoration, position);
        onResizeDecoration(drag.id, resized.width, resized.height, { x: resized.x, y: resized.y });
      }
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
    if (drag?.type === "add" && !drag.moved) {
      if (toolRef.current === "station") onAddStation(position);
      else if (toolRef.current === "water") onAddDecoration("water", position);
      else if (toolRef.current === "park") onAddDecoration("park", position);
      else if (toolRef.current === "building") onAddDecoration("building", position);
    }
    if (
      drag &&
      ["station", "decoration", "resize", "edge"].includes(drag.type)
    ) {
      onEndEdit();
    } else if (drag?.type === "pan" && !drag.moved) {
      onSelect(null);
    }
    dragRef.current = null;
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
    view.targetZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, view.targetZoom * factor));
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
      <p className={styles.hint}>滚轮缩放 · 空白拖动画面 · 右键或中键平移</p>
    </div>
  );
}
