import type {
  DemandFlowConfig,
  DemandSourceRule,
  DemandWindow,
  LevelConfig,
  StationConfig,
  StationKind,
  StationKindWeights,
} from "../types/game";

export const stationKinds: StationKind[] = [
  "dormitory",
  "teaching",
  "academy",
  "study",
  "life",
];

export const stationKindLabels: Record<StationKind, string> = {
  dormitory: "宿舍区",
  teaching: "教学区",
  academy: "学院楼",
  study: "自习区",
  life: "生活区",
};

export const stationKindFunctions: Record<StationKind, string> = {
  dormitory: "主要产生早间、午间和晚间出发客流",
  teaching: "主要承接上课客流，并在课间产生回流",
  academy: "承接课程与实验人流，可参与双向潮汐",
  study: "承接自习、午后和闭馆时段的集中流动",
  life: "承接餐饮、快递、校门等日常服务客流",
};

const EPSILON = 1e-9;

export interface ResolvedDemandWeights {
  semantic: boolean;
  originWeights: Record<string, number>;
  destinationWeights: Record<string, number>;
}

function positiveFinite(value: unknown, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function normalizeWeights(weights: Record<string, number>) {
  const entries = Object.entries(weights).filter(([, weight]) => positiveFinite(weight) > 0);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  if (total <= EPSILON) return {};
  return Object.fromEntries(entries.map(([id, weight]) => [id, weight / total]));
}

export function stationPopulation(station: StationConfig) {
  return Math.max(
    0,
    typeof station.population === "number" && Number.isFinite(station.population)
      ? station.population
      : station.capacity,
  );
}

export function normalizeKindWeights(weights: StationKindWeights) {
  const next: StationKindWeights = {};
  for (const kind of stationKinds) {
    const weight = positiveFinite(weights[kind]);
    if (weight > 0) next[kind] = weight;
  }
  return normalizeWeights(next as Record<StationKind, number>) as StationKindWeights;
}

function stationsForKind(level: LevelConfig, kind: StationKind, excludedId?: string) {
  return level.stations.filter(
    (station) =>
      station.kind === kind &&
      !station.isIntersection &&
      station.id !== excludedId &&
      stationPopulation(station) > 0,
  );
}

function sourceRuleFor(window: DemandWindow, kind: StationKind) {
  return window.flow?.sources.find((source) => source.kind === kind);
}

export function resolveOriginWeights(level: LevelConfig, window: DemandWindow) {
  const sourceEntries = (window.flow?.sources ?? []).flatMap((source) => {
    const stations = stationsForKind(level, source.kind);
    const population = stations.reduce((sum, station) => sum + stationPopulation(station), 0);
    const hasDestination = Object.values(source.destinationKindWeights).some(
      (weight) => positiveFinite(weight) > 0,
    );
    return positiveFinite(source.share) > 0 && population > 0 && hasDestination
      ? [{ source, stations, population }]
      : [];
  });
  const shareTotal = sourceEntries.reduce((sum, entry) => sum + entry.source.share, 0);
  if (shareTotal > EPSILON) {
    const originWeights: Record<string, number> = {};
    for (const { source, stations, population } of sourceEntries) {
      for (const station of stations) {
        originWeights[station.id] =
          (source.share / shareTotal) * (stationPopulation(station) / population);
      }
    }
    return normalizeWeights(originWeights);
  }
  return normalizeWeights(Object.fromEntries(Object.entries(window.originWeights ?? {}).filter(([id]) => !level.stations.find((station) => station.id === id)?.isIntersection)));
}

export function resolveDestinationKindWeights(
  level: LevelConfig,
  window: DemandWindow,
  fromStationId: string,
) {
  const from = level.stations.find((station) => station.id === fromStationId);
  if (!from || from.isIntersection) return {};
  const source = sourceRuleFor(window, from.kind);
  if (!source) return {};

  const available: StationKindWeights = {};
  for (const kind of stationKinds) {
    const weight = positiveFinite(source.destinationKindWeights[kind]);
    if (weight > 0 && stationsForKind(level, kind, fromStationId).length > 0) {
      available[kind] = weight;
    }
  }
  return normalizeKindWeights(available);
}

function semanticDestinationWeights(
  level: LevelConfig,
  window: DemandWindow,
  originWeights: Record<string, number>,
) {
  const result: Record<string, number> = {};
  for (const [originId, originWeight] of Object.entries(originWeights)) {
    const kindWeights = resolveDestinationKindWeights(level, window, originId);
    for (const [kind, kindWeight] of Object.entries(kindWeights) as Array<
      [StationKind, number]
    >) {
      const stations = stationsForKind(level, kind, originId);
      const population = stations.reduce((sum, station) => sum + stationPopulation(station), 0);
      if (population <= EPSILON) continue;
      for (const station of stations) {
        result[station.id] =
          (result[station.id] ?? 0) +
          originWeight * kindWeight * (stationPopulation(station) / population);
      }
    }
  }
  return normalizeWeights(result);
}

export function resolveDemandWeights(
  level: LevelConfig,
  window: DemandWindow,
): ResolvedDemandWeights {
  const semantic = Boolean(window.flow?.sources?.length);
  const originWeights = resolveOriginWeights(level, window);
  return {
    semantic,
    originWeights,
    destinationWeights: semantic
      ? semanticDestinationWeights(level, window, originWeights)
      : normalizeWeights(Object.fromEntries(Object.entries(window.destinationWeights ?? {}).filter(([id]) => !level.stations.find((station) => station.id === id)?.isIntersection))),
  };
}

function categoryWeights(
  level: LevelConfig,
  weights: Record<string, number> | undefined,
) {
  const result: StationKindWeights = {};
  for (const [stationId, weight] of Object.entries(weights ?? {})) {
    const station = level.stations.find((candidate) => candidate.id === stationId);
    if (!station || positiveFinite(weight) <= 0) continue;
    result[station.kind] = (result[station.kind] ?? 0) + weight;
  }
  return normalizeKindWeights(result);
}

export function inferFlowConfig(level: LevelConfig, window: DemandWindow): DemandFlowConfig {
  if (window.flow?.sources.length) {
    return structuredClone(window.flow);
  }
  const originShares = categoryWeights(level, window.originWeights);
  const destinationKindWeights = categoryWeights(level, window.destinationWeights);
  if (Object.keys(originShares).length === 0 || Object.keys(destinationKindWeights).length === 0) {
    return defaultFlowConfig(window);
  }
  return {
    sources: stationKinds.map((kind) => ({
      kind,
      share: originShares[kind] ?? 0,
      destinationKindWeights: { ...destinationKindWeights },
    })),
  };
}

function sourceRule(
  kind: StationKind,
  share: number,
  destinations: StationKindWeights,
): DemandSourceRule {
  return { kind, share, destinationKindWeights: destinations };
}

export function defaultFlowConfig(window: DemandWindow): DemandFlowConfig {
  const minute = ((window.startMinute % 1440) + 1440) % 1440;
  if (minute < 480) {
    const dormitoryDestinations = { teaching: 0.42, academy: 0.28, study: 0.2, life: 0.1 };
    const returnDestinations = { study: 0.15, life: 0.85 };
    return {
      sources: [
        sourceRule("dormitory", 0.72, dormitoryDestinations),
        sourceRule("teaching", 0.08, returnDestinations),
        sourceRule("academy", 0.04, returnDestinations),
        sourceRule("study", 0.06, { teaching: 0.35, academy: 0.3, life: 0.2, dormitory: 0.15 }),
        sourceRule("life", 0.1, { teaching: 0.3, academy: 0.2, study: 0.2, dormitory: 0.3 }),
      ],
    };
  }
  if (minute < 690) {
    const dormitoryDestinations = { teaching: 0.42, academy: 0.28, study: 0.2, life: 0.1 };
    const returnDestinations = { study: 0.15, life: 0.85 };
    return {
      sources: [
        sourceRule("dormitory", 0.72, dormitoryDestinations),
        sourceRule("teaching", 0.08, returnDestinations),
        sourceRule("academy", 0.04, returnDestinations),
        sourceRule("study", 0.06, { teaching: 0.35, academy: 0.3, life: 0.2, dormitory: 0.15 }),
        sourceRule("life", 0.1, { teaching: 0.3, academy: 0.2, study: 0.2, dormitory: 0.3 }),
      ],
    };
  }
  if (minute < 810) {
    const destinations = { life: 0.55, dormitory: 0.2, study: 0.25 };
    return {
      sources: [
        sourceRule("academy", 0.55, destinations),
        sourceRule("teaching", 0.2, destinations),
        sourceRule("life", 0.15, destinations),
        sourceRule("study", 0.1, destinations),
        sourceRule("dormitory", 0, destinations),
      ],
    };
  }
  if (minute < 1050) {
    const destinations = { academy: 0.4, study: 0.35, teaching: 0.15, life: 0.1 };
    return {
      sources: [
        sourceRule("academy", 0.55, destinations),
        sourceRule("teaching", 0.2, destinations),
        sourceRule("study", 0.15, destinations),
        sourceRule("life", 0.1, destinations),
        sourceRule("dormitory", 0, destinations),
      ],
    };
  }
  if (minute < 1170) {
    const destinations = { life: 0.4, dormitory: 0.3, study: 0.3 };
    return {
      sources: [
        sourceRule("academy", 0.5, destinations),
        sourceRule("study", 0.2, destinations),
        sourceRule("teaching", 0.15, destinations),
        sourceRule("life", 0.15, destinations),
        sourceRule("dormitory", 0, destinations),
      ],
    };
  }
  const destinations = minute < 1350
    ? { dormitory: 0.7, life: 0.2, study: 0.1 }
    : { dormitory: 0.85, life: 0.15 };
  return {
    sources: [
      sourceRule("study", 0.55, destinations),
      sourceRule("academy", 0.25, destinations),
      sourceRule("teaching", 0.12, destinations),
      sourceRule("life", 0.08, destinations),
      sourceRule("dormitory", 0, destinations),
    ],
  };
}
