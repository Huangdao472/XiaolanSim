import { useEffect, useRef, useState } from "react";
import { stationGlyphPaths } from "../lib/stationGlyphs";
import { stationGlyph } from "../lib/stationVisuals";
import type { DecorationConfig, LevelConfig, Point, StationConfig } from "../types/game";
import type { EditorSelection, EditorTool } from "./editorTypes";
import styles from "./EditorCanvas.module.css";

const WORLD_WIDTH = 1200;
const WORLD_HEIGHT = 720;
const MIN_ZOOM = 0.55;
const MAX_ZOOM = 2.8;

interface EditorCanvasProps {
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
  onResizeDecoration: (decorationId: string, width: number, height: number) => void;
  onMoveEdgeControl: (edgeId: string, position: Point) => void;
  onBeginEdit: () => void;
  onEndEdit: () => void;
  onPointerPosition?: (position: Point | null) => void;
}

type DragState =
  | { type: "station"; id: string }
  | { type: "decoration"; id: string; offset: Point }
  | { type: "resize"; id: string }
  | { type: "edge"; id: string }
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

export function EditorCanvas({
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
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const levelRef = useRef(level);
  const toolRef = useRef(tool);
  const selectionRef = useRef(selection);
  const roadStartRef = useRef(roadStartId);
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

  const getTransform = () => {
    const view = viewRef.current;
    const fit = Math.min(view.width / WORLD_WIDTH, view.height / WORLD_HEIGHT) * 0.9;
    const scale = fit * view.zoom;
    return {
      scale,
      x: (view.width - WORLD_WIDTH * scale) / 2 + view.panX,
      y: (view.height - WORLD_HEIGHT * scale) / 2 + view.panY,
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
    const fit = Math.min(view.width / WORLD_WIDTH, view.height / WORLD_HEIGHT) * 0.9;
    const scale = fit * view.targetZoom;
    view.targetPanX =
      screenX -
      anchor.x * scale -
      (view.width - WORLD_WIDTH * scale) / 2 +
      panDeltaX;
    view.targetPanY =
      screenY -
      anchor.y * scale -
      (view.height - WORLD_HEIGHT * scale) / 2 +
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
          (decoration) =>
            position.x >= decoration.x &&
            position.x <= decoration.x + decoration.width &&
            position.y >= decoration.y &&
            position.y <= decoration.y + decoration.height,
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

  const selectedEdgeHandle = () => {
    const current = selectionRef.current;
    if (current?.type !== "edge") return null;
    return levelRef.current.edges.find((edge) => edge.id === current.id)?.points[1] ?? null;
  };

  const selectedDecoration = () => {
    const current = selectionRef.current;
    if (current?.type !== "decoration") return null;
    return levelRef.current.decorations?.find((decoration) => decoration.id === current.id) ?? null;
  };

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
      background.addColorStop(0, "#e7f2fb");
      background.addColorStop(0.55, "#edf4f8");
      background.addColorStop(1, "#dce9ee");
      context.fillStyle = background;
      context.fillRect(0, 0, view.width, view.height);

      const transform = getTransform();
      context.save();
      context.translate(transform.x, transform.y);
      context.scale(transform.scale, transform.scale);

      context.strokeStyle = "rgba(52, 105, 155, 0.1)";
      context.lineWidth = 1 / transform.scale;
      for (let x = 0; x <= WORLD_WIDTH; x += 40) {
        context.beginPath();
        context.moveTo(x, 0);
        context.lineTo(x, WORLD_HEIGHT);
        context.stroke();
      }
      for (let y = 0; y <= WORLD_HEIGHT; y += 40) {
        context.beginPath();
        context.moveTo(0, y);
        context.lineTo(WORLD_WIDTH, y);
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
          context.fillStyle = "rgba(136, 204, 249, 0.55)";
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
          context.fillStyle =
            decoration.type === "park" ? "rgba(154, 209, 174, 0.48)" : "rgba(182, 205, 220, 0.62)";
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
        context.strokeStyle = selected ? "#0b6ff2" : "#7298b8";
        context.lineWidth = (edge.arterial ? 11 : 8) / transform.scale;
        context.stroke();
        trace();
        context.strokeStyle = "#f5fbff";
        context.lineWidth = (edge.arterial ? 7 : 5) / transform.scale;
        context.stroke();
      }

      for (const edge of levelRef.current.edges) {
        if (edge.points.length < 2) continue;
        context.save();
        context.setLineDash([8 / transform.scale, 7 / transform.scale]);
        context.strokeStyle = "rgba(91, 128, 158, 0.8)";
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
          const x = decoration.x;
          const y = decoration.y;
          const width = decoration.width;
          const height = decoration.height;
          context.save();
          context.strokeStyle = "#0b6ff2";
          context.lineWidth = 2 / transform.scale;
          context.setLineDash([6 / transform.scale, 4 / transform.scale]);
          context.strokeRect(x, y, width, height);
          context.setLineDash([]);
          context.fillStyle = "#ffd04f";
          context.strokeStyle = "#ffffff";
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
          context.strokeStyle = "#ffc84b";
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
        context.fillStyle = "#123b62";
        context.font = `700 ${Math.max(16, 16 * markerUnit)}px "Microsoft YaHei", sans-serif`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(station.shortName, 0, 34 * markerUnit);
        context.restore();
      }

      const edgeHandle = selectedEdgeHandle();
      if (edgeHandle) {
        context.save();
        context.beginPath();
        context.arc(
          edgeHandle.x,
          edgeHandle.y,
          7 / transform.scale,
          0,
          Math.PI * 2,
        );
        context.fillStyle = "#ffd04f";
        context.fill();
        context.strokeStyle = "#0a4b9c";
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
  }, []);

  const pointerPosition = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const screen = pointerPosition(event);
    pointersRef.current.set(event.pointerId, screen);
    event.currentTarget.setPointerCapture(event.pointerId);
    if (pointersRef.current.size === 2) {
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
    const edgeHandle = selectedEdgeHandle();
    if (
      edgeHandle &&
      Math.hypot(
        world.x - edgeHandle.x,
        world.y - edgeHandle.y,
      ) *
        transform.scale <=
        14
    ) {
      const current = selectionRef.current;
      if (current?.type === "edge") {
        onBeginEdit();
        dragRef.current = { type: "edge", id: current.id };
        return;
      }
    }

    const selectedDecorationConfig = selectedDecoration();
    if (selectedDecorationConfig) {
      const handleX = selectedDecorationConfig.x + selectedDecorationConfig.width;
      const handleY = selectedDecorationConfig.y + selectedDecorationConfig.height;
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
      dragRef.current = { type: "station", id: station.id };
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
    hoverRef.current = {
      x: Math.max(0, Math.min(WORLD_WIDTH, world.x)),
      y: Math.max(0, Math.min(WORLD_HEIGHT, world.y)),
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

    const position = {
      x: snap(Math.max(1, Math.min(WORLD_WIDTH - 1, world.x))),
      y: snap(Math.max(1, Math.min(WORLD_HEIGHT - 1, world.y))),
    };
    if (drag.type === "station") onMoveStation(drag.id, position);
    if (drag.type === "edge") onMoveEdgeControl(drag.id, position);
    if (drag.type === "decoration") {
      onMoveDecoration(drag.id, {
        x: Math.max(0, Math.min(WORLD_WIDTH - 1, position.x - drag.offset.x)),
        y: Math.max(0, Math.min(WORLD_HEIGHT - 1, position.y - drag.offset.y)),
      });
    }
    if (drag.type === "resize") {
      const decoration = levelRef.current.decorations?.find((item) => item.id === drag.id);
      if (decoration) {
        onResizeDecoration(
          drag.id,
          Math.max(1, snap(position.x - decoration.x)),
          Math.max(1, snap(position.y - decoration.y)),
        );
      }
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const screen = pointerPosition(event);
    pointersRef.current.delete(event.pointerId);
    const world = screenToWorld(screen.x, screen.y);
    const position = {
      x: snap(Math.max(1, Math.min(WORLD_WIDTH - 1, world.x))),
      y: snap(Math.max(1, Math.min(WORLD_HEIGHT - 1, world.y))),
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
        onPointerCancel={() => {
          pointersRef.current.clear();
          pinchRef.current = null;
          suppressGestureRef.current = false;
          dragRef.current = null;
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
