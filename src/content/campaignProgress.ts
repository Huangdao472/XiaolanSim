import { MAX_UNLOCKED_LEVELS } from "./campaign";

const PROGRESS_KEY = "xiaolan-campaign-progress-v2";

export interface CampaignProgress {
  unlocked: number;
  stars: Record<number, number>;
}

function normalizeProgress(value: unknown): CampaignProgress {
  const raw = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const unlocked = typeof raw.unlocked === "number" && Number.isFinite(raw.unlocked)
    ? Math.max(1, Math.min(MAX_UNLOCKED_LEVELS, Math.floor(raw.unlocked))) : 1;
  const stars: Record<number, number> = {};
  if (raw.stars && typeof raw.stars === "object" && !Array.isArray(raw.stars)) {
    for (const [key, value] of Object.entries(raw.stars)) {
      const index = Number(key);
      if (String(index) === key && Number.isInteger(index) && index >= 1 && index <= MAX_UNLOCKED_LEVELS &&
        typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 5) {
        stars[index] = value;
      }
    }
  }
  return { unlocked, stars };
}

export function loadCampaignProgress(): CampaignProgress {
  try {
    return normalizeProgress(JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null"));
  } catch {
    return { unlocked: 1, stars: {} };
  }
}

export function saveCampaignProgress(progress: CampaignProgress) {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(normalizeProgress(progress)));
    return true;
  } catch {
    return false;
  }
}
