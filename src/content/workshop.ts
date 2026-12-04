import type { LevelConfig } from "../types/game";
import { parseLevelConfig } from "./loadLevel";
import westCoastMap from "./workshop/west-coast-1.json";

export interface WorkshopMap {
  id: string;
  source: "official" | "community";
  creator: { id: string; name: string };
  createdAt?: string;
  updatedAt?: string;
  downloads?: number;
  level: LevelConfig;
}

export const officialWorkshopMaps: WorkshopMap[] = [westCoastMap].map((input) => {
  const level = parseLevelConfig(input);
  return {
    id: level.id,
    source: "official",
    creator: { id: "xiaolan-official", name: "小蓝官方" },
    level,
  };
});

/**
 * Validates structural and road-connectivity readiness before uploading a map to the community.
 * Returns null if ready, or a concise Chinese error message explaining what needs fixing.
 */
export function checkLevelUploadReadiness(level: LevelConfig): string | null {
  let parsed: LevelConfig;
  try {
    parsed = parseLevelConfig(level);
  } catch (error) {
    return error instanceof Error ? error.message : "地图配置不完整，无法上传";
  }

  const operationalStations = parsed.stations.filter((station) => !station.isIntersection);
  if (operationalStations.length < 2) {
    return "至少需要 2 个可运营站点（非路口节点）";
  }
  if (parsed.demandWindows.length < 1) {
    return "至少需要配置 1 个客流时段";
  }

  const adjacency = new Map<string, string[]>();
  for (const station of parsed.stations) {
    adjacency.set(station.id, []);
  }
  for (const edge of parsed.edges) {
    if (edge.from === edge.to) {
      return `道路「${edge.id}」的起点与终点不能相同`;
    }
    adjacency.get(edge.from)?.push(edge.to);
    adjacency.get(edge.to)?.push(edge.from);
  }

  const visited = new Set<string>();
  const queue = [operationalStations[0]!.id];
  visited.add(operationalStations[0]!.id);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of adjacency.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  const disconnected = operationalStations.filter((station) => !visited.has(station.id));
  if (disconnected.length > 0) {
    return `路网未连通，请先用道路连接：${disconnected.slice(0, 3).map((s) => s.name).join("、")}`;
  }
  return null;
}

export interface WorkshopActivity {
  downloads: Record<string, number>;
  favorites: string[];
}
export const WORKSHOP_STORAGE_KEY = "xiaolan-workshop-activity-v1";

export function parseWorkshopActivity(raw: string | null): WorkshopActivity {
  const empty = { downloads: {}, favorites: [] };
  if (!raw) return empty;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return empty;
    const data = parsed as Record<string, unknown>;
    const downloads: Record<string, number> = {};
    if (data.downloads && typeof data.downloads === "object" && !Array.isArray(data.downloads)) {
      for (const [id, value] of Object.entries(data.downloads)) {
        if (Number.isSafeInteger(value) && (value as number) >= 0) {
          Object.defineProperty(downloads, id, { value, enumerable: true, writable: true, configurable: true });
        }
      }
    }
    const favorites = Array.isArray(data.favorites)
      ? [...new Set(data.favorites.filter((id): id is string => typeof id === "string"))]
      : [];
    return { downloads, favorites };
  } catch { return empty; }
}

export function loadWorkshopActivity(): WorkshopActivity {
  try { return parseWorkshopActivity(localStorage.getItem(WORKSHOP_STORAGE_KEY)); }
  catch { return parseWorkshopActivity(null); }
}

export function toggleWorkshopFavorite(activity: WorkshopActivity, id: string): WorkshopActivity {
  return {
    ...activity,
    favorites: activity.favorites.includes(id)
      ? activity.favorites.filter((value) => value !== id)
      : [...activity.favorites, id],
  };
}

export function recordWorkshopDownload(activity: WorkshopActivity, id: string): WorkshopActivity {
  const previous = Object.hasOwn(activity.downloads, id) ? activity.downloads[id]! : 0;
  return { ...activity, downloads: { ...activity.downloads, [id]: Math.min(Number.MAX_SAFE_INTEGER, previous + 1) } };
}

export interface WorkshopPrefs {
  hiddenMapIds: string[];
  blockedCreatorIds: string[];
}

export const WORKSHOP_PREFS_KEY = "xiaolan-workshop-prefs-v1";

export function parseWorkshopPrefs(raw: string | null): WorkshopPrefs {
  const empty: WorkshopPrefs = { hiddenMapIds: [], blockedCreatorIds: [] };
  if (!raw) return empty;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return empty;
    const data = parsed as Record<string, unknown>;
    return {
      hiddenMapIds: Array.isArray(data.hiddenMapIds)
        ? [...new Set(data.hiddenMapIds.filter((id): id is string => typeof id === "string"))]
        : [],
      blockedCreatorIds: Array.isArray(data.blockedCreatorIds)
        ? [...new Set(data.blockedCreatorIds.filter((id): id is string => typeof id === "string"))]
        : [],
    };
  } catch {
    return empty;
  }
}

export function loadWorkshopPrefs(): WorkshopPrefs {
  try {
    return parseWorkshopPrefs(localStorage.getItem(WORKSHOP_PREFS_KEY));
  } catch {
    return parseWorkshopPrefs(null);
  }
}

export function saveWorkshopPrefs(prefs: WorkshopPrefs): void {
  try {
    localStorage.setItem(WORKSHOP_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore restricted localStorage environments.
  }
}

export function hideWorkshopMap(prefs: WorkshopPrefs, mapId: string): WorkshopPrefs {
  if (prefs.hiddenMapIds.includes(mapId)) return prefs;
  return { ...prefs, hiddenMapIds: [...prefs.hiddenMapIds, mapId] };
}

export function blockWorkshopCreator(prefs: WorkshopPrefs, creatorId: string): WorkshopPrefs {
  if (prefs.blockedCreatorIds.includes(creatorId)) return prefs;
  return { ...prefs, blockedCreatorIds: [...prefs.blockedCreatorIds, creatorId] };
}

export function clearWorkshopPrefs(): WorkshopPrefs {
  return { hiddenMapIds: [], blockedCreatorIds: [] };
}
