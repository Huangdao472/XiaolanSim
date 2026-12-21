export type LastPlayAction =
  | { mode: "campaign"; levelIndex: number }
  | { mode: "workshop"; mapName?: string }
  | { mode: "editor"; mapName?: string }
  | { mode: "infinite" };

const STORAGE_KEY = "xiaolan-last-action-v1";
const TUTORIAL_PLAYED_KEY = "xiaolan-tutorial-played-v1";

export function hasPlayedTutorial(): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    return localStorage.getItem(TUTORIAL_PLAYED_KEY) === "1";
  } catch {
    return false;
  }
}

export function markTutorialPlayed(): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(TUTORIAL_PLAYED_KEY, "1");
  } catch {
    // Ignore private-mode storage errors
  }
}

/** 清除游玩进度、局内存档、上次操作与教学标记并关闭调试，随后刷新页面进入全新首玩状态。 */
export function resetFreshPlayTest(): void {
  try {
    if (typeof localStorage !== "undefined") {
      const keysToRemove: string[] = [
        "xiaolan-campaign-progress-v2",
        STORAGE_KEY,
        TUTORIAL_PLAYED_KEY,
        "xiaolan-debug",
        "xiaolan-debug-unlocked",
      ];
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && key.startsWith("xiaolan-run-v1:")) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore private-mode storage errors
  }
  if (typeof window !== "undefined") {
    if (window.location.search) {
      window.location.assign(window.location.pathname || "/");
    } else {
      window.location.reload();
    }
  }
}

export function loadLastPlayAction(): LastPlayAction | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LastPlayAction>;
    if (parsed.mode === "campaign" && typeof parsed.levelIndex === "number" && Number.isFinite(parsed.levelIndex)) {
      return { mode: "campaign", levelIndex: Math.max(1, Math.floor(parsed.levelIndex)) };
    }
    if (parsed.mode === "workshop") {
      return { mode: "workshop", mapName: typeof parsed.mapName === "string" ? parsed.mapName : undefined };
    }
    if (parsed.mode === "editor") {
      return { mode: "editor", mapName: typeof parsed.mapName === "string" ? parsed.mapName : undefined };
    }
    if (parsed.mode === "infinite") {
      return { mode: "infinite" };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastPlayAction(action: LastPlayAction) {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(action));
  } catch {
    // Ignore private-mode storage errors
  }
}
