const PROGRESS_KEY = "xiaolan-campaign-progress-v2";

export interface CampaignProgress {
  unlocked: number;
  stars: Record<number, number>;
}

const fallback: CampaignProgress = { unlocked: 1, stars: {} };

export function loadCampaignProgress(): CampaignProgress {
  try {
    const raw = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? "null") as Partial<CampaignProgress> | null;
    const unlocked = Number(raw?.unlocked ?? 1);
    const stars = raw?.stars && typeof raw.stars === "object" ? raw.stars : {};
    return {
      unlocked: Math.max(1, Math.min(6, Math.floor(unlocked))),
      stars,
    };
  } catch {
    return fallback;
  }
}

export function saveCampaignProgress(progress: CampaignProgress) {
  localStorage.setItem(PROGRESS_KEY, JSON.stringify(progress));
}
