import { MINUTES_PER_DAY } from "../lib/format";
import type {
  DemandFlowConfig,
  DemandSourceRule,
  DemandWindow,
  EndlessDayModifier,
  EndlessDayModifierId,
  EndlessRunState,
  LevelConfig,
  NightPrepTarget,
  StationConfig,
  StationKind,
  StationKindWeights,
} from "../types/game";
import { stationKinds } from "./personFlow";

/** 无限模式每日新运营日切分点（06:00 黎明破晓，触发日结、日薪刷新与新天气/事件）。 */
export const ENDLESS_DAY_START_MINUTE = 360;
export const ENDLESS_MAX_TRUCKS = 12;
export const ENDLESS_MAX_WORKERS = 8;
export const ENDLESS_MAX_CAPACITY_UPGRADES = 3;
export const ENDLESS_CAPACITY_UPGRADE_STEP = 4;

export const ENDLESS_MODIFIERS: Record<EndlessDayModifierId, EndlessDayModifier> = {
  normal: {
    id: "normal",
    name: "晴朗常规日",
    description: "校园按标准课表运转，适合稳扎稳打积累运营资金。",
    demandMultiplier: 1,
    batteryDrainMultiplier: 1,
    fareMultiplier: 1,
  },
  morning_assembly: {
    id: "morning_assembly",
    name: "全校早八潮",
    description: "宿舍区早间出行暴增，务必在夜间预置阶段为宿舍备足车辆。",
    demandMultiplier: 1.14,
    batteryDrainMultiplier: 1,
    fareMultiplier: 1.08,
    focusKinds: ["dormitory", "teaching"],
  },
  exam_week: {
    id: "exam_week",
    name: "考前自习周",
    description: "图书馆与自习区全天高频进出，晚间闭馆回流尤为密集。",
    demandMultiplier: 1.1,
    batteryDrainMultiplier: 1.08,
    fareMultiplier: 1.1,
    focusKinds: ["study", "academy"],
  },
  rain_rush: {
    id: "rain_rush",
    name: "阵雨通勤日",
    description: "路面湿滑导致耗电加快，及时派维修工巡检补电可赚取额外车费。",
    demandMultiplier: 1.06,
    batteryDrainMultiplier: 1.32,
    fareMultiplier: 1.2,
  },
  campus_fair: {
    id: "campus_fair",
    name: "社团文化节",
    description: "食堂、校门与生活服务区迎来双向大客流，注意及时清淤防止满位。",
    demandMultiplier: 1.12,
    batteryDrainMultiplier: 1.05,
    fareMultiplier: 1.15,
    focusKinds: ["life"],
  },
  double_peak: {
    id: "double_peak",
    name: "满课连轴转",
    description: "早午晚三段潮汐全线拉升，考验循环专线与多车并发效率。",
    demandMultiplier: 1.2,
    batteryDrainMultiplier: 1.12,
    fareMultiplier: 1.18,
    focusKinds: ["teaching", "academy"],
  },
};

const SPECIAL_MODIFIER_IDS: EndlessDayModifierId[] = [
  "morning_assembly",
  "exam_week",
  "rain_rush",
  "campus_fair",
  "double_peak",
];

export function endlessModifierById(id: EndlessDayModifierId): EndlessDayModifier {
  return structuredClone(ENDLESS_MODIFIERS[id] ?? ENDLESS_MODIFIERS.normal);
}

/** 无限模式按天数平滑递增的需求倍率，避免早期失控且保证长局持续施压。 */
export function endlessDemandMultiplierForDay(day: number): number {
  const safeDay = Math.max(1, Math.floor(day));
  const linear = (safeDay - 1) * 0.07;
  const lateRamp = Math.max(0, safeDay - 6) * 0.02;
  return Number((1 + Math.min(0.75, linear + lateRamp)).toFixed(3));
}

export function rollEndlessModifier(
  day: number,
  randomNext: () => number,
  avoidId?: EndlessDayModifierId,
): EndlessDayModifier {
  if (day <= 1) return endlessModifierById("normal");
  const pool: EndlessDayModifierId[] =
    day === 2
      ? ["morning_assembly", "exam_week", "campus_fair"]
      : ["normal", ...SPECIAL_MODIFIER_IDS];
  const filtered = avoidId && pool.length > 1 ? pool.filter((id) => id !== avoidId) : pool;
  const raw = randomNext();
  const idx = Math.max(0, Math.min(filtered.length - 1, Math.floor(raw * filtered.length)));
  return endlessModifierById(filtered[idx] ?? "normal");
}

export interface EndlessUpgradeQuote {
  kind: "buy_truck" | "hire_worker" | "upgrade_capacity";
  label: string;
  description: string;
  cost: number;
  available: boolean;
  reason?: string;
}

export function quoteEndlessUpgrades(
  level: LevelConfig,
  endless: EndlessRunState,
  currentTruckCount: number,
  currentWorkerCount: number,
  funds: number,
): EndlessUpgradeQuote[] {
  const truckCost = 1800 + endless.purchasedTrucks * 600;
  const workerCost = 1200 + endless.purchasedWorkers * 400;
  const capUpgradesUsed = Math.round(endless.truckCapacityBonus / ENDLESS_CAPACITY_UPGRADE_STEP);
  const capCost = 1500 + capUpgradesUsed * 700;

  const currentCap = level.unit.truckCapacity + endless.truckCapacityBonus;
  return [
    {
      kind: "buy_truck",
      label: "增购拖车",
      description: `当前 ${currentTruckCount}/${ENDLESS_MAX_TRUCKS} 辆`,
      cost: truckCost,
      available: currentTruckCount < ENDLESS_MAX_TRUCKS && funds >= truckCost,
      reason:
        currentTruckCount >= ENDLESS_MAX_TRUCKS
          ? "已达上限"
          : funds < truckCost
            ? "资金不足"
            : undefined,
    },
    {
      kind: "hire_worker",
      label: "增聘工人",
      description: `当前 ${currentWorkerCount}/${ENDLESS_MAX_WORKERS} 名`,
      cost: workerCost,
      available: currentWorkerCount < ENDLESS_MAX_WORKERS && funds >= workerCost,
      reason:
        currentWorkerCount >= ENDLESS_MAX_WORKERS
          ? "已达上限"
          : funds < workerCost
            ? "资金不足"
            : undefined,
    },
    {
      kind: "upgrade_capacity",
      label: "车厢扩容",
      description:
        capUpgradesUsed < ENDLESS_MAX_CAPACITY_UPGRADES
          ? `载量 ${currentCap}→${currentCap + ENDLESS_CAPACITY_UPGRADE_STEP}`
          : `载量 ${currentCap} 满级`,
      cost: capCost,
      available: capUpgradesUsed < ENDLESS_MAX_CAPACITY_UPGRADES && funds >= capCost,
      reason:
        capUpgradesUsed >= ENDLESS_MAX_CAPACITY_UPGRADES
          ? "已满级"
          : funds < capCost
            ? "资金不足"
            : undefined,
    },
  ];
}

export function createInitialEndlessState(
  randomNext: () => number,
  initialDay = 1,
): EndlessRunState {
  const safeDay = Math.max(1, Math.floor(initialDay));
  const currentModifier = rollEndlessModifier(safeDay, randomNext);
  const nextModifier = rollEndlessModifier(safeDay + 1, randomNext, currentModifier.id);
  return {
    enabled: true,
    day: safeDay,
    demandMultiplier: endlessDemandMultiplierForDay(safeDay),
    currentModifier,
    nextModifier,
    purchasedTrucks: 0,
    purchasedWorkers: 0,
    truckCapacityBonus: 0,
    dayStartRides: 0,
    dayStartRevenue: 0,
    dayStartWage: 0,
    dayPeakComplaint: 0,
    lastSettledDay: safeDay - 1,
    history: [],
  };
}

/**
 * 检查地图是否满足无限模式运行的结构与路网连通条件。
 * 返回 null 表示可直接进入无限模式，否则返回简短中文原因。
 */
export function checkEndlessMapReadiness(level: LevelConfig): string | null {
  const operational = level.stations.filter((station) => !station.isIntersection);
  if (operational.length < 2) {
    return "至少需要 2 个可运营站点才能进入无限模式";
  }
  if (!Array.isArray(level.edges) || level.edges.length < 1) {
    return "地图缺少道路连接，暂无法进入无限模式";
  }
  const stationIds = new Set(level.stations.map((station) => station.id));
  const adjacency = new Map<string, string[]>();
  for (const station of level.stations) {
    adjacency.set(station.id, []);
  }
  for (const edge of level.edges) {
    if (!stationIds.has(edge.from) || !stationIds.has(edge.to)) {
      return "存在无效道路端点，暂无法进入无限模式";
    }
    if (edge.from === edge.to) {
      return "存在自环道路，暂无法进入无限模式";
    }
    adjacency.get(edge.from)?.push(edge.to);
    adjacency.get(edge.to)?.push(edge.from);
  }

  const visited = new Set<string>();
  const queue = [operational[0]!.id];
  visited.add(operational[0]!.id);
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of adjacency.get(current) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  const disconnected = operational.filter((station) => !visited.has(station.id));
  if (disconnected.length > 0) {
    return `路网未连通，暂无法进入无限模式（未连通：${disconnected
      .slice(0, 3)
      .map((s) => s.name)
      .join("、")}）`;
  }
  return null;
}

function normalizePositiveKindWeights(weights: StationKindWeights): StationKindWeights {
  const entries = stationKinds
    .map((kind) => [kind, weights[kind] ?? 0] as const)
    .filter(([, value]) => Number.isFinite(value) && value > 0);
  const total = entries.reduce((sum, [, value]) => sum + value, 0);
  if (total <= 0) return {};
  const normalized: StationKindWeights = {};
  for (const [kind, value] of entries) {
    normalized[kind] = Number((value / total).toFixed(4));
  }
  return normalized;
}

/**
 * 将理想校园潮汐分类流自动适配到任意站点类型组合的工坊地图（缺省部分功能区、或仅含单类站点均可正常产出双向客流）。
 */
function adaptFlowForOperationalStations(
  preferredSources: DemandSourceRule[],
  operational: StationConfig[],
): DemandFlowConfig {
  const kindCounts = new Map<StationKind, number>();
  const kindPopulations = new Map<StationKind, number>();
  for (const station of operational) {
    kindCounts.set(station.kind, (kindCounts.get(station.kind) ?? 0) + 1);
    const pop =
      typeof station.population === "number" && Number.isFinite(station.population) && station.population > 0
        ? station.population
        : Math.max(1, station.capacity);
    kindPopulations.set(station.kind, (kindPopulations.get(station.kind) ?? 0) + pop);
  }
  const presentKinds = stationKinds.filter((kind) => (kindCounts.get(kind) ?? 0) > 0);
  if (presentKinds.length === 0 || operational.length < 2) {
    return { sources: structuredClone(preferredSources) };
  }

  const canReachKind = (sourceKind: StationKind, destKind: StationKind) => {
    const count = kindCounts.get(destKind) ?? 0;
    return destKind === sourceKind ? count >= 2 : count >= 1;
  };

  const buildDestinations = (
    sourceKind: StationKind,
    preferred?: StationKindWeights,
  ): StationKindWeights => {
    const filtered: StationKindWeights = {};
    if (preferred) {
      for (const kind of stationKinds) {
        const w = preferred[kind];
        if (typeof w === "number" && Number.isFinite(w) && w > 0 && canReachKind(sourceKind, kind)) {
          filtered[kind] = w;
        }
      }
    }
    if (Object.keys(filtered).length > 0) {
      return normalizePositiveKindWeights(filtered);
    }
    const otherKinds = presentKinds.filter((kind) => kind !== sourceKind);
    if (otherKinds.length > 0) {
      const fallback: StationKindWeights = {};
      for (const kind of otherKinds) {
        fallback[kind] = Math.max(1, kindPopulations.get(kind) ?? 1);
      }
      return normalizePositiveKindWeights(fallback);
    }
    return { [sourceKind]: 1 };
  };

  const adapted: DemandSourceRule[] = [];
  const seenSources = new Set<StationKind>();
  for (const rule of preferredSources) {
    if (seenSources.has(rule.kind)) continue;
    if ((kindCounts.get(rule.kind) ?? 0) <= 0 || !(rule.share > 0)) continue;
    seenSources.add(rule.kind);
    adapted.push({
      kind: rule.kind,
      share: rule.share,
      destinationKindWeights: buildDestinations(rule.kind, rule.destinationKindWeights),
    });
  }

  if (adapted.length === 0) {
    for (const kind of presentKinds) {
      adapted.push({
        kind,
        share: Math.max(1, kindPopulations.get(kind) ?? 1),
        destinationKindWeights: buildDestinations(kind),
      });
    }
  }

  const totalShare = adapted.reduce((sum, rule) => sum + rule.share, 0);
  return {
    sources: adapted.map((rule) => ({
      ...rule,
      share: totalShare > 0 ? Number((rule.share / totalShare).toFixed(4)) : 1,
    })),
  };
}

function reconcileFleetAllocations(
  level: LevelConfig,
  operational: StationConfig[],
  targetTrucks: number,
  targetWorkers: number,
) {
  for (const station of level.stations) {
    if (station.isIntersection) {
      station.initialTrucks = 0;
      station.initialWorkers = 0;
    }
  }
  const hasTruckAlloc = operational.some((s) => s.initialTrucks !== undefined);
  let trucksRemaining = targetTrucks;
  for (const station of operational) {
    if (hasTruckAlloc) {
      const kept = Math.min(Math.max(0, Math.floor(station.initialTrucks ?? 0)), trucksRemaining);
      station.initialTrucks = kept;
      trucksRemaining -= kept;
    } else {
      station.initialTrucks = 0;
    }
  }
  if (trucksRemaining > 0 && operational.length > 0) {
    const startStation =
      operational.find((s) => s.id === level.unit.truckStartStationId) ?? operational[0]!;
    startStation.initialTrucks = (startStation.initialTrucks ?? 0) + trucksRemaining;
  }

  const hasWorkerAlloc = operational.some((s) => s.initialWorkers !== undefined);
  let workersRemaining = targetWorkers;
  for (const station of operational) {
    if (hasWorkerAlloc) {
      const kept = Math.min(Math.max(0, Math.floor(station.initialWorkers ?? 0)), workersRemaining);
      station.initialWorkers = kept;
      workersRemaining -= kept;
    } else {
      station.initialWorkers = 0;
    }
  }
  while (workersRemaining > 0 && operational.length > 0) {
    const bestStation = [...operational].sort((a, b) => {
      const capA = Math.max(1, Math.min(a.capacity, level.unit.bikeLimit));
      const capB = Math.max(1, Math.min(b.capacity, level.unit.bikeLimit));
      const freeA = capA - a.initialAvailable - a.initialLowBattery - a.initialUnavailable - (a.initialWorkers ?? 0);
      const freeB = capB - b.initialAvailable - b.initialLowBattery - b.initialUnavailable - (b.initialWorkers ?? 0);
      return freeB - freeA || capB - capA;
    })[0]!;
    bestStation.initialWorkers = (bestStation.initialWorkers ?? 0) + 1;
    workersRemaining -= 1;
  }
}

/**
 * 为任意有效校园或工坊地图生成标准 24 小时循环无限模式配置（含自适应站点分类流、车队/经济兜底与可达成夜间预置目标）。
 */
export function buildEndlessLevelConfig(baseLevel: LevelConfig): LevelConfig {
  const level = structuredClone(baseLevel);
  const operational = level.stations.filter((station) => !station.isIntersection);

  // 确保所有可运营站点均具备有效正人口权重，避免某些工坊地图出现 0 客流死区
  for (const station of operational) {
    if (!(typeof station.population === "number" && Number.isFinite(station.population) && station.population > 0)) {
      station.population = Math.max(1, station.capacity);
    }
  }

  const maxStationCap = Math.max(1, ...operational.map((s) => s.capacity));
  const bikeLimit =
    typeof level.unit.bikeLimit === "number" && Number.isInteger(level.unit.bikeLimit) && level.unit.bikeLimit >= 1
      ? level.unit.bikeLimit
      : maxStationCap;
  const truckCapacity =
    typeof level.unit.truckCapacity === "number" && Number.isInteger(level.unit.truckCapacity) && level.unit.truckCapacity >= 1
      ? level.unit.truckCapacity
      : 20;
  const truckStartStationId =
    operational.find((s) => s.id === level.unit.truckStartStationId)?.id ??
    operational[0]?.id ??
    level.unit.truckStartStationId;

  const targetTruckCount = Math.max(
    1,
    Math.min(ENDLESS_MAX_TRUCKS, Math.floor(level.unit.truckCount || 0) || 1),
  );
  const targetWorkerCount = Math.max(
    1,
    Math.min(ENDLESS_MAX_WORKERS, Math.floor(level.unit.workerCount || 0) || 1),
  );

  level.unit = {
    ...level.unit,
    truckStartStationId,
    truckCount: targetTruckCount,
    workerCount: targetWorkerCount,
    truckCapacity,
    bikeLimit,
    truckWage: Math.max(0, Number.isFinite(level.unit.truckWage) ? level.unit.truckWage : 380),
  };
  reconcileFleetAllocations(level, operational, targetTruckCount, targetWorkerCount);

  // 若工坊地图初始总可用车过低，按各站容量轻度补足，避免开局无车可骑
  const countUsableBikes = () =>
    operational.reduce((sum, station) => {
      const limit = Math.max(1, Math.min(station.capacity, level.unit.bikeLimit));
      const freeForBikes = Math.max(0, limit - (station.initialWorkers ?? 0));
      return sum + Math.min(freeForBikes, station.initialAvailable + station.initialLowBattery);
    }, 0);

  let totalBikes = countUsableBikes();
  if (operational.length > 0 && totalBikes < Math.min(20, operational.length * 4)) {
    for (const station of operational) {
      const limit = Math.max(1, Math.min(station.capacity, level.unit.bikeLimit));
      const freeForBikes = Math.max(0, limit - (station.initialWorkers ?? 0) - station.initialLowBattery - station.initialUnavailable);
      const seeded = Math.min(freeForBikes, Math.max(station.initialAvailable, Math.max(2, Math.round(limit * 0.45))));
      station.initialAvailable = seeded;
    }
    totalBikes = countUsableBikes();
  }

  // 安全资金与投诉阈值兜底（不改动标准预设的已有数值）
  const minStartingFunds = Math.max(
    level.bankruptcyLine + 2400,
    Math.round(level.unit.truckCount * level.unit.truckWage * 2 + 1500),
  );
  level.startingFunds = Math.max(level.startingFunds, minStartingFunds);
  level.complaintFailure = Math.max(50, Math.min(100, level.complaintFailure));

  // 小规模/少车工坊地图自动缩放潮汐强度；8 站以上且车辆充足的地图维持 1.0× 原速
  const stationFactor = operational.length >= 8 ? 1 : Math.max(0.35, operational.length / 9);
  const bikeFactor = totalBikes >= 120 ? 1 : Math.max(0.45, totalBikes / 120);
  const rateScale = Math.min(1, Number((stationFactor * (0.65 + 0.35 * bikeFactor)).toFixed(3)));
  const scaleRate = (base: number) => (base <= 0 ? 0 : Number((base * rateScale).toFixed(2)));

  const dorms = operational.filter((station) => station.kind === "dormitory");
  const hasAcademy = operational.some((station) => station.kind === "academy");
  const hasStudy = operational.some((station) => station.kind === "study");

  const educationDest: StationKindWeights = hasAcademy
    ? { teaching: 0.42, academy: 0.34, ...(hasStudy ? { study: 0.14 } : {}), life: 0.1 }
    : { teaching: 0.62, ...(hasStudy ? { study: 0.22 } : {}), life: 0.16 };

  const cyclicWindows: DemandWindow[] = [
    {
      id: "endless-dawn-warmup",
      label: "晨间预热",
      startMinute: 360,
      endMinute: 450,
      baseRate: scaleRate(1.5),
      flow: adaptFlowForOperationalStations(
        [
          { kind: "dormitory", share: 0.68, destinationKindWeights: educationDest },
          { kind: "life", share: 0.2, destinationKindWeights: educationDest },
          { kind: "study", share: 0.12, destinationKindWeights: { teaching: 0.55, academy: 0.3, life: 0.15 } },
        ],
        operational,
      ),
    },
    {
      id: "endless-morning-rush",
      label: "早八潮汐",
      startMinute: 450,
      endMinute: 540,
      baseRate: scaleRate(4.8),
      flow: adaptFlowForOperationalStations(
        [
          { kind: "dormitory", share: 0.72, destinationKindWeights: educationDest },
          { kind: "life", share: 0.16, destinationKindWeights: educationDest },
          { kind: "study", share: 0.12, destinationKindWeights: { teaching: 0.5, academy: 0.35, life: 0.15 } },
        ],
        operational,
      ),
    },
    {
      id: "endless-class-shift",
      label: "课间折返",
      startMinute: 540,
      endMinute: 690,
      baseRate: scaleRate(3.1),
      flow: adaptFlowForOperationalStations(
        [
          { kind: "teaching", share: 0.32, destinationKindWeights: { academy: 0.35, study: 0.3, life: 0.25, dormitory: 0.1 } },
          { kind: "academy", share: 0.28, destinationKindWeights: { teaching: 0.35, study: 0.3, life: 0.25, dormitory: 0.1 } },
          { kind: "study", share: 0.2, destinationKindWeights: { teaching: 0.4, academy: 0.35, life: 0.25 } },
          { kind: "dormitory", share: 0.2, destinationKindWeights: educationDest },
        ],
        operational,
      ),
    },
    {
      id: "endless-lunch-surge",
      label: "午间潮汐",
      startMinute: 690,
      endMinute: 810,
      baseRate: scaleRate(4.9),
      flow: adaptFlowForOperationalStations(
        [
          { kind: "teaching", share: 0.35, destinationKindWeights: { life: 0.52, dormitory: 0.32, study: 0.16 } },
          { kind: "academy", share: 0.3, destinationKindWeights: { life: 0.5, dormitory: 0.34, study: 0.16 } },
          { kind: "study", share: 0.2, destinationKindWeights: { life: 0.55, dormitory: 0.45 } },
          { kind: "life", share: 0.15, destinationKindWeights: { dormitory: 0.4, teaching: 0.3, academy: 0.3 } },
        ],
        operational,
      ),
    },
    {
      id: "endless-afternoon-flow",
      label: "午后实验",
      startMinute: 810,
      endMinute: 1020,
      baseRate: scaleRate(3.4),
      flow: adaptFlowForOperationalStations(
        [
          { kind: "dormitory", share: 0.36, destinationKindWeights: { academy: 0.36, study: 0.32, teaching: 0.22, life: 0.1 } },
          { kind: "life", share: 0.32, destinationKindWeights: { academy: 0.34, study: 0.34, teaching: 0.22, dormitory: 0.1 } },
          { kind: "teaching", share: 0.18, destinationKindWeights: { study: 0.45, academy: 0.35, life: 0.2 } },
          { kind: "academy", share: 0.14, destinationKindWeights: { study: 0.45, life: 0.35, dormitory: 0.2 } },
        ],
        operational,
      ),
    },
    {
      id: "endless-evening-peak",
      label: "傍晚返程",
      startMinute: 1020,
      endMinute: 1200,
      baseRate: scaleRate(4.5),
      flow: adaptFlowForOperationalStations(
        [
          { kind: "teaching", share: 0.28, destinationKindWeights: { dormitory: 0.44, life: 0.4, study: 0.16 } },
          { kind: "academy", share: 0.28, destinationKindWeights: { dormitory: 0.44, life: 0.38, study: 0.18 } },
          { kind: "study", share: 0.24, destinationKindWeights: { dormitory: 0.5, life: 0.38, academy: 0.12 } },
          { kind: "life", share: 0.2, destinationKindWeights: { dormitory: 0.54, study: 0.3, academy: 0.16 } },
        ],
        operational,
      ),
    },
    {
      id: "endless-late-return",
      label: "闭馆夜归",
      startMinute: 1200,
      endMinute: 1350,
      baseRate: scaleRate(2.2),
      flow: adaptFlowForOperationalStations(
        [
          { kind: "study", share: 0.42, destinationKindWeights: { dormitory: 0.72, life: 0.28 } },
          { kind: "academy", share: 0.26, destinationKindWeights: { dormitory: 0.7, life: 0.3 } },
          { kind: "teaching", share: 0.18, destinationKindWeights: { dormitory: 0.7, life: 0.3 } },
          { kind: "life", share: 0.14, destinationKindWeights: { dormitory: 0.85, study: 0.15 } },
        ],
        operational,
      ),
    },
    {
      id: "endless-night-prep",
      label: "夜间预置",
      startMinute: 1350,
      endMinute: ENDLESS_DAY_START_MINUTE + MINUTES_PER_DAY, // 22:30 -> 次日 06:00
      baseRate: 0,
      phaseKind: "night_prep",
      flow: adaptFlowForOperationalStations(
        [
          { kind: "study", share: 1, destinationKindWeights: { dormitory: 1 } },
        ],
        operational,
      ),
    },
  ];

  // 计算可稳定达成的夜间预置站点目标（有宿舍优先宿舍，无宿舍则取人口最高的核心起始站，并严守站点容量与全校总车池上限）
  const prepCandidates =
    dorms.length > 0
      ? dorms.slice(0, 3)
      : [...operational]
          .sort((a, b) => (b.population ?? b.capacity) - (a.population ?? a.capacity))
          .slice(0, Math.min(2, operational.length));

  const rawTargets = prepCandidates.map((station) => {
    const limit = Math.max(1, Math.min(station.capacity, level.unit.bikeLimit));
    const usableCap = Math.max(1, limit - (station.initialWorkers ?? 0));
    const maxPerStation =
      usableCap <= 3
        ? Math.max(1, usableCap - 1)
        : Math.max(1, Math.min(usableCap - 2, Math.round(usableCap * 0.82)));
    const desired = Math.max(1, Math.min(maxPerStation, Math.round(limit * 0.65)));
    return { stationId: station.id, minAvailable: desired, maxPerStation };
  });

  const targetBudget = Math.max(rawTargets.length, Math.floor(totalBikes * 0.72));
  const rawSum = rawTargets.reduce((sum, item) => sum + item.minAvailable, 0);
  const stationTargets =
    rawSum > targetBudget && rawSum > 0
      ? rawTargets.map((item) => ({
          stationId: item.stationId,
          minAvailable: Math.max(
            1,
            Math.min(item.maxPerStation, Math.floor((item.minAvailable * targetBudget) / rawSum)),
          ),
        }))
      : rawTargets.map((item) => ({
          stationId: item.stationId,
          minAvailable: item.minAvailable,
        }));

  const nightPrepTarget: NightPrepTarget | undefined =
    stationTargets.length > 0
      ? {
          summary:
            dorms.length > 0
              ? "趁深夜将车辆回收到宿舍区并清零低电，迎战明日早八潮汐"
              : "趁深夜将车辆回收到核心起始站并清零低电，迎战明日早高峰",
          stationTargets,
          maxLowBattery: 2,
        }
      : undefined;

  const endlessId = level.id.startsWith("endless-") ? level.id : `endless-${level.id}`;

  return {
    ...level,
    id: endlessId,
    subtitle: "无限跨日运营",
    startMinute: ENDLESS_DAY_START_MINUTE,
    endMinute: ENDLESS_DAY_START_MINUTE + MINUTES_PER_DAY,
    disableMaintenance: false,
    nightPrepTarget,
    demandWindows: cyclicWindows,
  };
}
