import type { DecorationConfig, LevelConfig, Point } from "../types/game";
import type { EditorItemSelection } from "./editorTypes";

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

export function resizeSelectedItems(level: LevelConfig, items: EditorItemSelection[], start: { left: number; top: number; right: number; bottom: number }, handle: Point): LevelConfig {
  const width = Math.max(1, start.right - start.left);
  const height = Math.max(1, start.bottom - start.top);
  const scaleX = Math.max(0.02, (handle.x - start.left) / width);
  const scaleY = Math.max(0.02, (handle.y - start.top) / height);
  const stationIds = new Set(items.filter((item) => item.type === "station").map((item) => item.id));
  const decorationIds = new Set(items.filter((item) => item.type === "decoration").map((item) => item.id));
  const edgePoints = new Set(items.filter((item) => item.type === "edgePoint").map((item) => `${item.id}:${item.index}`));
  const scalePoint = (point: Point) => ({ x: start.left + (point.x - start.left) * scaleX, y: start.top + (point.y - start.top) * scaleY });
  const stations = level.stations.map((station) => stationIds.has(station.id) ? { ...station, position: scalePoint(station.position) } : station);
  const movedStations = new Map(stations.filter((station) => stationIds.has(station.id)).map((station) => [station.id, station.position]));
  return {
    ...level,
    stations,
    decorations: (level.decorations ?? []).map((decoration) => {
      if (!decorationIds.has(decoration.id)) return decoration;
      const center = scalePoint(decorationVisualCenter(decoration));
      const nextWidth = Math.max(1, decoration.width * scaleX);
      const nextHeight = Math.max(1, decoration.height * scaleY);
      return { ...decoration, x: center.x - nextWidth / 2, y: center.y - nextHeight / 2, width: nextWidth, height: nextHeight, rotationOrigin: "center" };
    }),
    edges: level.edges.map((edge) => ({
      ...edge,
      points: edge.points.map((point, index) => {
        if ((edge.from && movedStations.has(edge.from) && index === 0) || (edge.to && movedStations.has(edge.to) && index === edge.points.length - 1) || edgePoints.has(`${edge.id}:${index}`)) return scalePoint(point);
        return point;
      }),
    })),
  };
}
