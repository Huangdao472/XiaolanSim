import { parseLevelConfig } from "../content/loadLevel";
import type { WorkshopMap } from "../content/workshop";
import type { LevelConfig } from "../types/game";
import { isNativeApp } from "./nativeBridge";

const DEFAULT_NATIVE_API_BASE = "https://xiaolan.20050730.xyz";
const REQUEST_TIMEOUT_MS = 10000;
export const WORKSHOP_IDENTITY_KEY = "xiaolan-workshop-identity-v1";

export interface WorkshopIdentity {
  creatorId: string;
  author: string;
  sessionToken: string;
}

export interface UploadWorkshopMapInput {
  name: string;
  author: string;
  passcode?: string;
  description?: string;
  sessionToken?: string;
  level: LevelConfig;
}

export interface UpdateWorkshopMapInput {
  name: string;
  author?: string;
  passcode?: string;
  description?: string;
  sessionToken?: string;
  level: LevelConfig;
}

export function loadWorkshopIdentity(): WorkshopIdentity | null {
  try {
    const raw = localStorage.getItem(WORKSHOP_IDENTITY_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (
      typeof obj.creatorId === "string" && obj.creatorId &&
      typeof obj.author === "string" && obj.author &&
      typeof obj.sessionToken === "string" && obj.sessionToken
    ) {
      return {
        creatorId: obj.creatorId,
        author: obj.author,
        sessionToken: obj.sessionToken,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveWorkshopIdentity(identity: WorkshopIdentity): void {
  try {
    localStorage.setItem(WORKSHOP_IDENTITY_KEY, JSON.stringify(identity));
  } catch {
    // Ignore restricted localStorage environments.
  }
}

export function clearWorkshopIdentity(): void {
  try {
    localStorage.removeItem(WORKSHOP_IDENTITY_KEY);
  } catch {
    // Ignore restricted localStorage environments.
  }
}

/** Resolves the workshop API base URL for web (same-origin) and native Capacitor builds. */
export function getWorkshopApiBase(): string {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  const configured = env?.VITE_WORKSHOP_API_BASE?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  return isNativeApp() ? DEFAULT_NATIVE_API_BASE : "";
}

function normalizeRemoteWorkshopMap(raw: unknown): WorkshopMap | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !item.id) return null;
  const creatorRaw = item.creator;
  if (!creatorRaw || typeof creatorRaw !== "object" || Array.isArray(creatorRaw)) return null;
  const creatorObj = creatorRaw as Record<string, unknown>;
  if (typeof creatorObj.name !== "string" || !creatorObj.name.trim()) return null;

  try {
    const level = parseLevelConfig(item.level);
    return {
      id: item.id,
      source: "community",
      creator: {
        id: typeof creatorObj.id === "string" ? creatorObj.id : `creator-${item.id}`,
        name: creatorObj.name.trim(),
      },
      createdAt: typeof item.createdAt === "string" ? item.createdAt : undefined,
      updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : undefined,
      downloads:
        typeof item.downloads === "number" && Number.isSafeInteger(item.downloads) && item.downloads >= 0
          ? item.downloads
          : 0,
      level,
    };
  } catch {
    return null;
  }
}

function extractMutationResult(
  data: { map?: unknown; creator?: unknown; sessionToken?: unknown },
  fallbackToken?: string,
): { map: WorkshopMap; identity: WorkshopIdentity } {
  const map = normalizeRemoteWorkshopMap(data.map);
  if (!map) {
    throw new Error("服务器返回了无效的地图数据");
  }
  const creatorObj =
    data.creator && typeof data.creator === "object" && !Array.isArray(data.creator)
      ? (data.creator as Record<string, unknown>)
      : null;
  const creatorId =
    typeof creatorObj?.id === "string" && creatorObj.id ? creatorObj.id : map.creator.id;
  const author =
    typeof creatorObj?.name === "string" && creatorObj.name ? creatorObj.name : map.creator.name;
  const sessionToken =
    typeof data.sessionToken === "string" && data.sessionToken
      ? data.sessionToken
      : fallbackToken ?? "";
  return {
    map,
    identity: { creatorId, author, sessionToken },
  };
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  if (typeof AbortController === "undefined") {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Fetches community maps from the workshop server. */
export async function fetchCommunityWorkshopMaps(): Promise<WorkshopMap[]> {
  if (typeof fetch !== "function") return [];
  const res = await fetchWithTimeout(`${getWorkshopApiBase()}/api/workshop/maps`, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json()) as { maps?: unknown[] };
  if (!Array.isArray(data.maps)) return [];
  const maps: WorkshopMap[] = [];
  for (const raw of data.maps) {
    const normalized = normalizeRemoteWorkshopMap(raw);
    if (normalized) maps.push(normalized);
  }
  return maps;
}

/** Validates and uploads a new map, claiming the nickname if first used. */
export async function uploadWorkshopMap(
  input: UploadWorkshopMapInput,
): Promise<{ map: WorkshopMap; identity: WorkshopIdentity }> {
  const validatedLevel = parseLevelConfig(input.level);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (input.sessionToken) {
    headers["X-Creator-Token"] = input.sessionToken;
  }
  const res = await fetchWithTimeout(`${getWorkshopApiBase()}/api/workshop/maps`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      name: input.name.trim(),
      author: input.author.trim(),
      passcode: input.passcode ?? "",
      description: input.description?.trim() ?? "",
      level: validatedLevel,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    map?: unknown;
    creator?: unknown;
    sessionToken?: unknown;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `上传失败（HTTP ${res.status}）`);
  }
  return extractMutationResult(data, input.sessionToken);
}

/** Updates an existing community map owned by the current creator. */
export async function updateWorkshopMap(
  id: string,
  input: UpdateWorkshopMapInput,
): Promise<{ map: WorkshopMap; identity: WorkshopIdentity }> {
  const validatedLevel = parseLevelConfig(input.level);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (input.sessionToken) {
    headers["X-Creator-Token"] = input.sessionToken;
  }
  const res = await fetchWithTimeout(
    `${getWorkshopApiBase()}/api/workshop/maps/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      headers,
      body: JSON.stringify({
        name: input.name.trim(),
        author: input.author?.trim(),
        passcode: input.passcode,
        description: input.description?.trim() ?? "",
        level: validatedLevel,
      }),
    },
  );
  const data = (await res.json().catch(() => ({}))) as {
    map?: unknown;
    creator?: unknown;
    sessionToken?: unknown;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `更新失败（HTTP ${res.status}）`);
  }
  return extractMutationResult(data, input.sessionToken);
}

/** Deletes (withdraws) a community map owned by the creator. */
export async function deleteWorkshopMap(
  id: string,
  auth: { sessionToken?: string; author?: string; passcode?: string },
): Promise<void> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (auth.sessionToken) {
    headers["X-Creator-Token"] = auth.sessionToken;
  }
  const res = await fetchWithTimeout(
    `${getWorkshopApiBase()}/api/workshop/maps/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers,
      body: JSON.stringify({
        author: auth.author?.trim(),
        passcode: auth.passcode,
      }),
    },
  );
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `撤回失败（HTTP ${res.status}）`);
  }
}

/** Recovers an existing creator identity across devices using nickname + passcode. */
export async function recoverWorkshopIdentity(input: {
  author: string;
  passcode: string;
}): Promise<{ identity: WorkshopIdentity; mapCount: number }> {
  const res = await fetchWithTimeout(`${getWorkshopApiBase()}/api/workshop/auth`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      author: input.author.trim(),
      passcode: input.passcode,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    creator?: { id?: string; name?: string };
    sessionToken?: string;
    mapCount?: number;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `身份校验失败（HTTP ${res.status}）`);
  }
  if (!data.creator?.id || !data.creator?.name || !data.sessionToken) {
    throw new Error("服务器返回的身份信息无效");
  }
  return {
    identity: {
      creatorId: data.creator.id,
      author: data.creator.name,
      sessionToken: data.sessionToken,
    },
    mapCount: typeof data.mapCount === "number" ? data.mapCount : 0,
  };
}

/** Reports a community map download to the server (best-effort). */
export async function reportWorkshopDownload(id: string): Promise<number | null> {
  if (typeof fetch !== "function") return null;
  try {
    const res = await fetchWithTimeout(
      `${getWorkshopApiBase()}/api/workshop/maps/${encodeURIComponent(id)}/download`,
      { method: "POST" },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { downloads?: unknown };
    return typeof data.downloads === "number" && Number.isSafeInteger(data.downloads)
      ? data.downloads
      : null;
  } catch {
    return null;
  }
}
