import type { GameEngineSnapshot, LevelConfig } from "../types/game";
import type { EndlessRecords } from "./endlessRecords";
import { levelFingerprint } from "./runSave";

const DEVICE_ID_KEY = "xiaolan-device-id-v1";
const ENDLESS_SYNC_META_KEY = "xiaolan-endless-sync-meta-v1";

/**
 * 无限模式多端云同步信封格式（面向后续接入 server/index.mjs 或第三方云存储的稳定契约）。
 * 采用「本地优先 + 乐观锁 revision + 确定性冲突合并」设计，不绑定具体后端实现。
 */
export interface EndlessCloudEnvelope {
  schemaVersion: 1;
  syncId: string;
  mapId: string;
  mapName: string;
  mapFingerprint: string;
  updatedAt: number;
  revision: number;
  deviceId: string;
  summary: {
    day: number;
    gameMinute: number;
    funds: number;
    ridesCompleted: number;
    score: number;
  };
  snapshot: GameEngineSnapshot;
  records?: EndlessRecords;
}

export interface EndlessSyncConflict {
  local: EndlessCloudEnvelope;
  remote: EndlessCloudEnvelope;
  reason: "revision_mismatch" | "diverged_day";
}

export type EndlessSyncResult =
  | { status: "pushed"; envelope: EndlessCloudEnvelope }
  | { status: "pulled"; envelope: EndlessCloudEnvelope }
  | { status: "synced"; envelope: EndlessCloudEnvelope }
  | { status: "conflict"; conflict: EndlessSyncConflict }
  | { status: "offline"; message: string }
  | { status: "disabled"; message: string };

/**
 * 可插拔的多端存档同步提供者接口。
 * 当前默认注册 LocalOnlyEndlessSyncProvider（零网络请求、仅维护本地版本信封），
 * 后续只需实现此接口并调用 registerEndlessSyncProvider() 即可无缝切入云同步。
 */
export interface EndlessSaveSyncProvider {
  readonly name: string;
  isAvailable(): boolean;
  getSyncKey(): string | null;
  push(envelope: EndlessCloudEnvelope): Promise<EndlessSyncResult>;
  pull(mapId: string): Promise<EndlessCloudEnvelope | null>;
  listSlots(): Promise<EndlessCloudEnvelope[]>;
  remove(mapId: string): Promise<boolean>;
}

interface LocalSyncMeta {
  revisions: Record<string, number>;
}

function loadLocalSyncMeta(): LocalSyncMeta {
  try {
    if (typeof localStorage === "undefined") return { revisions: {} };
    const raw = localStorage.getItem(ENDLESS_SYNC_META_KEY);
    if (!raw) return { revisions: {} };
    const parsed = JSON.parse(raw) as Partial<LocalSyncMeta> | null;
    if (!parsed || typeof parsed.revisions !== "object" || !parsed.revisions) {
      return { revisions: {} };
    }
    const revisions: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed.revisions)) {
      if (typeof val === "number" && Number.isSafeInteger(val) && val >= 0) {
        revisions[key] = val;
      }
    }
    return { revisions };
  } catch {
    return { revisions: {} };
  }
}

function saveLocalSyncMeta(meta: LocalSyncMeta) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(ENDLESS_SYNC_META_KEY, JSON.stringify(meta));
    }
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

export function getOrCreateDeviceId(): string {
  try {
    if (typeof localStorage !== "undefined") {
      const existing = localStorage.getItem(DEVICE_ID_KEY);
      if (existing && existing.length >= 6) return existing;
      const generated = `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem(DEVICE_ID_KEY, generated);
      return generated;
    }
  } catch {
    // Fallback ephemeral device id when localStorage is unavailable.
  }
  return "dev-ephemeral";
}

export function nextLocalEndlessRevision(mapId: string): number {
  const meta = loadLocalSyncMeta();
  const next = (meta.revisions[mapId] ?? 0) + 1;
  meta.revisions[mapId] = next;
  saveLocalSyncMeta(meta);
  return next;
}

export function buildEndlessCloudEnvelope(options: {
  level: LevelConfig;
  snapshot: GameEngineSnapshot;
  records?: EndlessRecords;
  syncId?: string;
  revision?: number;
}): EndlessCloudEnvelope {
  const { level, snapshot, records } = options;
  const revision = options.revision ?? nextLocalEndlessRevision(level.id);
  const state = snapshot.state;
  return {
    schemaVersion: 1,
    syncId: options.syncId ?? getOrCreateDeviceId(),
    mapId: level.id,
    mapName: level.name,
    mapFingerprint: levelFingerprint(level),
    updatedAt: Date.now(),
    revision,
    deviceId: getOrCreateDeviceId(),
    summary: {
      day: state.endless?.day ?? 1,
      gameMinute: Math.round(state.gameMinute),
      funds: Math.round(state.funds),
      ridesCompleted: state.ridesCompleted,
      score: state.score,
    },
    snapshot,
    ...(records ? { records } : {}),
  };
}

/**
 * 确定性跨端冲突决策：优先保留运营天数更高、同天内推进更晚、其次版本号或更新时间最新的存档。
 */
export function resolveEndlessSaveConflict(
  local: EndlessCloudEnvelope,
  remote: EndlessCloudEnvelope,
): { winner: "local" | "remote"; envelope: EndlessCloudEnvelope } {
  if (remote.summary.day !== local.summary.day) {
    return remote.summary.day > local.summary.day
      ? { winner: "remote", envelope: remote }
      : { winner: "local", envelope: local };
  }
  if (remote.summary.gameMinute !== local.summary.gameMinute) {
    return remote.summary.gameMinute > local.summary.gameMinute
      ? { winner: "remote", envelope: remote }
      : { winner: "local", envelope: local };
  }
  if (remote.revision !== local.revision) {
    return remote.revision > local.revision
      ? { winner: "remote", envelope: remote }
      : { winner: "local", envelope: local };
  }
  return remote.updatedAt > local.updatedAt
    ? { winner: "remote", envelope: remote }
    : { winner: "local", envelope: local };
}

/** 默认本地占位实现：不发起网络请求，但完整维护同步信封版本以便将来平滑接管云端。 */
export class LocalOnlyEndlessSyncProvider implements EndlessSaveSyncProvider {
  readonly name = "local-only";

  isAvailable(): boolean {
    return false;
  }

  getSyncKey(): string | null {
    return null;
  }

  async push(_envelope: EndlessCloudEnvelope): Promise<EndlessSyncResult> {
    return { status: "disabled", message: "当前为本机存档模式，云端多端同步接口已预留" };
  }

  async pull(_mapId: string): Promise<EndlessCloudEnvelope | null> {
    return null;
  }

  async listSlots(): Promise<EndlessCloudEnvelope[]> {
    return [];
  }

  async remove(_mapId: string): Promise<boolean> {
    return true;
  }
}

let activeSyncProvider: EndlessSaveSyncProvider = new LocalOnlyEndlessSyncProvider();

export function registerEndlessSyncProvider(provider: EndlessSaveSyncProvider): void {
  activeSyncProvider = provider;
}

export function getEndlessSyncProvider(): EndlessSaveSyncProvider {
  return activeSyncProvider;
}

export async function syncEndlessRunToCloud(options: {
  level: LevelConfig;
  snapshot: GameEngineSnapshot;
  records?: EndlessRecords;
}): Promise<EndlessSyncResult> {
  if (!activeSyncProvider.isAvailable()) {
    return { status: "disabled", message: "当前为本机存档模式，已预留云端多端同步接口" };
  }
  const envelope = buildEndlessCloudEnvelope({
    ...options,
    syncId: activeSyncProvider.getSyncKey() ?? undefined,
  });
  return activeSyncProvider.push(envelope);
}

export async function pullEndlessRunFromCloud(mapId: string): Promise<EndlessCloudEnvelope | null> {
  if (!activeSyncProvider.isAvailable()) return null;
  return activeSyncProvider.pull(mapId);
}
