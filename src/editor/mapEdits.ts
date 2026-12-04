import type { DecorationConfig, LevelConfig, Point } from "../types/game";
import type { EditorItemSelection } from "./editorTypes";

export type ResizeHandleId = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export interface SelectionBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
  center: Point;
  width: number;
  height: number;
  angle: number;
}

export interface ResizeStartBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
  center?: Point;
  width?: number;
  height?: number;
  angle?: number;
}

const QUARTER_TURN = Math.PI / 2;
const FULL_TURN = Math.PI * 2;

function positiveModulo(value: number, divisor: number) {
  return ((value % divisor) + divisor) % divisor;
}

function anglesCloseModulo(a: number, b: number, period: number, epsilon = 1e-3) {
  const diff = positiveModulo(a - b, period);
  return Math.min(diff, period - diff) <= epsilon;
}

function normalizeToPrincipalQuarter(angle: number) {
  let normalized = positiveModulo(angle, QUARTER_TURN);
  if (normalized > QUARTER_TURN / 2) normalized -= QUARTER_TURN;
  return Math.abs(normalized) < 1e-6 ? 0 : normalized;
}

export function selectionFrameToWorld(
  frame: Pick<SelectionBounds, "center" | "angle">,
  local: Point,
): Point {
  const cos = Math.cos(frame.angle);
  const sin = Math.sin(frame.angle);
  return {
    x: frame.center.x + local.x * cos - local.y * sin,
    y: frame.center.y + local.x * sin + local.y * cos,
  };
}

export function selectionFrameToLocal(
  frame: Pick<SelectionBounds, "center" | "angle">,
  world: Point,
): Point {
  const cos = Math.cos(frame.angle);
  const sin = Math.sin(frame.angle);
  const dx = world.x - frame.center.x;
  const dy = world.y - frame.center.y;
  return {
    x: dx * cos + dy * sin,
    y: -dx * sin + dy * cos,
  };
}

export function inferSelectionAngle(level: LevelConfig, items: EditorItemSelection[]): number {
  if (!items.length) return 0;
  if (items.length === 1 && items[0]!.type === "decoration") {
    const decoration = level.decorations?.find((candidate) => candidate.id === items[0]!.id);
    return decoration?.rotation ?? 0;
  }
  if (!items.every((item) => item.type === "decoration")) return 0;
  const decorations = items
    .map((item) => level.decorations?.find((candidate) => candidate.id === item.id))
    .filter((item): item is DecorationConfig => Boolean(item));
  if (!decorations.length) return 0;
  const firstAngle = decorations[0]!.rotation ?? 0;
  if (decorations.every((decoration) => anglesCloseModulo(decoration.rotation ?? 0, firstAngle, FULL_TURN))) {
    return firstAngle;
  }
  if (decorations.every((decoration) => anglesCloseModulo(decoration.rotation ?? 0, firstAngle, QUARTER_TURN))) {
    return normalizeToPrincipalQuarter(firstAngle);
  }
  return 0;
}

export function getOrientedSelectionBounds(
  level: LevelConfig,
  items: EditorItemSelection[],
  explicitAngle?: number,
): SelectionBounds | null {
  if (!items.length) return null;
  const angle = explicitAngle ?? inferSelectionAngle(level, items);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let minU = Number.POSITIVE_INFINITY;
  let maxU = Number.NEGATIVE_INFINITY;
  let minV = Number.POSITIVE_INFINITY;
  let maxV = Number.NEGATIVE_INFINITY;

  const includePoint = (point: Point, radius = 0) => {
    const u = point.x * cos + point.y * sin;
    const v = -point.x * sin + point.y * cos;
    if (u - radius < minU) minU = u - radius;
    if (u + radius > maxU) maxU = u + radius;
    if (v - radius < minV) minV = v - radius;
    if (v + radius > maxV) maxV = v + radius;
  };

  for (const item of items) {
    if (item.type === "station") {
      const station = level.stations.find((candidate) => candidate.id === item.id);
      if (station) includePoint(station.position, 30);
    } else if (item.type === "decoration") {
      const decoration = level.decorations?.find((candidate) => candidate.id === item.id);
      if (!decoration) continue;
      const centered = decoration.type === "water" || decoration.rotationOrigin === "center";
      const left = centered ? -decoration.width / 2 : 0;
      const top = centered ? -decoration.height / 2 : 0;
      includePoint(decorationToWorld(decoration, { x: left, y: top }));
      includePoint(decorationToWorld(decoration, { x: left + decoration.width, y: top }));
      includePoint(decorationToWorld(decoration, { x: left + decoration.width, y: top + decoration.height }));
      includePoint(decorationToWorld(decoration, { x: left, y: top + decoration.height }));
    } else {
      const edge = level.edges.find((candidate) => candidate.id === item.id);
      const point = edge?.points[item.index];
      if (point) includePoint(point, 8);
    }
  }

  if (!Number.isFinite(minU) || !Number.isFinite(minV)) return null;
  const width = Math.max(1, maxU - minU);
  const height = Math.max(1, maxV - minV);
  const centerU = (minU + maxU) / 2;
  const centerV = (minV + maxV) / 2;
  const center: Point = {
    x: centerU * cos - centerV * sin,
    y: centerU * sin + centerV * cos,
  };
  const corners = [
    selectionFrameToWorld({ center, angle }, { x: -width / 2, y: -height / 2 }),
    selectionFrameToWorld({ center, angle }, { x: width / 2, y: -height / 2 }),
    selectionFrameToWorld({ center, angle }, { x: width / 2, y: height / 2 }),
    selectionFrameToWorld({ center, angle }, { x: -width / 2, y: height / 2 }),
  ];
  return {
    left: Math.min(...corners.map((point) => point.x)),
    right: Math.max(...corners.map((point) => point.x)),
    top: Math.min(...corners.map((point) => point.y)),
    bottom: Math.max(...corners.map((point) => point.y)),
    center,
    width,
    height,
    angle,
  };
}

const RESIZE_HANDLE_SIGNS: Record<ResizeHandleId, { hx: -1 | 0 | 1; hy: -1 | 0 | 1 }> = {
  nw: { hx: -1, hy: -1 },
  n: { hx: 0, hy: -1 },
  ne: { hx: 1, hy: -1 },
  e: { hx: 1, hy: 0 },
  se: { hx: 1, hy: 1 },
  s: { hx: 0, hy: 1 },
  sw: { hx: -1, hy: 1 },
  w: { hx: -1, hy: 0 },
};

export function decorationOrigin(decoration: DecorationConfig): Point {
  return decoration.type === "water" || decoration.rotationOrigin === "center"
    ? { x: decoration.x + decoration.width / 2, y: decoration.y + decoration.height / 2 }
    : { x: decoration.x, y: decoration.y };
}

export function decorationVisualCenter(decoration: DecorationConfig): Point {
  return decorationToWorld(
    decoration,
    decoration.type === "water" || decoration.rotationOrigin === "center"
      ? { x: 0, y: 0 }
      : { x: decoration.width / 2, y: decoration.height / 2 },
  );
}

export function decorationToWorld(decoration: DecorationConfig, point: Point): Point {
  const origin = decorationOrigin(decoration);
  const angle = decoration.rotation ?? 0;
  return {
    x: origin.x + point.x * Math.cos(angle) - point.y * Math.sin(angle),
    y: origin.y + point.x * Math.sin(angle) + point.y * Math.cos(angle),
  };
}

export function decorationToLocal(decoration: DecorationConfig, point: Point): Point {
  const origin = decorationOrigin(decoration);
  const angle = decoration.rotation ?? 0;
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  return { x: dx * Math.cos(angle) + dy * Math.sin(angle), y: -dx * Math.sin(angle) + dy * Math.cos(angle) };
}

export function hitDecorationShape(decoration: DecorationConfig, point: Point): boolean {
  const local = decorationToLocal(decoration, point);
  const centered = decoration.type === "water" || decoration.rotationOrigin === "center";
  const x = local.x + (centered ? decoration.width / 2 : 0);
  const y = local.y + (centered ? decoration.height / 2 : 0);
  const shape = decoration.shape ?? (decoration.type === "water" ? "ellipse" : "rectangle");
  if (shape === "ellipse") {
    return ((x - decoration.width / 2) / (decoration.width / 2)) ** 2 + ((y - decoration.height / 2) / (decoration.height / 2)) ** 2 <= 1;
  }
  if (shape === "triangle") {
    return y >= 0 && y <= decoration.height && Math.abs(x - decoration.width / 2) <= (y * decoration.width) / (2 * decoration.height);
  }
  return x >= 0 && x <= decoration.width && y >= 0 && y <= decoration.height;
}

export function decorationResizeHandle(decoration: DecorationConfig): Point {
  const centered = decoration.type === "water" || decoration.rotationOrigin === "center";
  return decorationToWorld(decoration, { x: centered ? decoration.width / 2 : decoration.width, y: centered ? decoration.height / 2 : decoration.height });
}

export function resizeDecorationFromHandle(decoration: DecorationConfig, point: Point) {
  const local = decorationToLocal(decoration, point);
  const water = decoration.type === "water";
  const width = Math.max(1, Math.round((local.x + (water ? decoration.width / 2 : 0)) * 100) / 100);
  const height = Math.max(1, Math.round((local.y + (water ? decoration.height / 2 : 0)) * 100) / 100);
  if (!water) return { x: decoration.x, y: decoration.y, width, height };
  const center = decorationToWorld(decoration, {
    x: (width - decoration.width) / 2,
    y: (height - decoration.height) / 2,
  });
  return { x: center.x - width / 2, y: center.y - height / 2, width, height };
}

export function moveEdgeControlPoint(level: LevelConfig, id: string, position: Point, index = 1): LevelConfig {
  return {
    ...level,
    edges: level.edges.map((edge) => {
      if (edge.id !== id) return edge;
      if (edge.points.length === 2) return { ...edge, points: [edge.points[0]!, { ...position }, edge.points[1]!] };
      if (index <= 0 || index >= edge.points.length - 1) return edge;
      return { ...edge, points: edge.points.map((point, i) => i === index ? { ...position } : point) };
    }),
  };
}

export function insertEdgeControlPoint(level: LevelConfig, id: string, position: Point): LevelConfig {
  return {
    ...level,
    edges: level.edges.map((edge) => {
      if (edge.id !== id) return edge;
      let bestIndex = 1;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (let index = 1; index < edge.points.length; index += 1) {
        const start = edge.points[index - 1];
        const end = edge.points[index];
        if (!start || !end) continue;
        const dx = end.x - start.x;
        const dy = end.y - start.y;
        const lengthSquared = dx * dx + dy * dy || 1;
        const fraction = Math.max(0, Math.min(1, ((position.x - start.x) * dx + (position.y - start.y) * dy) / lengthSquared));
        const distance = Math.hypot(position.x - start.x - fraction * dx, position.y - start.y - fraction * dy);
        if (distance < bestDistance) {
          bestDistance = distance;
          bestIndex = index;
        }
      }
      const points = [...edge.points];
      points.splice(bestIndex, 0, { ...position });
      return { ...edge, points };
    }),
  };
}

export function deleteEdgeControlPoint(level: LevelConfig, id: string, index: number): LevelConfig {
  return {
    ...level,
    edges: level.edges.map((edge) => {
      if (edge.id !== id || index <= 0 || index >= edge.points.length - 1 || edge.points.length <= 2) return edge;
      return { ...edge, points: edge.points.filter((_, pointIndex) => pointIndex !== index) };
    }),
  };
}

export function moveStationWithRoads(level: LevelConfig, id: string, position: Point): LevelConfig {
  return {
    ...level,
    stations: level.stations.map((station) =>
      station.id === id ? { ...station, position: { ...position } } : station,
    ),
    edges: level.edges.map((edge) => ({
      ...edge,
      points: edge.points.map((point, index) => {
        if (edge.from === id && index === 0) return { ...position };
        if (edge.to === id && index === edge.points.length - 1) return { ...position };
        return point;
      }),
    })),
  };
}

export function moveSelectedItems(
  level: LevelConfig,
  items: EditorItemSelection[],
  delta: Point,
): LevelConfig {
  const stationIds = new Set(items.filter((item) => item.type === "station").map((item) => item.id));
  const decorationIds = new Set(items.filter((item) => item.type === "decoration").map((item) => item.id));
  const selectedEdgePoints = new Set(items.filter((item) => item.type === "edgePoint").map((item) => `${item.id}:${item.index}`));
  const movePoint = (point: Point) => ({ x: point.x + delta.x, y: point.y + delta.y });
  return {
    ...level,
    stations: level.stations.map((station) =>
      stationIds.has(station.id) ? { ...station, position: movePoint(station.position) } : station,
    ),
    decorations: (level.decorations ?? []).map((decoration) =>
      decorationIds.has(decoration.id)
        ? { ...decoration, x: decoration.x + delta.x, y: decoration.y + delta.y }
        : decoration,
    ),
    edges: level.edges.map((edge) => ({
      ...edge,
      points: edge.points.map((point, index) =>
        ((edge.from && stationIds.has(edge.from) && index === 0) ||
          (edge.to && stationIds.has(edge.to) && index === edge.points.length - 1) ||
          selectedEdgePoints.has(`${edge.id}:${index}`))
          ? movePoint(point)
          : point,
      ),
    })),
  };
}

export function rotateSelectedItems(level: LevelConfig, items: EditorItemSelection[], angle: number, pivot?: Point): LevelConfig {
  const stationIds = new Set(items.filter((item) => item.type === "station").map((item) => item.id));
  const decorationIds = new Set(items.filter((item) => item.type === "decoration").map((item) => item.id));
  const selectedEdgePoints = new Set(items.filter((item) => item.type === "edgePoint").map((item) => `${item.id}:${item.index}`));
  const points: Point[] = [
    ...level.stations.filter((station) => stationIds.has(station.id)).map((station) => station.position),
    ...(level.decorations ?? []).filter((decoration) => decorationIds.has(decoration.id)).map(decorationVisualCenter),
    ...level.edges.flatMap((edge) => edge.points.filter((_, index) => selectedEdgePoints.has(`${edge.id}:${index}`))),
  ];
  if (!points.length) return level;
  const center = pivot ?? {
    x: (Math.min(...points.map((point) => point.x)) + Math.max(...points.map((point) => point.x))) / 2,
    y: (Math.min(...points.map((point) => point.y)) + Math.max(...points.map((point) => point.y))) / 2,
  };
  const rotate = (point: Point): Point => {
    const dx = point.x - center.x;
    const dy = point.y - center.y;
    return { x: center.x + dx * Math.cos(angle) - dy * Math.sin(angle), y: center.y + dx * Math.sin(angle) + dy * Math.cos(angle) };
  };
  const rotatedStations = new Map(level.stations.filter((station) => stationIds.has(station.id)).map((station) => [station.id, rotate(station.position)]));
  return {
    ...level,
    stations: level.stations.map((station) => {
      const position = rotatedStations.get(station.id);
      return position ? { ...station, position } : station;
    }),
    decorations: (level.decorations ?? []).map((decoration) => {
      if (!decorationIds.has(decoration.id)) return decoration;
      const newCenter = rotate(decorationVisualCenter(decoration));
      return { ...decoration, x: newCenter.x - decoration.width / 2, y: newCenter.y - decoration.height / 2, rotation: (decoration.rotation ?? 0) + angle, rotationOrigin: "center" };
    }),
    edges: level.edges.map((edge) => ({
      ...edge,
      points: edge.points.map((point, index) => {
        if ((edge.from && rotatedStations.has(edge.from) && index === 0) || (edge.to && rotatedStations.has(edge.to) && index === edge.points.length - 1) || selectedEdgePoints.has(`${edge.id}:${index}`)) return rotate(point);
        return point;
      }),
    })),
  };
}

export function resizeSelectedItems(
  level: LevelConfig,
  items: EditorItemSelection[],
  start: ResizeStartBounds,
  handle: Point,
  handleId: ResizeHandleId = "se",
  preserveAspect = false,
): LevelConfig {
  const angle = start.angle ?? 0;
  const width = Math.max(1, start.width ?? start.right - start.left);
  const height = Math.max(1, start.height ?? start.bottom - start.top);
  const center = start.center ?? {
    x: (start.left + start.right) / 2,
    y: (start.top + start.bottom) / 2,
  };
  const frame = { center, angle };
  const { hx, hy } = RESIZE_HANDLE_SIGNS[handleId];
  const anchorLocal: Point = {
    x: -hx * (width / 2),
    y: -hy * (height / 2),
  };
  const localHandle = selectionFrameToLocal(frame, handle);
  let scaleX = hx === 0 ? 1 : Math.max(0.02, (hx * (localHandle.x - anchorLocal.x)) / width);
  let scaleY = hy === 0 ? 1 : Math.max(0.02, (hy * (localHandle.y - anchorLocal.y)) / height);
  if (preserveAspect && hx !== 0 && hy !== 0) {
    const uniform = Math.max(0.02, Math.max(scaleX, scaleY));
    scaleX = uniform;
    scaleY = uniform;
  }
  const stationIds = new Set(items.filter((item) => item.type === "station").map((item) => item.id));
  const decorationIds = new Set(items.filter((item) => item.type === "decoration").map((item) => item.id));
  const edgePoints = new Set(items.filter((item) => item.type === "edgePoint").map((item) => `${item.id}:${item.index}`));
  const scalePoint = (point: Point) => {
    const local = selectionFrameToLocal(frame, point);
    return selectionFrameToWorld(frame, {
      x: anchorLocal.x + (local.x - anchorLocal.x) * scaleX,
      y: anchorLocal.y + (local.y - anchorLocal.y) * scaleY,
    });
  };
  const stations = level.stations.map((station) =>
    stationIds.has(station.id) ? { ...station, position: scalePoint(station.position) } : station,
  );
  const movedStations = new Map(
    stations.filter((station) => stationIds.has(station.id)).map((station) => [station.id, station.position]),
  );
  return {
    ...level,
    stations,
    decorations: (level.decorations ?? []).map((decoration) => {
      if (!decorationIds.has(decoration.id)) return decoration;
      const nextCenter = scalePoint(decorationVisualCenter(decoration));
      const relativeAngle = (decoration.rotation ?? 0) - angle;
      const cosRel = Math.cos(relativeAngle);
      const sinRel = Math.sin(relativeAngle);
      const widthFactor = Math.hypot(scaleX * cosRel, scaleY * sinRel);
      const heightFactor = Math.hypot(scaleX * sinRel, scaleY * cosRel);
      const nextWidth = Math.max(1, Math.round(decoration.width * widthFactor * 100) / 100);
      const nextHeight = Math.max(1, Math.round(decoration.height * heightFactor * 100) / 100);
      return {
        ...decoration,
        x: nextCenter.x - nextWidth / 2,
        y: nextCenter.y - nextHeight / 2,
        width: nextWidth,
        height: nextHeight,
        rotationOrigin: "center",
      };
    }),
    edges: level.edges.map((edge) => ({
      ...edge,
      points: edge.points.map((point, index) => {
        if (
          (edge.from && movedStations.has(edge.from) && index === 0) ||
          (edge.to && movedStations.has(edge.to) && index === edge.points.length - 1) ||
          edgePoints.has(`${edge.id}:${index}`)
        ) {
          return scalePoint(point);
        }
        return point;
      }),
    })),
  };
}
