import type { DecorationConfig, LevelConfig, Point } from "../types/game";

// Rectangles rotate around their top-left; water rotates around its ellipse center.
export function decorationOrigin(decoration: DecorationConfig): Point {
  return decoration.type === "water"
    ? { x: decoration.x + decoration.width / 2, y: decoration.y + decoration.height / 2 }
    : { x: decoration.x, y: decoration.y };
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
  if (decoration.type === "water") {
    return (local.x / (decoration.width / 2)) ** 2 + (local.y / (decoration.height / 2)) ** 2 <= 1;
  }
  return local.x >= 0 && local.x <= decoration.width && local.y >= 0 && local.y <= decoration.height;
}

export function decorationResizeHandle(decoration: DecorationConfig): Point {
  const factor = decoration.type === "water" ? 0.5 : 1;
  return decorationToWorld(decoration, { x: decoration.width * factor, y: decoration.height * factor });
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
