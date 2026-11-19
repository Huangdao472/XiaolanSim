import type { GameEngineSnapshot, LevelConfig } from "../types/game";

import { isGameEngineSnapshot } from "../sim/snapshot";

const RUN_SAVE_VERSION = 1;
const RUN_SAVE_PREFIX = "xiaolan-run-v1";

export interface SavedRun {
  version: 1;
  levelId: string;
  levelFingerprint: string;
  savedAt: number;
  snapshot: GameEngineSnapshot;
}

function saveKey(levelId: string) {
  return `${RUN_SAVE_PREFIX}:${levelId}`;
}

export function levelFingerprint(level: LevelConfig) {
  const source = JSON.stringify(level);
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function saveRunSnapshot(level: LevelConfig, snapshot: GameEngineSnapshot) {
  try {
    if (!isGameEngineSnapshot(snapshot, level) || snapshot.state.status !== "playing") return false;
    const saved: SavedRun = {
      version: RUN_SAVE_VERSION,
      levelId: level.id,
      levelFingerprint: levelFingerprint(level),
      savedAt: Date.now(),
      snapshot,
    };
    localStorage.setItem(saveKey(level.id), JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

export function loadRunSnapshot(level: LevelConfig): SavedRun | null {
  try {
    const raw = localStorage.getItem(saveKey(level.id));
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<SavedRun> | null;
    if (
      saved?.version !== RUN_SAVE_VERSION ||
      saved.levelId !== level.id ||
      saved.levelFingerprint !== levelFingerprint(level) ||
      !Number.isFinite(saved.savedAt) ||
      !isGameEngineSnapshot(saved.snapshot, level) ||
      saved.snapshot.state.status !== "playing"
    ) {
      clearRunSnapshot(level);
      return null;
    }
    return saved as SavedRun;
  } catch {
    clearRunSnapshot(level);
    return null;
  }
}

export function clearRunSnapshot(levelOrId: LevelConfig | string) {
  try {
    const levelId = typeof levelOrId === "string" ? levelOrId : levelOrId.id;
    localStorage.removeItem(saveKey(levelId));
  } catch {
    // Storage can be unavailable in private or restricted browser contexts.
  }
}
