export type LastPlayAction =
  | { mode: "campaign"; levelIndex: number }
  | { mode: "workshop"; mapName?: string }
  | { mode: "editor"; mapName?: string }
  | { mode: "infinite"; mapId?: string; mapName?: string };

const STORAGE_KEY = "xiaolan-last-action-v1";
const TUTORIAL_PLAYED_KEY = "xiaolan-tutorial-played-v1";
const LEVEL_TUTORIALS_KEY = "xiaolan-level-tutorials-v3";
const ENDLESS_TUTORIAL_KEY = "xiaolan-endless-tutorial-v1";

export function hasSeenLevelTutorial(levelNumber: number): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    const raw = localStorage.getItem(LEVEL_TUTORIALS_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) && parsed.includes(levelNumber);
  } catch {
    return false;
  }
}

export function markLevelTutorialSeen(levelNumber: number): void {
  try {
    if (typeof localStorage === "undefined") return;
    const raw = localStorage.getItem(LEVEL_TUTORIALS_KEY);
    const current = raw ? (JSON.parse(raw) as unknown) : [];
    const list = Array.isArray(current) ? [...new Set([...current.filter((n) => typeof n === "number"), levelNumber])] : [levelNumber];
    localStorage.setItem(LEVEL_TUTORIALS_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage errors
  }
}

export function hasSeenEndlessTutorial(): boolean {
  try {
    if (typeof localStorage === "undefined") return false;
    return localStorage.getItem(ENDLESS_TUTORIAL_KEY) === "1";
  } catch {
    return false;
  }
}

export function markEndlessTutorialSeen(): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(ENDLESS_TUTORIAL_KEY, "1");
  } catch {
    // Ignore storage errors
  }
}

/** 清除全部关卡与无限模式的新手教学已看标记（调试模式解锁关卡或测试教学时保留新手引导） */
export function clearLevelTutorialsSeen(): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(LEVEL_TUTORIALS_KEY);
    localStorage.removeItem(ENDLESS_TUTORIAL_KEY);
  } catch {
    // Ignore storage errors
  }
}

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
        LEVEL_TUTORIALS_KEY,
        ENDLESS_TUTORIAL_KEY,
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
      return {
        mode: "infinite",
        mapId: typeof parsed.mapId === "string" ? parsed.mapId : undefined,
        mapName: typeof parsed.mapName === "string" ? parsed.mapName : undefined,
      };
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
