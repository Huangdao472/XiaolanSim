import type { GameEngineSnapshot, LevelConfig } from "../types/game";
import { parseLevelConfig } from "../content/loadLevel";

type Row = Record<string, unknown>;
const record = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const nonnegative = (v: unknown): v is number => finite(v) && v >= 0;
const integer = (v: unknown): v is number => nonnegative(v) && Number.isSafeInteger(v);
const text = (v: unknown): v is string => typeof v === "string";
const oneOf = (v: unknown, choices: unknown[]) => choices.includes(v);
const fields = (v: Row, keys: string[], check: (value: unknown) => boolean) => keys.every(k => check(v[k]));
const rows = (v: unknown, check: (row: Row) => boolean): boolean => Array.isArray(v) && v.every(x => record(x) && check(x));
const unique = (v: Row[]) => new Set(v.map(x => x.id)).size === v.length;
const route = (v: unknown) => Array.isArray(v) && v.length >= 2 && v.every(p => record(p) && finite(p.x) && finite(p.y));

/** Validate untrusted persisted data before either save loading or engine restore. */
export function isGameEngineSnapshot(value: unknown, level: LevelConfig): value is GameEngineSnapshot {
  try {
    if (!record(value) || value.version !== 1 || !record(value.state)) return false;
    const s = value.state;
    // Embedded configuration must be valid and exactly match the running map.
    if (s.level !== level) {
      parseLevelConfig(s.level);
      if (JSON.stringify(s.level) !== JSON.stringify(level)) return false;
    }
    const ids = new Set(level.stations.map(x => x.id));
    const stationId = (v: unknown) => text(v) && ids.has(v);
    const endlessRaw = s.endless;
    const validModifier = (m: unknown) =>
      record(m) &&
      oneOf(m.id, ["normal", "morning_assembly", "exam_week", "rain_rush", "campus_fair", "double_peak"]) &&
      text(m.name) &&
      text(m.description) &&
      finite(m.demandMultiplier) && (m.demandMultiplier as number) > 0 &&
      finite(m.batteryDrainMultiplier) && (m.batteryDrainMultiplier as number) > 0 &&
      finite(m.fareMultiplier) && (m.fareMultiplier as number) > 0;
    const hasEndless = endlessRaw !== undefined && endlessRaw !== null;
    if (hasEndless) {
      if (
        !record(endlessRaw) ||
        endlessRaw.enabled !== true ||
        !integer(endlessRaw.day) || (endlessRaw.day as number) < 1 ||
        !finite(endlessRaw.demandMultiplier) || (endlessRaw.demandMultiplier as number) <= 0 ||
        !validModifier(endlessRaw.currentModifier) ||
        !validModifier(endlessRaw.nextModifier) ||
        !fields(endlessRaw, ["purchasedTrucks", "purchasedWorkers", "truckCapacityBonus", "dayStartRides", "lastSettledDay"], integer) ||
        !fields(endlessRaw, ["dayStartRevenue", "dayStartWage", "dayPeakComplaint"], nonnegative) ||
        !rows(endlessRaw.history, (h) =>
          integer(h.day) &&
          oneOf(h.modifierId, ["normal", "morning_assembly", "exam_week", "rain_rush", "campus_fair", "double_peak"]) &&
          integer(h.ridesCompleted) &&
          fields(h, ["revenue", "wageSpent", "complianceBonus", "peakComplaint"], nonnegative),
        )
      ) {
        return false;
      }
    }
    const endless = hasEndless ? (endlessRaw as Row) : null;
    if (!fields(s, ["seed", "gameMinute", "funds"], finite) ||
      !fields(s, ["complaint", "complaintDangerMinutes", "compliance", "complaintsFromAbandonment", "cancelledWaitMinutes", "revenue", "wageSpent", "score"], nonnegative) ||
      !fields(s, ["ridesCompleted", "abandonedStudents", "complainedStudents", "stars"], integer) ||
      !oneOf(s.speed, [1, 2, 4]) || typeof s.paused !== "boolean" ||
      !oneOf(s.status, ["playing", "finished"]) || !oneOf(s.endReason, [null, "closing", "complaint", "bankruptcy"]) ||
      !oneOf(s.grade, [null, "S", "A", "B", "C"]) || s.stars as number > 5 ||
      (s.gameMinute as number) < level.startMinute ||
      (!endless && (s.gameMinute as number) > level.endMinute) ||
      (s.complaint as number) > 100 || (s.compliance as number) > 100) return false;
    if (!record(s.tutorial) || typeof s.tutorial.dispatchedBeforePeak !== "boolean" || typeof s.tutorial.sawPeak !== "boolean" || !integer(s.tutorial.bikesRelocated)) return false;
    const waitingIds = new Set<number>();
    if (!rows(s.stations, x => stationId(x.id) && fields(x, ["availableBikes", "lowBatteryBikes", "unavailableBikes", "waitingStudents", "assignedWorkers"], integer) &&
      fields(x, ["blockedReturning", "waitPressureMinutes"], nonnegative) &&
      rows(x.waitingQueue, q => integer(q.id) && !waitingIds.has(q.id) && !!waitingIds.add(q.id) && stationId(q.destinationId) && nonnegative(q.minutesWaiting)) &&
      (x.waitingQueue as unknown[]).length === x.waitingStudents)) return false;
    const stations = s.stations as Row[];
    if (stations.length !== ids.size || !unique(stations)) return false;
    const taskBase = (t: Row) => stationId(t.sourceId) && stationId(t.targetId) && nonnegative(t.phaseMinutesRemaining) && nonnegative(t.routeMinutes) && route(t.route);
    const unitBase = (x: Row) => text(x.id) && text(x.name) && stationId(x.stationId) && oneOf(x.status, ["idle", "busy"]) && ((x.status === "idle") === (x.task === null));
    const validLoop = (l: unknown) =>
      l === undefined ||
      l === null ||
      (record(l) &&
        stationId(l.sourceId) &&
        stationId(l.targetId) &&
        l.sourceId !== l.targetId &&
        integer(l.requestedCount) &&
        (l.requestedCount as number) > 0 &&
        integer(l.tripsCompleted) &&
        oneOf(l.status, ["active", "waiting_bikes", "waiting_space"]));
    if (!rows(s.units, x => unitBase(x) && x.type === "flatbed" && integer(x.capacity) && x.capacity > 0 && typeof x.wageCharged === "boolean" &&
      validLoop(x.loop) &&
      (x.task === null || (record(x.task) && taskBase(x.task) && oneOf(x.task.kind, ["empty", "transfer"]) && oneOf(x.task.phase, ["pickup", "loading", "moving", "unloading"]) &&
        (x.task.pickupFromId === undefined || stationId(x.task.pickupFromId)) &&
        fields(x.task, ["requestedCount", "loadedCount"], integer) && (x.task.loadedCount as number) <= x.capacity && (x.task.loadedCount as number) <= (x.task.requestedCount as number))))) return false;
    if (!rows(s.workers, x => unitBase(x) && (x.task === null || (record(x.task) && taskBase(x.task) && x.task.kind === "auto" && oneOf(x.task.phase, ["moving", "working"]))))) return false;
    const units = s.units as Row[], workers = s.workers as Row[];
    const expectedTrucks = level.unit.truckCount + (endless ? (endless.purchasedTrucks as number) : 0);
    const expectedWorkers = level.unit.workerCount + (endless ? (endless.purchasedWorkers as number) : 0);
    if (units.length !== expectedTrucks || workers.length !== expectedWorkers || !unique([...units, ...workers])) return false;
    for (const station of stations) {
      const count = workers.filter(w => (record(w.task) ? w.task.targetId : w.stationId) === station.id).length;
      if (count !== station.assignedWorkers) return false;
      const config = level.stations.find(x => x.id === station.id)!;
      if ((station.availableBikes as number) + (station.lowBatteryBikes as number) + (station.unavailableBikes as number) + count > Math.min(config.capacity, level.unit.bikeLimit)) return false;
    }
    if (!rows(s.trips, x => text(x.id) && stationId(x.fromId) && stationId(x.toId) && route(x.route) && finite(x.startedAt) && finite(x.arrivesAt) && x.arrivesAt >= x.startedAt && finite(x.batteryAtStart) && x.batteryAtStart >= 0 && x.batteryAtStart <= 1) || (s.trips as Row[]).length > 300 || !unique(s.trips as Row[])) return false;
    if (!rows(s.logs, x => integer(x.id) && finite(x.minute) && text(x.title) && text(x.detail) && oneOf(x.tone, ["info", "success", "warning", "danger"])) || !unique(s.logs as Row[])) return false;
    if (!rows(s.voices, x => integer(x.id) && finite(x.minute) && stationId(x.stationId) && fields(x, ["text", "emoji"], text) && oneOf(x.mood, ["positive", "neutral", "negative"])) || !unique(s.voices as Row[])) return false;
    if (!rows(s.issues, x => stationId(x.stationId) && oneOf(x.kind, ["wait_cancel", "return_block"]) && fields(x, ["affectedStudents", "affectedMinutes", "complaintAdded", "firstMinute", "lastMinute"], nonnegative))) return false;
    if (!integer(value.randomState) || value.randomState > 0xffffffff || !nonnegative(value.accumulatedRealMinutes) || !finite(value.nextVoiceMinute) || !fields(value, ["logSequence", "voiceSequence", "waitingSequence"], integer)) return false;
    const pairs = (v: unknown, keys: Set<string>, complete = false) => Array.isArray(v) && v.every(p => Array.isArray(p) && p.length === 2 && keys.has(p[0]) && nonnegative(p[1])) && new Set(v.map(p => p[0])).size === v.length && (!complete || v.length === keys.size);
    if (!pairs(value.demandAccumulators, ids, true) || !pairs(value.maintenanceCooldowns, new Set([...units, ...workers].map(x => x.id as string)))) return false;
    const maxId = (xs: Row[]) => Math.max(0, ...xs.map(x => x.id as number));
    return (value.logSequence as number) > maxId(s.logs as Row[]) && (value.voiceSequence as number) > maxId(s.voices as Row[]) && (value.waitingSequence as number) > Math.max(0, ...waitingIds);
  } catch {
    return false;
  }
}
