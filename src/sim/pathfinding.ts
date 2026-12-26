import type { EdgeConfig, LevelConfig, PathResult, Point, TimedRouteSegment } from "../types/game";

export function isPeakMinute(gameMinute: number) {
  const minuteOfDay = ((gameMinute % 1440) + 1440) % 1440;
  return (
    (minuteOfDay >= 450 && minuteOfDay <= 510) ||
    (minuteOfDay >= 690 && minuteOfDay <= 810) ||
    (minuteOfDay >= 1050 && minuteOfDay <= 1170)
  );
}

function orientedPoints(edge: EdgeConfig, from: string): Point[] {
  // Route geometry belongs to the caller, never to the shared map configuration.
  const points = edge.points.map((point) => ({ ...point }));
  return edge.from === from ? points : points.reverse();
}

export function pathTravelMinutes(edge: EdgeConfig, gameMinute: number) {
  return edge.minutes * (isPeakMinute(gameMinute) ? edge.peakCongestion : 1);
}

export function findShortestPath(
  level: LevelConfig,
  fromId: string,
  toId: string,
  gameMinute: number,
): PathResult | null {
  if (fromId === toId) {
    const station = level.stations.find((item) => item.id === fromId);
    return station && !station.isIntersection
      ? {
          stationIds: [fromId],
          edgeIds: [],
          points: [{ ...station.position }],
          segments: [],
          minutes: 0,
        }
      : null;
  }

  const ids = level.stations.map((station) => station.id);
  if (!ids.includes(fromId) || !ids.includes(toId) || level.stations.find((station) => station.id === fromId)?.isIntersection || level.stations.find((station) => station.id === toId)?.isIntersection) return null;

  const distances = new Map<string, number>(ids.map((id) => [id, Number.POSITIVE_INFINITY]));
  const previous = new Map<string, { stationId: string; edgeId: string }>();
  const unvisited = new Set(ids);
  distances.set(fromId, 0);

  while (unvisited.size > 0) {
    let current: string | null = null;
    let currentDistance = Number.POSITIVE_INFINITY;
    for (const id of unvisited) {
      const distance = distances.get(id) ?? Number.POSITIVE_INFINITY;
      if (distance < currentDistance) {
        current = id;
        currentDistance = distance;
      }
    }
    if (current === null || currentDistance === Number.POSITIVE_INFINITY) break;
    if (current === toId) break;
    unvisited.delete(current);

    for (const edge of level.edges) {
      const neighbor = edge.from === current ? edge.to : edge.to === current ? edge.from : null;
      if (neighbor === null) continue;
      if (!unvisited.has(neighbor)) continue;
      const nextDistance = currentDistance + pathTravelMinutes(edge, gameMinute);
      if (nextDistance < (distances.get(neighbor) ?? Number.POSITIVE_INFINITY)) {
        distances.set(neighbor, nextDistance);
        previous.set(neighbor, { stationId: current, edgeId: edge.id });
      }
    }
  }

  if (!Number.isFinite(distances.get(toId) ?? Number.POSITIVE_INFINITY)) return null;

  const stationIds = [toId];
  const edgeIds: string[] = [];
  let cursor = toId;
  while (cursor !== fromId) {
    const step = previous.get(cursor);
    if (!step) return null;
    edgeIds.unshift(step.edgeId);
    stationIds.unshift(step.stationId);
    cursor = step.stationId;
  }

  const points: Point[] = [];
  const segments: TimedRouteSegment[] = [];
  for (let index = 0; index < edgeIds.length; index += 1) {
    const edgeId = edgeIds[index];
    const stationId = stationIds[index];
    if (!edgeId || !stationId) continue;
    const edge = level.edges.find((item) => item.id === edgeId);
    if (!edge) return null;
    const segment = orientedPoints(edge, stationId);
    segments.push({ points: segment, minutes: pathTravelMinutes(edge, gameMinute), arterial: edge.arterial });
    const previousPoint = points[points.length - 1];
    const firstPoint = segment[0];
    const sharesEndpoint = previousPoint && firstPoint &&
      previousPoint.x === firstPoint.x && previousPoint.y === firstPoint.y;
    points.push(...(sharesEndpoint ? segment.slice(1) : segment));
  }

  return {
    stationIds,
    edgeIds,
    points,
    segments,
    minutes: distances.get(toId) ?? 0,
  };
}

export function scaleTimedRouteSegments(segments: TimedRouteSegment[], scale: number): TimedRouteSegment[] {
  return segments.map((segment) => ({
    points: segment.points,
    minutes: segment.minutes * scale,
    arterial: segment.arterial,
  }));
}

export function pointAlongTimedPath(segments: TimedRouteSegment[], elapsedMinutes: number): Point | null {
  if (segments.length === 0) return null;
  let remaining = Math.max(0, elapsedMinutes);
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (!segment) continue;
    if (remaining <= segment.minutes || index === segments.length - 1) {
      const progress = segment.minutes <= 0 ? 1 : remaining / segment.minutes;
      return pointAlongPath(segment.points, progress);
    }
    remaining -= segment.minutes;
  }
  return segments[segments.length - 1]?.points.at(-1) ?? null;
}

export function pointAlongTimedPathRightOffset(
  segments: TimedRouteSegment[],
  elapsedMinutes: number,
  offset: number | ((segment: TimedRouteSegment) => number),
): Point | null {
  if (segments.length === 0) return null;
  let remaining = Math.max(0, elapsedMinutes);
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (!segment) continue;
    if (remaining <= segment.minutes || index === segments.length - 1) {
      const progress = segment.minutes <= 0 ? 1 : remaining / segment.minutes;
      const laneOffset = typeof offset === "function" ? offset(segment) : offset;
      return pointAlongPathRightOffset(segment.points, progress, laneOffset);
    }
    remaining -= segment.minutes;
  }
  return segments[segments.length - 1]?.points.at(-1) ?? null;
}

export function pointAlongPath(points: Point[], progress: number): Point {
  if (points.length === 0) return { x: 0.5, y: 0.5 };
  if (points.length === 1) return points[0] ?? { x: 0.5, y: 0.5 };
  const clamped = Math.max(0, Math.min(1, progress));
  if (clamped === 0) return points[0] ?? { x: 0.5, y: 0.5 };
  if (clamped === 1) return points[points.length - 1] ?? { x: 0.5, y: 0.5 };
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previousPoint = points[index - 1];
    const currentPoint = points[index];
    if (!previousPoint || !currentPoint) continue;
    total += Math.hypot(currentPoint.x - previousPoint.x, currentPoint.y - previousPoint.y);
  }
  let targetLength = total * clamped;
  for (let index = 1; index < points.length; index += 1) {
    const previousPoint = points[index - 1];
    const currentPoint = points[index];
    if (!previousPoint || !currentPoint) continue;
    const segmentLength = Math.hypot(currentPoint.x - previousPoint.x, currentPoint.y - previousPoint.y);
    if (targetLength <= segmentLength || index === points.length - 1) {
      const local = segmentLength === 0 ? 0 : targetLength / segmentLength;
      return {
        x: previousPoint.x + (currentPoint.x - previousPoint.x) * local,
        y: previousPoint.y + (currentPoint.y - previousPoint.y) * local,
      };
    }
    targetLength -= segmentLength;
  }
  return points[points.length - 1] ?? { x: 0.5, y: 0.5 };
}

export function pointAlongPathRightOffset(points: Point[], progress: number, offset: number): Point {
  if (points.length < 2 || offset === 0) return pointAlongPath(points, progress);
  const clamped = Math.max(0, Math.min(1, progress));
  let totalLength = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (previous && current) totalLength += Math.hypot(current.x - previous.x, current.y - previous.y);
  }
  if (totalLength === 0) return points[0] ?? { x: 0.5, y: 0.5 };
  const targetLength = totalLength * clamped;
  let traversed = 0;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (!previous || !current) continue;
    const length = Math.hypot(current.x - previous.x, current.y - previous.y);
    if (length === 0) continue;
    if (targetLength <= traversed + length || index === points.length - 1 || traversed + length >= totalLength) {
      const local = Math.max(0, Math.min(1, (targetLength - traversed) / length));
      const x = previous.x + (current.x - previous.x) * local;
      const y = previous.y + (current.y - previous.y) * local;
      const directionX = (current.x - previous.x) / length;
      const directionY = (current.y - previous.y) / length;
      return { x: x - directionY * offset, y: y + directionX * offset };
    }
    traversed += length;
  }
  return pointAlongPath(points, clamped);
}
