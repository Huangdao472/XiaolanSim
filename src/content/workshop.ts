import type { LevelConfig } from "../types/game";
import { parseLevelConfig } from "./loadLevel";
import sample1 from "./workshop/west-coast-1.json";
import sample2 from "./workshop/west-coast-2.json";
import sample3 from "./workshop/west-coast-3.json";
import sample4 from "./workshop/west-coast-4.json";
import sample5 from "./workshop/west-coast-5.json";
import sample6 from "./workshop/west-coast-6.json";

// User maps can use this same shape when a publishing service becomes available.
export interface WorkshopMap {
  id: string;
  source: "official" | "community";
  creator: { id: string; name: string };
  sampleSource?: string;
  level: LevelConfig;
}

export const officialWorkshopMaps: WorkshopMap[] = [sample1, sample2, sample3, sample4, sample5, sample6].map((input) => {
  const level = parseLevelConfig(input);
  return {
    id: level.id,
    source: "official",
    creator: { id: "xiaolan-official", name: "小蓝官方" },
    sampleSource: "西海岸校区.json",
    level,
  };
});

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
