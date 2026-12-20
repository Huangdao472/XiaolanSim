import type { StationConfig, StationGlyph, StationKind, StationState } from "../types/game";

export function stationGlyph(station: Pick<StationConfig, "kind" | "glyph">): StationGlyph {
  if (station.glyph) return station.glyph;
  const fallback: Record<StationKind, StationGlyph> = {
    dormitory: "dormitory",
    teaching: "teaching",
    academy: "academy",
    study: "study",
    life: "food",
  };
  return fallback[station.kind];
}

export interface SupplyColorResult {
  fill: string;
  deep: string;
  pale: string;
  state: string;
  level: "calm" | "warning" | "danger";
  reason: "balanced" | "shortage" | "congestion";
}

const CALM: SupplyColorResult = {
  fill: "#1ea86b",
  deep: "#0f7a4d",
  pale: "#e2f7ec",
  state: "供需平稳",
  level: "calm",
  reason: "balanced",
};

const WARN_SHORTAGE: SupplyColorResult = {
  fill: "#e69819",
  deep: "#a86707",
  pale: "#fff3db",
  state: "借车偏紧",
  level: "warning",
  reason: "shortage",
};

const WARN_CONGESTION: SupplyColorResult = {
  fill: "#e69819",
  deep: "#a86707",
  pale: "#fff3db",
  state: "车位偏紧",
  level: "warning",
  reason: "congestion",
};

const DANGER_SHORTAGE: SupplyColorResult = {
  fill: "#e54e42",
  deep: "#ad2b22",
  pale: "#ffe8e5",
  state: "急缺补车",
  level: "danger",
  reason: "shortage",
};

const DANGER_CONGESTION: SupplyColorResult = {
  fill: "#e54e42",
  deep: "#ad2b22",
  pale: "#ffe8e5",
  state: "满位受阻",
  level: "danger",
  reason: "congestion",
};

export interface StationDemandContext {
  /** Expected departing riders per game minute at this station. */
  outflowRate: number;
  /** Expected arriving riders per game minute at this station. */
  inflowRate: number;
}

/**
 * Computes demand-aware station indicator color rather than raw stock ratio:
 * - High departure demand + insufficient available bikes -> shortage warning/danger.
 * - High return demand + insufficient free parking slots -> congestion warning/danger.
 * - Low or well-matched demand stays calm green even when absolute stock is small or large.
 */
export function stationDemandColor(
  station: Pick<
    StationState,
    | "availableBikes"
    | "lowBatteryBikes"
    | "unavailableBikes"
    | "assignedWorkers"
    | "waitingStudents"
    | "blockedReturning"
    | "waitPressureMinutes"
  >,
  capacity: number,
  demand?: StationDemandContext | null,
): SupplyColorResult {
  const safeCap = Math.max(1, capacity);
  const occupied =
    (station.availableBikes ?? 0) +
    (station.lowBatteryBikes ?? 0) +
    (station.unavailableBikes ?? 0) +
    (station.assignedWorkers ?? 0);
  const freeSlots = Math.max(0, safeCap - occupied);
  const waiting = station.waitingStudents ?? 0;
  const blocked = station.blockedReturning ?? 0;
  const waitMin = station.waitPressureMinutes ?? 0;

  const outRate = Math.max(0, demand?.outflowRate ?? 0);
  const inRate = Math.max(0, demand?.inflowRate ?? 0);

  // Lookahead window (~14 game minutes) for proactive dispatching before congestion hits.
  const expectedOut = outRate * 14 + waiting;
  const expectedIn = inRate * 14 + blocked;

  const shortageDanger =
    waiting >= 4 ||
    waitMin >= 4 ||
    (outRate > 0.08 && expectedOut >= 3 && station.availableBikes < Math.max(3, expectedOut * 0.42));

  const congestionDanger =
    blocked >= 2 ||
    (inRate > 0.08 && expectedIn >= 3 && freeSlots < Math.max(2, expectedIn * 0.35));

  if (shortageDanger) return DANGER_SHORTAGE;
  if (congestionDanger) return DANGER_CONGESTION;

  const shortageWarn =
    waiting > 0 ||
    (outRate > 0.06 && expectedOut >= 2 && station.availableBikes < Math.max(5, expectedOut * 0.92));

  const congestionWarn =
    blocked > 0 ||
    (inRate > 0.06 && expectedIn >= 2 && freeSlots < Math.max(4, expectedIn * 0.85));

  if (shortageWarn) return WARN_SHORTAGE;
  if (congestionWarn) return WARN_CONGESTION;

  return CALM;
}

/** Fallback ratio helper retained for legacy callers without demand context. */
export function supplyColor(available: number, capacity: number): SupplyColorResult {
  const ratio = available / Math.max(1, capacity);
  if (ratio >= 0.5) return CALM;
  if (ratio >= 0.22) return WARN_SHORTAGE;
  return DANGER_SHORTAGE;
}
