const ENDLESS_RECORDS_KEY = "xiaolan-endless-records-v1";

export interface EndlessMapRecord {
  mapId: string;
  mapName: string;
  bestDays: number;
  bestRides: number;
  bestScore: number;
  updatedAt: number;
}

export interface EndlessRecords {
  bestDaysOverall: number;
  bestRidesOverall: number;
  totalRuns: number;
  byMap: Record<string, EndlessMapRecord>;
}

const EMPTY_RECORDS: EndlessRecords = {
  bestDaysOverall: 0,
  bestRidesOverall: 0,
  totalRuns: 0,
  byMap: {},
};

function isFiniteNonNegInt(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function parseEndlessRecords(raw: string | null): EndlessRecords {
  if (!raw) return structuredClone(EMPTY_RECORDS);
  try {
    const parsed = JSON.parse(raw) as Partial<EndlessRecords> | null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return structuredClone(EMPTY_RECORDS);
    }
    const byMap: Record<string, EndlessMapRecord> = {};
    if (parsed.byMap && typeof parsed.byMap === "object" && !Array.isArray(parsed.byMap)) {
      for (const [key, entry] of Object.entries(parsed.byMap)) {
        if (
          !entry ||
          typeof entry !== "object" ||
          typeof entry.mapId !== "string" ||
          typeof entry.mapName !== "string" ||
          !isFiniteNonNegInt(entry.bestDays) ||
          !isFiniteNonNegInt(entry.bestRides) ||
          !isFiniteNonNegInt(entry.bestScore)
        ) {
          continue;
        }
        byMap[key] = {
          mapId: entry.mapId,
          mapName: entry.mapName,
          bestDays: entry.bestDays,
          bestRides: entry.bestRides,
          bestScore: entry.bestScore,
          updatedAt: isFiniteNonNegInt(entry.updatedAt) ? entry.updatedAt : 0,
        };
      }
    }
    return {
      bestDaysOverall: isFiniteNonNegInt(parsed.bestDaysOverall) ? parsed.bestDaysOverall : 0,
      bestRidesOverall: isFiniteNonNegInt(parsed.bestRidesOverall) ? parsed.bestRidesOverall : 0,
      totalRuns: isFiniteNonNegInt(parsed.totalRuns) ? parsed.totalRuns : 0,
      byMap,
    };
  } catch {
    return structuredClone(EMPTY_RECORDS);
  }
}

export function loadEndlessRecords(): EndlessRecords {
  try {
    if (typeof localStorage === "undefined") return structuredClone(EMPTY_RECORDS);
    return parseEndlessRecords(localStorage.getItem(ENDLESS_RECORDS_KEY));
  } catch {
    return structuredClone(EMPTY_RECORDS);
  }
}

export function recordEndlessRunResult(input: {
  mapId: string;
  mapName: string;
  daysSurvived: number;
  ridesCompleted: number;
  score: number;
}): EndlessRecords {
  const current = loadEndlessRecords();
  const days = Math.max(0, Math.floor(input.daysSurvived));
  const rides = Math.max(0, Math.floor(input.ridesCompleted));
  const score = Math.max(0, Math.floor(input.score));
  const prev = current.byMap[input.mapId];
  const nextMap: EndlessMapRecord = {
    mapId: input.mapId,
    mapName: input.mapName,
    bestDays: Math.max(prev?.bestDays ?? 0, days),
    bestRides: Math.max(prev?.bestRides ?? 0, rides),
    bestScore: Math.max(prev?.bestScore ?? 0, score),
    updatedAt: Date.now(),
  };
  const next: EndlessRecords = {
    bestDaysOverall: Math.max(current.bestDaysOverall, days),
    bestRidesOverall: Math.max(current.bestRidesOverall, rides),
    totalRuns: current.totalRuns + 1,
    byMap: {
      ...current.byMap,
      [input.mapId]: nextMap,
    },
  };
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(ENDLESS_RECORDS_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore restricted storage errors
  }
  return next;
}
