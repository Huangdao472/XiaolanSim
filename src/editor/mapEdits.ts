import type { LevelConfig, Point } from "../types/game";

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
