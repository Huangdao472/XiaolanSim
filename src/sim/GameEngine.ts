import type {
  DemandWindow,
  DispatchUnitState,
  DispatchResult,
  GameEngineOptions,
  GameLog,
  GameEngineSnapshot,
  GameSpeed,
  GameState,
  IssueKind,
  LevelConfig,
  MaintenanceTaskKind,
  PathResult,
  StationState,
  StationKind,
  StudentVoice,
  TripVisual,
  WorkerUnitState,
} from "../types/game";
import { formatDayTime, getMinuteOfDay, MINUTES_PER_DAY } from "../lib/format";
import {
  createInitialEndlessState,
  ENDLESS_DAY_START_MINUTE,
  ENDLESS_MAX_TRUCKS,
  ENDLESS_MAX_WORKERS,
  endlessDemandMultiplierForDay,
  rollEndlessModifier,
} from "./endless";
import { isGameEngineSnapshot } from "./snapshot";
import { studentVoiceLines } from "../content/studentVoices";
import { findShortestPath, pathTravelMinutes, scaleTimedRouteSegments } from "./pathfinding";
import { createRandom, type SeededRandom } from "./random";
import {
  resolveDemandWeights,
  resolveDestinationKindWeights,
  resolveOriginWeights,
  stationPopulation,
} from "./personFlow";

const MAX_TRIPS = 300;
const MAX_LOGS = 60;
export const WAIT_CANCEL_MINUTES = 8;
const REAL_SECONDS_TO_GAME_MINUTES = 0.65;
export const MAX_TRANSFER_QUANTITY = 20;
const TRUCK_ROUTE_BASE_FACTOR = 0.74;
const TRUCK_ROUTE_LOAD_FACTOR = 0.21;
const TRUCK_LOADING_BASE_MINUTES = 0.2;
const TRUCK_LOADING_LOAD_MINUTES = 0.45;
const TRUCK_UNLOADING_BASE_MINUTES = 0.18;
const TRUCK_UNLOADING_LOAD_MINUTES = 0.32;
const MAINTENANCE_SERVICE_LIMIT = 8;
const MAINTENANCE_WORK_MINUTES = 0.65;
const SCORE_SCALE = 1000;

function gradeForScore(score: number): "S" | "A" | "B" | "C" {
  if (score >= 90 * SCORE_SCALE) return "S";
  if (score >= 75 * SCORE_SCALE) return "A";
  if (score >= 60 * SCORE_SCALE) return "B";
  return "C";
}

function rounded(value: number, digits = 1) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function cargoRatio(quantity: number) {
  return Math.max(0, Math.min(1, quantity / MAX_TRANSFER_QUANTITY));
}

function truckRouteMinutes(baseMinutes: number, quantity: number) {
  return Math.max(
    0.4,
    baseMinutes *
      (TRUCK_ROUTE_BASE_FACTOR + cargoRatio(quantity) * TRUCK_ROUTE_LOAD_FACTOR),
  );
}

function truckLoadingMinutes(quantity: number) {
  return TRUCK_LOADING_BASE_MINUTES + cargoRatio(quantity) * TRUCK_LOADING_LOAD_MINUTES;
}

function truckUnloadingMinutes(quantity: number) {
  return TRUCK_UNLOADING_BASE_MINUTES + cargoRatio(quantity) * TRUCK_UNLOADING_LOAD_MINUTES;
}

export function stationOccupancy(station: StationState) {
  return station.availableBikes + station.lowBatteryBikes + station.unavailableBikes +
    station.assignedWorkers;
}

export function stationBikeLimit(level: LevelConfig, stationId: string) {
  const station = level.stations.find((item) => item.id === stationId);
  if (station?.isIntersection) return 0;
  return Math.max(1, Math.min(station?.capacity ?? 1, level.unit.bikeLimit));
}

export interface NightPrepProgress {
  active: boolean;
  windowLabel: string;
  wakeMinute: number;
  remainingMinutes: number;
  summary: string;
  stations: Array<{
    stationId: string;
    shortName: string;
    available: number;
    target: number;
    met: boolean;
  }>;
  totalLowBattery: number;
  maxLowBattery: number | null;
  lowBatteryMet: boolean;
  allMet: boolean;
}

export interface NightPrepSkipResult {
  ok: boolean;
  message: string;
  fromMinute: number;
  toMinute: number;
  bikesRelocated: number;
}

export class GameEngine {
  private state: GameState;
  private random: SeededRandom;
  private accumulatedRealMinutes = 0;
  private demandAccumulators = new Map<string, number>();
  private logSequence = 1;
  private voiceSequence = 1;
  private waitingSequence = 1;
  private nextVoiceMinute: number;
  private debugJumping = false;
  private pathCacheMinute = -1;
  private pathCache = new Map<string, PathResult | null>();
  private maintenanceCooldowns = new Map<string, number>();

  constructor(level: LevelConfig, seed = Date.now() % 100000, options?: GameEngineOptions) {
    this.random = createRandom(seed);
    this.nextVoiceMinute = level.startMinute + 6;
    const clonedLevel = structuredClone(level);
    const endlessState = options?.endless
      ? createInitialEndlessState(() => this.random.next(), options.initialDay ?? 1)
      : undefined;
    const operationalStations = clonedLevel.stations.filter((station) => !station.isIntersection);
    const fallbackStationId = operationalStations[0]?.id ?? clonedLevel.unit.truckStartStationId;
    const hasTruckAllocations = operationalStations.some(
      (station) => station.initialTrucks !== undefined,
    );
    const truckStartStations = hasTruckAllocations
      ? operationalStations.flatMap((station) =>
          Array.from({ length: station.initialTrucks ?? 0 }, () => station.id),
        )
      : Array.from(
          { length: clonedLevel.unit.truckCount },
          () => clonedLevel.unit.truckStartStationId,
        ).map((stationId) => clonedLevel.stations.find((station) => station.id === stationId)?.isIntersection ? fallbackStationId : stationId);
    while (truckStartStations.length < clonedLevel.unit.truckCount) {
      truckStartStations.push(fallbackStationId);
    }
    const hasWorkerAllocations = operationalStations.some(
      (station) => station.initialWorkers !== undefined,
    );
    const workerStartStations = hasWorkerAllocations
      ? operationalStations.flatMap((station) =>
          Array.from({ length: station.initialWorkers ?? 0 }, () => station.id),
        )
      : Array.from(
          { length: clonedLevel.unit.workerCount },
          () => clonedLevel.unit.truckStartStationId,
        ).map((stationId) => clonedLevel.stations.find((station) => station.id === stationId)?.isIntersection ? fallbackStationId : stationId);
    while (workerStartStations.length < clonedLevel.unit.workerCount) {
      workerStartStations.push(fallbackStationId);
    }
    const workers: WorkerUnitState[] = Array.from(
      { length: workerStartStations.length },
      (_, index) => ({
        id: `worker-${String(index + 1).padStart(2, "0")}`,
        name: `维修工 ${String(index + 1).padStart(2, "0")}`,
        stationId: workerStartStations[index] ?? clonedLevel.unit.truckStartStationId,
        status: "idle",
        task: null,
      }),
    );
    this.state = {
      level: clonedLevel,
      seed,
      gameMinute: level.startMinute,
      speed: 1,
      paused: false,
      status: "playing",
      funds: level.startingFunds,
      complaint: 0,
      complaintDangerMinutes: 0,
      compliance: 100,
      stations: clonedLevel.stations.map((station) => {
        const limit = stationBikeLimit(clonedLevel, station.id);
        const assignedWorkers = workers.filter((worker) => worker.stationId === station.id).length;
        const bikeCapacity = Math.max(0, limit - assignedWorkers);
        const availableBikes = Math.min(bikeCapacity, station.initialAvailable);
        const lowBatteryBikes = clonedLevel.disableMaintenance
          ? 0
          : Math.min(
              bikeCapacity - availableBikes,
              station.initialLowBattery,
            );
        return {
          id: station.id,
          availableBikes,
          lowBatteryBikes,
          unavailableBikes: Math.min(
            bikeCapacity - availableBikes - lowBatteryBikes,
            station.initialUnavailable,
          ),
          waitingStudents: 0,
          blockedReturning: 0,
          waitPressureMinutes: 0,
          waitingQueue: [],
          assignedWorkers,
        };
      }),
      units: truckStartStations.map((stationId, index) => ({
        id: `truck-${String(index + 1).padStart(2, "0")}`,
        name: clonedLevel.unit.truckCount === 1
          ? clonedLevel.unit.truckName
          : `${clonedLevel.unit.truckName.replace(/\s*\d+$/, "")} ${String(index + 1).padStart(2, "0")}`,
        type: "flatbed" as const,
        stationId,
        capacity: clonedLevel.unit.truckCapacity,
        status: "idle" as const,
        task: null,
        loop: null,
        wageCharged: false,
      })),
      workers,
      trips: [],
      logs: [],
      voices: [],
      ridesCompleted: 0,
      abandonedStudents: 0,
      complainedStudents: 0,
      complaintsFromAbandonment: 0,
      cancelledWaitMinutes: 0,
      revenue: 0,
      wageSpent: 0,
      tutorial: {
        dispatchedBeforePeak: false,
        bikesRelocated: 0,
        sawPeak: false,
      },
      issues: [],
      endReason: null,
      score: 0,
      stars: 0,
      grade: null,
      ...(endlessState ? { endless: endlessState } : {}),
    };
    for (const station of clonedLevel.stations) this.demandAccumulators.set(station.id, 0);
    for (const station of clonedLevel.stations) this.enqueueStudents(station.id, station.initialWaiting);
    this.log("info", "关卡开始", clonedLevel.tutorial.goal);
  }

  getState() {
    return this.state;
  }

  toSnapshot(): GameEngineSnapshot {
    return {
      version: 1,
      state: structuredClone(this.state),
      randomState: this.random.snapshot(),
      accumulatedRealMinutes: this.accumulatedRealMinutes,
      demandAccumulators: [...this.demandAccumulators.entries()],
      logSequence: this.logSequence,
      voiceSequence: this.voiceSequence,
      waitingSequence: this.waitingSequence,
      nextVoiceMinute: this.nextVoiceMinute,
      maintenanceCooldowns: [...this.maintenanceCooldowns.entries()],
    };
  }

  restoreSnapshot(snapshot: GameEngineSnapshot) {
    // Prepare every fallible operation before committing any engine state.
    if (!isGameEngineSnapshot(snapshot, this.state.level)) return false;
    let candidate: GameEngineSnapshot;
    try {
      candidate = structuredClone(snapshot);
    } catch {
      return false;
    }
    const random = createRandom(0);
    random.restore(candidate.randomState);
    const demandAccumulators = new Map(candidate.demandAccumulators);
    const maintenanceCooldowns = new Map(candidate.maintenanceCooldowns);
    this.state = candidate.state;
    this.random = random;
    this.accumulatedRealMinutes = candidate.accumulatedRealMinutes;
    this.demandAccumulators = demandAccumulators;
    this.logSequence = candidate.logSequence;
    this.voiceSequence = candidate.voiceSequence;
    this.waitingSequence = candidate.waitingSequence;
    this.nextVoiceMinute = candidate.nextVoiceMinute;
    this.maintenanceCooldowns = maintenanceCooldowns;
    this.debugJumping = false;
    this.pathCacheMinute = -1;
    this.pathCache.clear();
    return true;
  }

  getRenderMinute() {
    const raw = this.state.gameMinute + Math.max(0, this.accumulatedRealMinutes);
    return this.state.endless?.enabled ? raw : Math.min(this.state.level.endMinute, raw);
  }

  getStation(stationId: string) {
    return this.state.stations.find((station) => station.id === stationId);
  }

  getConfig(stationId: string) {
    return this.state.level.stations.find((station) => station.id === stationId);
  }

  getUnit(unitId?: string) {
    return unitId
      ? this.state.units.find((unit) => unit.id === unitId)
      : this.state.units[0];
  }

  getWorker(workerId?: string) {
    return workerId
      ? this.state.workers.find((worker) => worker.id === workerId)
      : this.state.workers[0];
  }

  getPathCacheSize() {
    return this.pathCache.size;
  }

  private getPath(fromId: string, toId: string) {
    const minute = Math.floor(this.state.gameMinute);
    if (minute !== this.pathCacheMinute) {
      this.pathCacheMinute = minute;
      this.pathCache.clear();
    }
    const key = `${fromId}>${toId}`;
    if (this.pathCache.has(key)) return this.pathCache.get(key) ?? null;
    const path = findShortestPath(this.state.level, fromId, toId, this.state.gameMinute);
    this.pathCache.set(key, path);
    return path;
  }

  getCurrentWindow(): DemandWindow | null {
    if (this.state.endless?.enabled) {
      const mod = getMinuteOfDay(this.state.gameMinute);
      let current: DemandWindow | null = null;
      let currentStart = -1;
      for (const window of this.state.level.demandWindows) {
        const span = Math.min(MINUTES_PER_DAY, Math.max(0, window.endMinute - window.startMinute));
        if (span <= 0) continue;
        const start = getMinuteOfDay(window.startMinute);
        const end = start + span;
        const active =
          end <= MINUTES_PER_DAY
            ? mod >= start && mod < end
            : mod >= start || mod < end % MINUTES_PER_DAY;
        if (active && (!current || start >= currentStart)) {
          current = window;
          currentStart = start;
        }
      }
      return current;
    }
    let current: DemandWindow | null = null;
    for (const window of this.state.level.demandWindows) {
      if (
        this.state.gameMinute >= window.startMinute &&
        this.state.gameMinute < window.endMinute &&
        (!current || window.startMinute >= current.startMinute)
      ) {
        current = window;
      }
    }
    return current;
  }

  isInNightPrep(): boolean {
    return this.getCurrentWindow()?.phaseKind === "night_prep";
  }

  getNightPrepProgress(): NightPrepProgress | null {
    const current = this.getCurrentWindow();
    if (!current || current.phaseKind !== "night_prep") return null;

    let wakeMinute = current.endMinute;
    if (this.state.endless?.enabled) {
      const span = Math.min(MINUTES_PER_DAY, Math.max(0, current.endMinute - current.startMinute));
      const mod = getMinuteOfDay(this.state.gameMinute);
      const startMod = getMinuteOfDay(current.startMinute);
      const elapsed = (mod - startMod + MINUTES_PER_DAY) % MINUTES_PER_DAY;
      const remaining = Math.max(0, span - elapsed);
      wakeMinute = Math.round((this.state.gameMinute + remaining) * 10) / 10;
    }

    const target = this.state.level.nightPrepTarget;
    const stations = (target?.stationTargets ?? []).map((item) => {
      const st = this.getStation(item.stationId);
      const cfg = this.getConfig(item.stationId);
      const available = st?.availableBikes ?? 0;
      return {
        stationId: item.stationId,
        shortName: cfg?.shortName ?? item.stationId,
        available,
        target: item.minAvailable,
        met: available >= item.minAvailable,
      };
    });
    const totalLowBattery = this.state.stations.reduce(
      (sum, station) => sum + station.lowBatteryBikes,
      0,
    );
    const maxLowBattery = target?.maxLowBattery ?? null;
    const lowBatteryMet = maxLowBattery === null || totalLowBattery <= maxLowBattery;
    const allMet = stations.every((item) => item.met) && lowBatteryMet;

    return {
      active: true,
      windowLabel: current.label,
      wakeMinute,
      remainingMinutes: Math.max(0, wakeMinute - this.state.gameMinute),
      summary: target?.summary ?? "利用深夜零拥堵时段完成车辆预置与低电补电",
      stations,
      totalLowBattery,
      maxLowBattery,
      lowBatteryMet,
      allMet,
    };
  }

  fastForwardNightPrep(): NightPrepSkipResult {
    const fromMinute = this.state.gameMinute;
    if (this.state.status !== "playing") {
      return { ok: false, message: "本局已经结束", fromMinute, toMinute: fromMinute, bikesRelocated: 0 };
    }
    const progress = this.getNightPrepProgress();
    if (!progress) {
      return { ok: false, message: "当前不在夜间预置窗口", fromMinute, toMinute: fromMinute, bikesRelocated: 0 };
    }
    const beforeRelocated = this.state.tutorial.bikesRelocated;
    const delta = Math.max(0, progress.wakeMinute - this.state.gameMinute);
    if (delta > 0) {
      this.advanceGameMinutes(delta);
    }
    if (
      this.state.status === "playing" &&
      this.state.gameMinute < progress.wakeMinute &&
      progress.wakeMinute - this.state.gameMinute < 1e-3
    ) {
      const prevMinute = this.state.gameMinute;
      this.state.gameMinute = progress.wakeMinute;
      if (this.state.endless?.enabled) {
        this.settleEndlessDayIfNeeded(prevMinute, this.state.gameMinute);
      }
    }
    this.accumulatedRealMinutes = 0;
    const toMinute = this.state.gameMinute;
    const relocated = Math.max(0, this.state.tutorial.bikesRelocated - beforeRelocated);
    const timeLabel = formatDayTime(
      toMinute,
      this.state.level.startMinute,
      Boolean(this.state.endless?.enabled),
    );
    this.log(
      "success",
      "夜间预置结束",
      `已推进至 ${timeLabel}，准备迎接晨间潮汐高峰。`,
    );
    return {
      ok: true,
      message: `已进入 ${timeLabel} 晨间运营`,
      fromMinute,
      toMinute,
      bikesRelocated: relocated,
    };
  }

  addTruckAtStation(stationId: string, cost = 0): DispatchResult {
    if (this.state.status !== "playing") return { ok: false, message: "本局已经结束" };
    if (this.state.units.length >= ENDLESS_MAX_TRUCKS) {
      return { ok: false, message: `拖车数量已达上限（${ENDLESS_MAX_TRUCKS} 辆）` };
    }
    const config = this.getConfig(stationId);
    if (!config || config.isIntersection) return { ok: false, message: "目标站点无效" };
    if (cost > 0 && this.state.funds < cost) return { ok: false, message: "运营资金不足" };
    if (cost > 0) this.state.funds -= cost;
    const nextIndex = this.state.units.length + 1;
    const baseName = this.state.level.unit.truckName.replace(/\s*\d+$/, "");
    const capacity =
      this.state.level.unit.truckCapacity + (this.state.endless?.truckCapacityBonus ?? 0);
    const unit: DispatchUnitState = {
      id: `truck-${String(nextIndex).padStart(2, "0")}`,
      name: `${baseName} ${String(nextIndex).padStart(2, "0")}`,
      type: "flatbed",
      stationId,
      capacity,
      status: "idle",
      task: null,
      loop: null,
      wageCharged: false,
    };
    this.state.units.push(unit);
    if (this.state.endless) this.state.endless.purchasedTrucks += 1;
    this.log("success", "车队扩编", `${unit.name} 已部署至${config.shortName}待命。`);
    return { ok: true, message: `${unit.name} 已入驻 ${config.shortName}`, unitId: unit.id };
  }

  addWorkerAtStation(stationId: string, cost = 0): DispatchResult {
    if (this.state.status !== "playing") return { ok: false, message: "本局已经结束" };
    if (this.state.workers.length >= ENDLESS_MAX_WORKERS) {
      return { ok: false, message: `维修工人已达上限（${ENDLESS_MAX_WORKERS} 名）` };
    }
    const station = this.getStation(stationId);
    const config = this.getConfig(stationId);
    if (!station || !config || config.isIntersection) return { ok: false, message: "目标站点无效" };
    if (stationOccupancy(station) >= stationBikeLimit(this.state.level, stationId)) {
      return { ok: false, message: `${config.shortName}车位已满，无法新驻工人` };
    }
    if (cost > 0 && this.state.funds < cost) return { ok: false, message: "运营资金不足" };
    if (cost > 0) this.state.funds -= cost;
    const nextIndex = this.state.workers.length + 1;
    const worker: WorkerUnitState = {
      id: `worker-${String(nextIndex).padStart(2, "0")}`,
      name: `维修工 ${String(nextIndex).padStart(2, "0")}`,
      stationId,
      status: "idle",
      task: null,
    };
    station.assignedWorkers += 1;
    this.state.workers.push(worker);
    if (this.state.endless) this.state.endless.purchasedWorkers += 1;
    this.log("success", "维保扩编", `${worker.name} 已入驻${config.shortName}值守。`);
    return { ok: true, message: `${worker.name} 已入驻 ${config.shortName}`, workerId: worker.id };
  }

  upgradeTruckCapacity(delta: number, cost = 0): DispatchResult {
    if (this.state.status !== "playing") return { ok: false, message: "本局已经结束" };
    const increment = Math.floor(delta);
    if (!Number.isFinite(increment) || increment <= 0) {
      return { ok: false, message: "扩容增量无效" };
    }
    if (cost > 0 && this.state.funds < cost) return { ok: false, message: "运营资金不足" };
    if (cost > 0) this.state.funds -= cost;
    for (const unit of this.state.units) {
      unit.capacity += increment;
    }
    if (this.state.endless) this.state.endless.truckCapacityBonus += increment;
    const newCap =
      this.state.units[0]?.capacity ??
      this.state.level.unit.truckCapacity + (this.state.endless?.truckCapacityBonus ?? 0);
    this.log("success", "拖车扩容完成", `全队平板车载量提升至 ${newCap} 辆。`);
    return { ok: true, message: `拖车载量升至 ${newCap} 辆`, count: newCap };
  }

  finishEndlessRun() {
    if (!this.state.endless?.enabled || this.state.status !== "playing") return;
    this.finish("closing");
  }

  getDemandWeights() {
    const window = this.getCurrentWindow();
    return window
      ? resolveDemandWeights(this.state.level, window)
      : { semantic: false, originWeights: {}, destinationWeights: {} };
  }

  setSpeed(speed: GameSpeed) {
    this.state.speed = speed;
  }

  togglePause() {
    if (this.state.status !== "playing") return;
    this.state.paused = !this.state.paused;
  }

  setPaused(paused: boolean) {
    if (this.state.status !== "playing") return;
    this.state.paused = paused;
  }

  advanceReal(realSeconds: number) {
    if (this.state.status !== "playing" || this.state.paused) return;
    this.accumulatedRealMinutes +=
      Math.min(realSeconds, 0.25) * REAL_SECONDS_TO_GAME_MINUTES * this.state.speed;
    const step = this.state.level.simulationStepMinutes;
    let safety = 0;
    while (this.accumulatedRealMinutes >= step && safety < 100) {
      this.simulateStep(step);
      this.accumulatedRealMinutes -= step;
      safety += 1;
    }
  }

  advanceGameMinutes(minutes: number) {
    const step = this.state.level.simulationStepMinutes;
    let remaining = Math.max(0, minutes);
    let safety = 0;
    while (remaining > 0 && safety < 30000 && this.state.status === "playing") {
      const delta = Math.min(step, remaining);
      this.simulateStep(delta);
      remaining -= delta;
      safety += 1;
    }
  }

  jumpTo(gameMinute: number) {
    if (this.state.status !== "playing") return;
    const upper = this.state.endless?.enabled
      ? Math.max(gameMinute, this.state.gameMinute)
      : this.state.level.endMinute;
    const target = Math.max(this.state.gameMinute, Math.min(gameMinute, upper));
    this.state.paused = false;
    this.debugJumping = true;
    try {
      this.advanceGameMinutes(target - this.state.gameMinute);
    } finally {
      this.debugJumping = false;
    }
    if (this.state.status === "playing" && this.state.gameMinute < target) {
      this.state.gameMinute = target;
    }
    if (this.state.status === "playing") this.state.paused = true;
  }

  private findBestIdleTruckForSource(sourceId: string, preferredUnitId?: string): DispatchUnitState | null {
    if (preferredUnitId) {
      const preferred = this.getUnit(preferredUnitId);
      return preferred && preferred.status === "idle" && !preferred.task ? preferred : null;
    }
    const idleAll = this.state.units.filter((unit) => unit.status === "idle" && !unit.task);
    if (idleAll.length === 0) return null;
    const idleFree = idleAll.filter((unit) => !unit.loop);
    const pool = idleFree.length > 0 ? idleFree : idleAll;
    const atSource = pool.find((unit) => unit.stationId === sourceId);
    if (atSource) return atSource;
    let best: DispatchUnitState | null = null;
    let bestMinutes = Number.POSITIVE_INFINITY;
    for (const unit of pool) {
      const path = this.getPath(unit.stationId, sourceId);
      if (path && path.minutes < bestMinutes) {
        best = unit;
        bestMinutes = path.minutes;
      }
    }
    return best;
  }

  private launchTransferFromSource(
    unit: DispatchUnitState,
    sourceId: string,
    targetId: string,
    requestedCount: number,
    options?: { keepLoop?: boolean; logTitle?: string },
  ): DispatchResult {
    const { level } = this.state;
    const source = this.getStation(sourceId);
    const target = this.getStation(targetId);
    const targetConfig = this.getConfig(targetId);
    if (!source || !target || !targetConfig) return { ok: false, message: "站点不存在" };
    if (source.availableBikes <= 0) return { ok: false, message: "起点没有可用车辆" };
    if (stationOccupancy(target) >= stationBikeLimit(level, targetId)) {
      return { ok: false, message: "终点停车位已满" };
    }

    const path = this.getPath(sourceId, targetId);
    if (!path) return { ok: false, message: "两站之间暂无可达道路" };
    const capacityLeft = stationBikeLimit(level, targetId) - stationOccupancy(target);
    const transferCap = Math.max(MAX_TRANSFER_QUANTITY, unit.capacity);
    const count = Math.min(
      Math.floor(requestedCount),
      unit.capacity,
      source.availableBikes,
      capacityLeft,
      transferCap,
    );
    if (count <= 0) return { ok: false, message: "当前没有可装运的车辆" };
    const transferMinutes = truckRouteMinutes(path.minutes, count);
    const loadingMinutes = truckLoadingMinutes(count);
    const unloadingMinutes = truckUnloadingMinutes(count);

    if (!options?.keepLoop) unit.loop = null;
    unit.status = "busy";
    unit.task = {
      kind: "transfer",
      sourceId,
      targetId,
      requestedCount: count,
      loadedCount: 0,
      phase: "loading",
      phaseMinutesRemaining: loadingMinutes,
      routeMinutes: transferMinutes,
      route: path.points,
      routeSegments: scaleTimedRouteSegments(path.segments, path.minutes > 0 ? transferMinutes / path.minutes : 1),
    };

    let wageChargedNow = false;
    if (!unit.wageCharged) {
      this.state.funds -= level.unit.truckWage;
      this.state.wageSpent += level.unit.truckWage;
      unit.wageCharged = true;
      wageChargedNow = true;
      this.log("info", "拖车出勤", `支付今日出勤费 ¥${level.unit.truckWage}，当日不重复扣费。`);
    }
    const sourceName = this.getConfig(sourceId)?.shortName ?? sourceId;
    this.log(
      "info",
      options?.logTitle ?? "发车调运",
      `${sourceName} → ${targetConfig.shortName}，计划 ${count} 辆，预计 ${rounded(transferMinutes + loadingMinutes + unloadingMinutes)} 分钟。`,
    );
    return {
      ok: true,
      message: `${sourceName} → ${targetConfig.shortName} ${count} 辆`,
      unitId: unit.id,
      wageChargedNow,
      count,
    };
  }

  issueTruckDispatch(
    sourceId: string,
    targetId: string,
    requestedCount: number,
    unitId?: string,
  ): DispatchResult {
    const unit = this.getUnit(unitId);
    if (!unit) return { ok: false, message: "拖车不存在" };
    if (!Number.isFinite(requestedCount) || requestedCount <= 0) {
      return { ok: false, message: "托运数量必须大于 0" };
    }
    if (this.state.status !== "playing") return { ok: false, message: "本局已经结束" };
    if (unit.status !== "idle" || unit.task) return { ok: false, message: "拖车正在执行任务" };
    if (sourceId === targetId) return { ok: false, message: "起点和终点不能相同" };
    if (unit.stationId !== sourceId) return { ok: false, message: "拖车必须先位于起点站" };
    return this.launchTransferFromSource(unit, sourceId, targetId, requestedCount);
  }

  issueChainedTruckDispatch(
    sourceId: string,
    targetId: string,
    requestedCount: number,
    unitId?: string,
  ): DispatchResult {
    if (this.state.status !== "playing") return { ok: false, message: "本局已经结束" };
    if (!Number.isFinite(requestedCount) || requestedCount <= 0) {
      return { ok: false, message: "托运数量必须大于 0" };
    }
    if (sourceId === targetId) return { ok: false, message: "起点和终点不能相同" };
    const source = this.getStation(sourceId);
    const target = this.getStation(targetId);
    const sourceConfig = this.getConfig(sourceId);
    const targetConfig = this.getConfig(targetId);
    if (!source || !target || !sourceConfig || !targetConfig) {
      return { ok: false, message: "站点不存在" };
    }
    if (source.availableBikes <= 0) {
      return { ok: false, message: `${sourceConfig.shortName}暂无可用车辆` };
    }
    if (stationOccupancy(target) >= stationBikeLimit(this.state.level, targetId)) {
      return { ok: false, message: `${targetConfig.shortName}车位已满` };
    }
    const deliverPath = this.getPath(sourceId, targetId);
    if (!deliverPath) return { ok: false, message: "两站之间暂无可达道路" };

    const unit = this.findBestIdleTruckForSource(sourceId, unitId);
    if (!unit) return { ok: false, message: "暂无空闲拖车" };

    if (unit.stationId === sourceId) {
      return this.launchTransferFromSource(unit, sourceId, targetId, requestedCount);
    }

    const pickupPath = this.getPath(unit.stationId, sourceId);
    if (!pickupPath) return { ok: false, message: "空闲拖车无法抵达起点站" };
    const pickupMinutes = truckRouteMinutes(pickupPath.minutes, 0);
    const plannedCount = Math.min(
      Math.floor(requestedCount),
      unit.capacity,
      Math.max(MAX_TRANSFER_QUANTITY, unit.capacity),
    );
    const departureId = unit.stationId;
    unit.loop = null;
    unit.status = "busy";
    unit.task = {
      kind: "transfer",
      sourceId,
      targetId,
      pickupFromId: departureId,
      requestedCount: plannedCount,
      loadedCount: 0,
      phase: "pickup",
      phaseMinutesRemaining: pickupMinutes,
      routeMinutes: pickupMinutes,
      route: pickupPath.points,
      routeSegments: scaleTimedRouteSegments(
        pickupPath.segments,
        pickupPath.minutes > 0 ? pickupMinutes / pickupPath.minutes : 1,
      ),
    };

    let wageChargedNow = false;
    if (!unit.wageCharged) {
      this.state.funds -= this.state.level.unit.truckWage;
      this.state.wageSpent += this.state.level.unit.truckWage;
      unit.wageCharged = true;
      wageChargedNow = true;
      this.log("info", "拖车出勤", `支付今日出勤费 ¥${this.state.level.unit.truckWage}，当日不重复扣费。`);
    }
    this.log(
      "info",
      "连贯调运已派单",
      `${unit.name} 先赴 ${sourceConfig.shortName} 装车，随后运往 ${targetConfig.shortName}（计划 ${plannedCount} 辆）。`,
    );
    return {
      ok: true,
      message: `${sourceConfig.shortName} → ${targetConfig.shortName} ${plannedCount} 辆`,
      unitId: unit.id,
      wageChargedNow,
      count: plannedCount,
    };
  }

  issueTruckLoop(
    sourceId: string,
    targetId: string,
    requestedCount: number,
    unitId?: string,
  ): DispatchResult {
    if (this.state.status !== "playing") return { ok: false, message: "本局已经结束" };
    if (!Number.isFinite(requestedCount) || requestedCount <= 0) {
      return { ok: false, message: "托运数量必须大于 0" };
    }
    if (sourceId === targetId) return { ok: false, message: "起点和终点不能相同" };
    const sourceConfig = this.getConfig(sourceId);
    const targetConfig = this.getConfig(targetId);
    if (!sourceConfig || !targetConfig) return { ok: false, message: "站点不存在" };
    if (!this.getPath(sourceId, targetId) || !this.getPath(targetId, sourceId)) {
      return { ok: false, message: "两站之间无法建立循环路线" };
    }

    const unit = this.getUnit(unitId) ?? this.findBestIdleTruckForSource(sourceId);
    if (!unit) return { ok: false, message: "暂无可用拖车" };
    if (unit.status !== "idle" || unit.task) {
      return { ok: false, message: "该拖车正在执行任务" };
    }

    const count = Math.min(
      Math.floor(requestedCount),
      unit.capacity,
      Math.max(MAX_TRANSFER_QUANTITY, unit.capacity),
    );
    unit.loop = {
      sourceId,
      targetId,
      requestedCount: count,
      tripsCompleted: 0,
      status: "active",
    };

    const launch = this.evaluateTruckLoop(unit, true);
    this.log(
      "info",
      "已开启循环专线",
      `${unit.name} 设为 ${sourceConfig.shortName} ⟹ ${targetConfig.shortName}（每趟 ${count} 辆，缺车或满位时自动待命）。`,
    );
    return {
      ok: true,
      message: `循环专线 ${sourceConfig.shortName} → ${targetConfig.shortName}`,
      unitId: unit.id,
      wageChargedNow: launch?.wageChargedNow,
      count,
    };
  }

  stopTruckLoop(unitId?: string): DispatchResult {
    const unit = this.getUnit(unitId);
    if (!unit) return { ok: false, message: "拖车不存在" };
    if (!unit.loop) return { ok: false, message: "该拖车未开启循环" };
    unit.loop = null;
    this.log("info", "已停止循环专线", `${unit.name} 完成当前在途动作后将恢复待命。`);
    return { ok: true, message: "已停止循环专线", unitId: unit.id };
  }

  reverseTruckLoop(unitId?: string): DispatchResult {
    const unit = this.getUnit(unitId);
    if (!unit || !unit.loop) return { ok: false, message: "该拖车未开启循环" };
    const nextSource = unit.loop.targetId;
    const nextTarget = unit.loop.sourceId;
    unit.loop = {
      ...unit.loop,
      sourceId: nextSource,
      targetId: nextTarget,
      status: "active",
    };
    const fromName = this.getConfig(nextSource)?.shortName ?? nextSource;
    const toName = this.getConfig(nextTarget)?.shortName ?? nextTarget;
    if (unit.status === "idle" && !unit.task) {
      this.evaluateTruckLoop(unit, true);
    }
    this.log("info", "循环方向已反转", `${unit.name} 现改为 ${fromName} ⟹ ${toName}。`);
    return { ok: true, message: `已反转 ${fromName} → ${toName}`, unitId: unit.id };
  }

  private evaluateTruckLoop(unit: DispatchUnitState, allowEmptyReposition = false): DispatchResult | null {
    const loop = unit.loop;
    if (!loop || unit.status !== "idle" || unit.task || this.state.status !== "playing") {
      return null;
    }

    if (unit.stationId !== loop.sourceId) {
      if (!allowEmptyReposition) {
        // Also reposition automatically whenever idle away from source
      }
      const returnPath = this.getPath(unit.stationId, loop.sourceId);
      if (!returnPath) {
        unit.loop = null;
        return null;
      }
      const truckMinutes = truckRouteMinutes(returnPath.minutes, 0);
      unit.status = "busy";
      unit.task = {
        kind: "empty",
        sourceId: unit.stationId,
        targetId: loop.sourceId,
        requestedCount: 0,
        loadedCount: 0,
        phase: "moving",
        phaseMinutesRemaining: truckMinutes,
        routeMinutes: truckMinutes,
        route: returnPath.points,
        routeSegments: scaleTimedRouteSegments(
          returnPath.segments,
          returnPath.minutes > 0 ? truckMinutes / returnPath.minutes : 1,
        ),
      };
      loop.status = "active";
      return { ok: true, message: "返程接车", unitId: unit.id };
    }

    const source = this.getStation(loop.sourceId);
    const target = this.getStation(loop.targetId);
    if (!source || !target) {
      unit.loop = null;
      return null;
    }

    const sourceLimit = stationBikeLimit(this.state.level, loop.sourceId);
    const targetLimit = stationBikeLimit(this.state.level, loop.targetId);
    // 起点保底留存，避免把起点站搬空导致返程或课间缺车
    const sourceReserve = Math.min(Math.floor(sourceLimit * 0.3), Math.max(4, Math.round(sourceLimit * 0.12)));
    const surplus = Math.max(0, source.availableBikes - sourceReserve);
    const targetFree = Math.max(0, targetLimit - stationOccupancy(target));
    const minWorthwhile = Math.min(loop.requestedCount, 5);

    if (surplus < minWorthwhile) {
      loop.status = "waiting_bikes";
      return null;
    }
    if (targetFree < minWorthwhile) {
      loop.status = "waiting_space";
      return null;
    }

    loop.status = "active";
    const dispatchCount = Math.min(loop.requestedCount, surplus, targetFree, unit.capacity);
    return this.launchTransferFromSource(unit, loop.sourceId, loop.targetId, dispatchCount, {
      keepLoop: true,
      logTitle: "循环专线发车",
    });
  }

  issueEmptyMove(targetId: string, unitId?: string): DispatchResult {
    const unit = this.getUnit(unitId);
    if (!unit) return { ok: false, message: "拖车不存在" };
    if (this.state.status !== "playing") return { ok: false, message: "本局已经结束" };
    if (unit.status !== "idle" || unit.task) return { ok: false, message: "拖车正在执行任务" };
    if (targetId === unit.stationId) return { ok: false, message: "拖车已经在该站点" };
    const targetConfig = this.getConfig(targetId);
    if (!targetConfig) return { ok: false, message: "目标站点不存在" };
    const path = this.getPath(unit.stationId, targetId);
    if (!path) return { ok: false, message: "两站之间暂无可达道路" };
    const truckMinutes = truckRouteMinutes(path.minutes, 0);
    const sourceId = unit.stationId;
    unit.loop = null;
    unit.status = "busy";
    unit.task = {
      kind: "empty",
      sourceId,
      targetId,
      requestedCount: 0,
      loadedCount: 0,
      phase: "moving",
      phaseMinutesRemaining: truckMinutes,
      routeMinutes: truckMinutes,
      route: path.points,
      routeSegments: scaleTimedRouteSegments(path.segments, path.minutes > 0 ? truckMinutes / path.minutes : 1),
    };
    this.log(
      "info",
      "空车前往",
      `${this.getConfig(sourceId)?.shortName ?? sourceId} → ${targetConfig.shortName}，预计 ${rounded(truckMinutes)} 分钟。`,
    );
    return { ok: true, message: `空车前往 ${targetConfig.shortName}`, unitId: unit.id };
  }

  issueWorkerTask(
    workerId: string,
    targetId: string,
  ): DispatchResult {
    const worker = this.getWorker(workerId);
    if (!worker) return { ok: false, message: "维修工人不存在" };
    if (this.state.status !== "playing") return { ok: false, message: "本局已经结束" };
    if (worker.status !== "idle" || worker.task) return { ok: false, message: "工人正在执行任务" };
    if (worker.stationId === targetId) return { ok: false, message: "工人已经在该站点" };
    const source = this.getStation(worker.stationId);
    const target = this.getStation(targetId);
    const targetConfig = this.getConfig(targetId);
    if (!source || !target || !targetConfig) return { ok: false, message: "站点不存在" };
    const targetLimit = stationBikeLimit(this.state.level, targetId);
    if (stationOccupancy(target) >= targetLimit) {
      return { ok: false, message: "目标站车位已满，请先清运车辆" };
    }
    const path = this.getPath(worker.stationId, targetId);
    if (!path) return { ok: false, message: "两站之间暂无可达道路" };
    const minutes = Math.max(0.55, path.minutes * 0.9);
    source.assignedWorkers = Math.max(0, source.assignedWorkers - 1);
    target.assignedWorkers += 1;
    worker.status = "busy";
    worker.task = {
      kind: "auto",
      sourceId: worker.stationId,
      targetId,
      phase: "moving",
      phaseMinutesRemaining: minutes,
      routeMinutes: minutes,
      route: path.points,
      routeSegments: scaleTimedRouteSegments(path.segments, path.minutes > 0 ? minutes / path.minutes : 1),
    };
    this.log(
      "info",
      "工人前往维护",
      `${worker.name} 从${this.getConfig(source.id)?.shortName ?? source.id}前往${targetConfig.shortName}，已预留 1 个车位。`,
    );
    return {
      ok: true,
      message: `${worker.name} 前往 ${targetConfig.shortName}`,
      workerId: worker.id,
    };
  }

  cancelTruckTask(
    unitId?: string,
    options?: { refundWage?: boolean; stopLoop?: boolean },
  ): DispatchResult {
    const unit = this.getUnit(unitId);
    if (!unit) return { ok: false, message: "拖车不存在" };
    if (!unit.task) {
      if (options?.stopLoop && unit.loop) {
        unit.loop = null;
        return { ok: true, message: "已撤回循环专线", unitId: unit.id };
      }
      return { ok: false, message: "当前没有任务" };
    }
    const cancellable =
      unit.task.phase === "loading" ||
      unit.task.phase === "pickup" ||
      (unit.task.kind === "empty" && unit.task.phase === "moving");
    if (!cancellable) {
      return { ok: false, message: "载车已上路，暂不支持中途取消" };
    }
    if (unit.task.phase === "pickup" && unit.task.pickupFromId) {
      unit.stationId = unit.task.pickupFromId;
    } else if (unit.task.kind === "empty") {
      unit.stationId = unit.task.sourceId;
    }
    unit.task = null;
    unit.status = "idle";
    if (options?.stopLoop) unit.loop = null;
    if (options?.refundWage && unit.wageCharged) {
      this.state.funds += this.state.level.unit.truckWage;
      this.state.wageSpent = Math.max(0, this.state.wageSpent - this.state.level.unit.truckWage);
      unit.wageCharged = false;
    }
    this.log(
      "warning",
      options?.refundWage ? "调度已撤回" : "调度已取消",
      options?.refundWage
        ? `${unit.name} 已恢复原位，相关出勤费用已退回。`
        : `${unit.name} 已取消当前指令并恢复待命。`,
    );
    return { ok: true, message: options?.refundWage ? "已撤回调度" : "已取消任务", unitId: unit.id };
  }

  cancelWorkerTask(workerId?: string): DispatchResult {
    const worker = this.getWorker(workerId);
    if (!worker) return { ok: false, message: "维修工人不存在" };
    if (!worker.task) return { ok: false, message: "该工人当前没有在途任务" };
    if (worker.task.phase !== "moving") {
      return { ok: false, message: "工人已到站作业中" };
    }
    const source = this.getStation(worker.task.sourceId);
    const target = this.getStation(worker.task.targetId);
    if (target) target.assignedWorkers = Math.max(0, target.assignedWorkers - 1);
    if (source) source.assignedWorkers += 1;
    worker.stationId = worker.task.sourceId;
    worker.task = null;
    worker.status = "idle";
    this.log("warning", "已撤回工人派单", `${worker.name} 已取消出发并恢复原站待命。`);
    return { ok: true, message: "已撤回工人派单", workerId: worker.id };
  }

  addFunds(amount: number) {
    this.state.funds += amount;
    this.log("success", "调试：资金调整", `运营资金 ${amount >= 0 ? "+" : ""}${amount} 元。`);
  }

  addBikes(stationId: string, amount = 10) {
    const station = this.getStation(stationId);
    const config = this.getConfig(stationId);
    if (!station || !config) return;
    const added = Math.min(
      amount,
      Math.max(0, stationBikeLimit(this.state.level, stationId) - stationOccupancy(station)),
    );
    station.availableBikes += added;
    this.log("success", "调试：补充车辆", `${config.name} 增加 ${added} 辆可用车。`);
  }

  spawnStudents(stationId: string, amount = 20) {
    const station = this.getStation(stationId);
    const config = this.getConfig(stationId);
    if (!station || !config) return;
    this.enqueueStudents(stationId, amount);
    this.log("warning", "调试：客流注入", `${config.name} 新增 ${amount} 名等待学生。`);
  }

  triggerPeakPreview() {
    const peak = [...this.state.level.demandWindows].sort(
      (left, right) => right.baseRate - left.baseRate,
    )[0];
    const originId = peak
      ? Object.entries(resolveOriginWeights(this.state.level, peak))
          .sort((left, right) => right[1] - left[1])[0]?.[0]
      : undefined;
    if (originId) this.spawnStudents(originId, 28);
    this.jumpTo(peak ? Math.max(this.state.gameMinute, peak.startMinute) : this.state.gameMinute);
  }

  private simulateStep(deltaMinutes: number) {
    if (this.state.status !== "playing") return;
    const previousMinute = this.state.gameMinute;
    this.state.gameMinute = this.state.endless?.enabled
      ? this.state.gameMinute + deltaMinutes
      : Math.min(this.state.level.endMinute, this.state.gameMinute + deltaMinutes);

    if (this.state.endless?.enabled) {
      this.settleEndlessDayIfNeeded(previousMinute, this.state.gameMinute);
    }

    const minuteOfDay = getMinuteOfDay(this.state.gameMinute);
    if (minuteOfDay >= 450 && minuteOfDay < 525) {
      this.state.tutorial.sawPeak = true;
    }
    this.generateDemand(deltaMinutes);
    this.expireWaitingStudents(deltaMinutes);
    this.dispatchWaitingStudents();
    this.updateTrucks(deltaMinutes);
    this.updateWorkers(deltaMinutes);
    this.updateTrips();
    this.updateLocalMaintenance(deltaMinutes);
    this.updateComplaints(deltaMinutes);
    this.updateStudentVoices();
    this.state.complaint = Math.max(0, Math.min(100, this.state.complaint));
    this.state.compliance = Math.max(0, Math.min(100, this.state.compliance));
    if (this.state.endless?.enabled) {
      this.state.endless.dayPeakComplaint = Math.max(
        this.state.endless.dayPeakComplaint,
        this.state.complaint,
      );
    }
    if (this.debugJumping) {
      this.state.complaint = Math.min(this.state.complaint, 88);
      this.state.complaintDangerMinutes = 0;
      this.state.funds = Math.max(this.state.funds, this.state.level.bankruptcyLine + 100);
    }
    this.checkTerminalState();
  }

  private settleEndlessDayIfNeeded(previousMinute: number, nextMinute: number) {
    const endless = this.state.endless;
    if (!endless?.enabled) return;
    const prevEpoch = Math.floor((previousMinute - ENDLESS_DAY_START_MINUTE) / MINUTES_PER_DAY);
    const nextEpoch = Math.floor((nextMinute - ENDLESS_DAY_START_MINUTE) / MINUTES_PER_DAY);
    if (nextEpoch <= prevEpoch) return;

    const completedDay = endless.day;
    const complianceBonus = Math.round(this.state.compliance * 4);
    this.state.funds += complianceBonus;
    endless.history.push({
      day: completedDay,
      modifierId: endless.currentModifier.id,
      ridesCompleted: Math.max(0, this.state.ridesCompleted - endless.dayStartRides),
      revenue: rounded(Math.max(0, this.state.revenue - endless.dayStartRevenue), 1),
      wageSpent: rounded(Math.max(0, this.state.wageSpent - endless.dayStartWage), 1),
      complianceBonus,
      peakComplaint: rounded(endless.dayPeakComplaint, 1),
    });
    if (endless.history.length > 60) {
      endless.history = endless.history.slice(-60);
    }
    endless.lastSettledDay = completedDay;
    endless.day += 1;
    endless.demandMultiplier = endlessDemandMultiplierForDay(endless.day);
    endless.currentModifier = endless.nextModifier;
    endless.nextModifier = rollEndlessModifier(
      endless.day + 1,
      () => this.random.next(),
      endless.currentModifier.id,
    );
    endless.dayStartRides = this.state.ridesCompleted;
    endless.dayStartRevenue = this.state.revenue;
    endless.dayStartWage = this.state.wageSpent;
    endless.dayPeakComplaint = this.state.complaint;
    for (const unit of this.state.units) {
      unit.wageCharged = false;
    }
    this.log(
      "success",
      `第 ${endless.day} 天 ${endless.currentModifier.name}`,
      `昨日合规奖励 +¥${complianceBonus}，今日客流倍率 ${endless.demandMultiplier.toFixed(2)}×，明日预告：${endless.nextModifier.name}。`,
    );
  }

  private generateDemand(deltaMinutes: number) {
    const window = this.getCurrentWindow();
    if (!window || window.baseRate <= 0) return;
    const originEntries = Object.entries(resolveOriginWeights(this.state.level, window));
    const destinationEntries = resolveDemandWeights(this.state.level, window).destinationWeights;
    if (originEntries.length === 0 || Object.keys(destinationEntries).length === 0) return;

    const endless = this.state.endless;
    const rateMultiplier = endless?.enabled
      ? endless.demandMultiplier * endless.currentModifier.demandMultiplier
      : 1;
    const focusKinds = endless?.enabled ? endless.currentModifier.focusKinds : undefined;

    for (const [stationId, weight] of originEntries) {
      const station = this.getStation(stationId);
      if (!station) continue;
      const cfg = this.getConfig(stationId);
      const focusBoost = focusKinds && cfg && focusKinds.includes(cfg.kind) ? 1.2 : 1;
      const jitter = this.random.between(0.88, 1.12);
      const added = window.baseRate * rateMultiplier * focusBoost * weight * deltaMinutes * jitter;
      const accumulator = (this.demandAccumulators.get(stationId) ?? 0) + added;
      const wholeStudents = Math.floor(accumulator);
      this.demandAccumulators.set(stationId, accumulator - wholeStudents);
      this.enqueueStudents(stationId, wholeStudents);
    }
  }

  private chooseDestination(fromId: string) {
    const window = this.getCurrentWindow();
    if (!window) return undefined;
    if (window.flow?.sources?.length) {
      const kindWeights = resolveDestinationKindWeights(this.state.level, window, fromId);
      const destinationKind = this.random.weighted<StationKind>(
        Object.entries(kindWeights).map(([kind, weight]) => ({
          value: kind as StationKind,
          weight,
        })),
      );
      if (destinationKind) {
        const destinations = this.state.level.stations
          .filter((station) => !station.isIntersection && station.kind === destinationKind && station.id !== fromId)
          .map((station) => {
            const stateStation = this.getStation(station.id);
            const pressure = 1 + (stateStation?.waitingStudents ?? 0) / Math.max(8, station.capacity * 0.55);
            return {
              value: station.id,
              weight: Math.max(1e-9, stationPopulation(station) / pressure),
            };
          });
        const destination = this.random.weighted(destinations);
        if (destination) return destination;
      }
    }

    const educationStations = this.state.level.stations.filter(
      (station) => !station.isIntersection && (station.kind === "teaching" || station.kind === "academy"),
    );
    const configured = new Map(Object.entries(window.destinationWeights ?? {}));
    const educationWeight = educationStations.reduce(
      (sum, station) => sum + (configured.get(station.id) ?? 0),
      0,
    );
    const choices: Array<{ value: string; weight: number }> = [];

    for (const [stationId, baseWeight] of configured) {
      const config = this.getConfig(stationId);
      if (!config || config.isIntersection || stationId === fromId || baseWeight <= 0) continue;
      if (config.kind !== "teaching" && config.kind !== "academy") {
        choices.push({ value: stationId, weight: baseWeight });
      }
    }

    if (educationStations.length > 0 && educationWeight > 0) {
      for (const config of educationStations) {
        if (config.id === fromId) continue;
        const station = this.getStation(config.id);
        if (!station) continue;
        const configuredShare = configured.get(config.id) ?? educationWeight / educationStations.length;
        const academyAhead = config.kind === "academy" ? 1.12 : 1;
        const pressure = 1 + station.waitingStudents / Math.max(8, config.capacity * 0.55);
        const capacityFactor = Math.max(0.45, Math.min(1.4, config.capacity / 45));
        choices.push({
          value: config.id,
          weight: Math.max(0.02, configuredShare * academyAhead * capacityFactor / pressure),
        });
      }
    }

    return this.random.weighted(choices);
  }

  private enqueueStudents(stationId: string, count: number) {
    const station = this.getStation(stationId);
    if (!station || count <= 0) return;
    for (let index = 0; index < count; index += 1) {
      const destinationId =
        this.chooseDestination(stationId) ??
        this.state.level.stations.find((candidate) => !candidate.isIntersection && candidate.id !== stationId)?.id;
      if (!destinationId) return;
      station.waitingQueue.push({
        id: this.waitingSequence,
        destinationId,
        minutesWaiting: 0,
      });
      this.waitingSequence += 1;
      station.waitingStudents += 1;
    }
  }

  private expireWaitingStudents(deltaMinutes: number) {
    for (const station of this.state.stations) {
      if (station.waitingQueue.length === 0) {
        station.waitPressureMinutes = 0;
        continue;
      }
      const active = [];
      let abandoned = 0;
      let longestWait = 0;
      for (const student of station.waitingQueue) {
        student.minutesWaiting += deltaMinutes;
        if (student.minutesWaiting + 1e-7 >= WAIT_CANCEL_MINUTES) {
          abandoned += 1;
        } else {
          active.push(student);
          longestWait = Math.max(longestWait, student.minutesWaiting);
        }
      }
      station.waitingQueue = active;
      station.waitPressureMinutes = longestWait;
      if (abandoned === 0) continue;

      station.waitingStudents = Math.max(0, station.waitingStudents - abandoned);
      const bikeLimit = stationBikeLimit(this.state.level, station.id);
      const pressureRatio = station.waitingStudents / Math.max(1, bikeLimit);
      const complaintChance = Math.max(
        0.14,
        Math.min(0.5, 0.14 + pressureRatio * 0.3 + (station.availableBikes === 0 ? 0.1 : 0)),
      );
      let complained = 0;
      for (let index = 0; index < abandoned; index += 1) {
        if (this.random.next() < complaintChance) complained += 1;
      }
      const complaintAdded = complained * 0.95;
      this.state.abandonedStudents += abandoned;
      this.state.complainedStudents += complained;
      this.state.complaintsFromAbandonment += complaintAdded;
      this.state.cancelledWaitMinutes += abandoned * WAIT_CANCEL_MINUTES;
      this.recordIssue(
        station.id,
        "wait_cancel",
        abandoned,
        abandoned * WAIT_CANCEL_MINUTES,
        complaintAdded,
      );
      if (abandoned >= 3 || this.state.abandonedStudents % 10 < abandoned) {
        const config = this.getConfig(station.id);
        this.log(
          "warning",
          `${config?.shortName ?? station.id} 有学生取消等待`,
          `${abandoned} 人等待超过 ${WAIT_CANCEL_MINUTES} 分钟，其中 ${complained} 人提交投诉；投诉只结算一次。`,
        );
      }
    }
  }

  private dispatchWaitingStudents() {
    for (const station of this.state.stations) {
      while (station.availableBikes > 0 && station.waitingQueue.length > 0 &&
        this.state.trips.length < MAX_TRIPS) {
        const student = station.waitingQueue[0];
        if (!student) break;
        const destinationId = student.destinationId;
        if (!destinationId) break;
        const path = this.getPath(station.id, destinationId);
        if (!path) break;
        station.waitingQueue.shift();
        station.availableBikes -= 1;
        station.waitingStudents -= 1;
        const routeMinutes = Math.max(0.7, path.minutes * this.random.between(0.92, 1.08));
        const trip: TripVisual = {
          id: `trip-${this.state.gameMinute.toFixed(1)}-${station.id}-${this.state.trips.length}-${this.logSequence}`,
          fromId: station.id,
          toId: destinationId,
          route: path.points,
          routeSegments: scaleTimedRouteSegments(path.segments, path.minutes > 0 ? routeMinutes / path.minutes : 1),
          startedAt: this.state.gameMinute,
          arrivesAt: this.state.gameMinute + routeMinutes,
          batteryAtStart: this.random.between(0.27, 0.98),
        };
        this.state.trips.push(trip);
      }
      station.waitPressureMinutes = station.waitingQueue.reduce(
        (longest, student) => Math.max(longest, student.minutesWaiting),
        0,
      );
    }
  }

  private updateTrucks(deltaMinutes: number) {
    for (const unit of this.state.units) this.updateTruck(unit, deltaMinutes);
  }

  private updateTruck(unit: DispatchUnitState, deltaMinutes: number) {
    const task = unit.task;
    if (!task) {
      if (unit.loop) {
        this.evaluateTruckLoop(unit, true);
      }
      return;
    }
    task.phaseMinutesRemaining -= deltaMinutes;
    if (task.phaseMinutesRemaining > 0) return;

    if (task.phase === "pickup") {
      unit.stationId = task.sourceId;
      const source = this.getStation(task.sourceId);
      const target = this.getStation(task.targetId);
      const deliverPath = this.getPath(task.sourceId, task.targetId);
      if (!source || !target || !deliverPath) {
        unit.task = null;
        unit.status = "idle";
        return;
      }
      const freeSlots = Math.max(
        0,
        stationBikeLimit(this.state.level, task.targetId) - stationOccupancy(target),
      );
      const count = Math.min(
        task.requestedCount,
        unit.capacity,
        source.availableBikes,
        freeSlots,
        Math.max(MAX_TRANSFER_QUANTITY, unit.capacity),
      );
      if (count <= 0) {
        unit.task = null;
        unit.status = "idle";
        this.log("warning", "接车待命", `${this.getConfig(task.sourceId)?.shortName ?? task.sourceId} 暂无可装车辆或终点车位已满。`);
        return;
      }
      const transferMinutes = truckRouteMinutes(deliverPath.minutes, count);
      const loadingMinutes = truckLoadingMinutes(count);
      task.pickupFromId = undefined;
      task.requestedCount = count;
      task.phase = "loading";
      task.phaseMinutesRemaining = loadingMinutes;
      task.routeMinutes = transferMinutes;
      task.route = deliverPath.points;
      task.routeSegments = scaleTimedRouteSegments(
        deliverPath.segments,
        deliverPath.minutes > 0 ? transferMinutes / deliverPath.minutes : 1,
      );
      return;
    }

    if (task.kind === "empty" && task.phase === "moving") {
      const targetConfig = this.getConfig(task.targetId);
      unit.stationId = task.targetId;
      unit.task = null;
      unit.status = "idle";
      if (unit.loop) {
        this.evaluateTruckLoop(unit, true);
        return;
      }
      this.log(
        "success",
        "拖车已到位",
        `${targetConfig?.name ?? task.targetId} 待命中，可随时派发新任务。`,
      );
      return;
    }

    if (task.phase === "loading") {
      const source = this.getStation(task.sourceId);
      const target = this.getStation(task.targetId);
      const targetConfig = this.getConfig(task.targetId);
      if (!source || !target || !targetConfig) {
        unit.task = null;
        unit.status = "idle";
        return;
      }
      const freeSlots = Math.max(
        0,
        stationBikeLimit(this.state.level, task.targetId) - stationOccupancy(target),
      );
      const loaded = Math.min(
        task.requestedCount,
        source.availableBikes,
        unit.capacity,
        freeSlots,
      );
      if (loaded <= 0) {
        unit.task = null;
        unit.status = "idle";
        this.log("danger", "调运未能执行", "装车时起点已无车或终点已经停满。");
        return;
      }
      source.availableBikes -= loaded;
      task.loadedCount = loaded;
      task.phase = "moving";
      task.phaseMinutesRemaining = Math.max(0.2, task.routeMinutes);
      this.log(
        "success",
        "装车完成",
        `${this.getConfig(task.sourceId)?.shortName} 装车 ${loaded} 辆，出发前往 ${targetConfig.shortName}。`,
      );
      return;
    }

    if (task.phase === "moving") {
      task.phase = "unloading";
      task.phaseMinutesRemaining = truckUnloadingMinutes(task.loadedCount);
      return;
    }

    const target = this.getStation(task.targetId);
    const targetConfig = this.getConfig(task.targetId);
    if (!target || !targetConfig) {
      unit.task = null;
      unit.status = "idle";
      return;
    }
    const freeSlots = Math.max(
      0,
      stationBikeLimit(this.state.level, task.targetId) - stationOccupancy(target),
    );
    const unloaded = Math.min(freeSlots, task.loadedCount);
    target.availableBikes += unloaded;
    unit.stationId = task.targetId;
    task.loadedCount -= unloaded;
    // Keep undelivered bikes on the truck; retry when station space opens.
    if (task.loadedCount > 0) {
      task.phaseMinutesRemaining = 0.5;
    } else {
      unit.task = null;
      unit.status = "idle";
      if (unit.loop) {
        unit.loop.tripsCompleted += 1;
        this.evaluateTruckLoop(unit, true);
      }
    }
    this.state.tutorial.bikesRelocated += unloaded;
    if (this.state.gameMinute <= 480 && this.state.tutorial.bikesRelocated >= 6) {
      this.state.tutorial.dispatchedBeforePeak = true;
    }
    if (unloaded > 0) this.log(
      "success",
      task.loadedCount > 0 ? "部分卸车" : "调运完成",
      `${targetConfig.name} 新增 ${unloaded} 辆可用车，${task.loadedCount > 0 ? `车上剩余 ${task.loadedCount} 辆等待空位。` : unit.loop ? "循环专线正在自动返程。" : "拖车已在此站待命。"}`,
    );
  }

  private updateWorkers(deltaMinutes: number) {
    for (const worker of this.state.workers) {
      const task = worker.task;
      if (!task) continue;
      task.phaseMinutesRemaining -= deltaMinutes;
      if (task.phaseMinutesRemaining > 0) continue;
      if (task.phase === "moving") {
        task.phase = "working";
        task.phaseMinutesRemaining = MAINTENANCE_WORK_MINUTES;
        continue;
      }
      const result = this.performAutoMaintenance(task.targetId);
      worker.stationId = task.targetId;
      worker.status = "idle";
      worker.task = null;
      this.log(
        "success",
        "工人维修完成",
        `${worker.name}：${result.message}`,
      );
    }
  }

  private updateLocalMaintenance(deltaMinutes: number) {
    const agents = [
      ...this.state.units
        .filter((unit) => unit.status === "idle")
        .map((unit) => ({ id: unit.id, stationId: unit.stationId, name: unit.name })),
      ...this.state.workers
        .filter((worker) => worker.status === "idle")
        .map((worker) => ({ id: worker.id, stationId: worker.stationId, name: worker.name })),
    ];
    for (const agent of agents) {
      const remaining = Math.max(0, (this.maintenanceCooldowns.get(agent.id) ?? 0) - deltaMinutes);
      this.maintenanceCooldowns.set(agent.id, remaining);
      if (remaining > 0) continue;
      const station = this.getStation(agent.stationId);
      if (!station) continue;
      const kind: MaintenanceTaskKind | null =
        station.blockedReturning > 0 ? "return" :
          station.lowBatteryBikes > 0 ? "recharge" :
            null;
      if (!kind) continue;
      const result = this.performMaintenance(station.id, kind);
      if (!result.serviced) continue;
      this.maintenanceCooldowns.set(agent.id, 1);
      this.log(
        "success",
        kind === "return" ? "自动疏导还车" : "自动补电",
        `${agent.name}：${result.message}`,
      );
    }
  }

  private performAutoMaintenance(stationId: string) {
    const station = this.getStation(stationId);
    if (!station) {
      return { serviced: false, message: "目标站点不存在，本次维护未执行。" };
    }
    if (station.blockedReturning > 0) {
      return this.performMaintenance(stationId, "return");
    }
    if (station.lowBatteryBikes > 0) {
      return this.performMaintenance(stationId, "recharge");
    }
    return { serviced: false, message: "该站点当前没有需要处理的故障。" };
  }

  private performMaintenance(stationId: string, kind: MaintenanceTaskKind) {
    const station = this.getStation(stationId);
    const config = this.getConfig(stationId);
    if (!station || !config) {
      return { serviced: false, message: "目标站点不存在，本次维护未执行。" };
    }
    if (kind === "recharge") {
      const recharged = Math.min(MAINTENANCE_SERVICE_LIMIT, station.lowBatteryBikes);
      station.lowBatteryBikes -= recharged;
      station.availableBikes += recharged;
      return {
        serviced: recharged > 0,
        message: recharged > 0
          ? `${config.name} 完成 ${recharged} 辆低电量车辆补电。`
          : `${config.name} 当前没有需要补电的车辆。`,
      };
    }

    const blocked = Math.ceil(station.blockedReturning);
    const bikeLimit = stationBikeLimit(this.state.level, station.id);
    const bikeOccupancy =
      station.availableBikes + station.lowBatteryBikes + station.unavailableBikes;
    const freeBikeSlots = Math.max(0, bikeLimit - station.assignedWorkers - bikeOccupancy);
    const resolved = Math.min(
      MAINTENANCE_SERVICE_LIMIT,
      blocked,
      freeBikeSlots,
    );
    station.availableBikes += resolved;
    station.blockedReturning = Math.max(0, station.blockedReturning - resolved);
    this.state.compliance = Math.min(100, this.state.compliance + resolved * 0.18);
    return {
      serviced: resolved > 0,
      message: resolved > 0
        ? `${config.name} 接收 ${resolved} 辆返回车辆并恢复还车秩序。`
        : blocked > 0
          ? `${config.name} 车位已满，需先由拖车减少车辆占用。`
          : `${config.name} 当前没有需要处理的还车阻塞。`,
    };
  }

  private updateTrips() {
    const stillMoving: TripVisual[] = [];
    for (const trip of this.state.trips) {
      if (this.state.gameMinute < trip.arrivesAt) {
        stillMoving.push(trip);
        continue;
      }
      const target = this.getStation(trip.toId);
      const targetConfig = this.getConfig(trip.toId);
      if (!target || !targetConfig) continue;
      if (stationOccupancy(target) >= stationBikeLimit(this.state.level, trip.toId)) {
        target.blockedReturning += 1;
        if (target.blockedReturning === 1 || target.blockedReturning % 8 === 0) {
          this.log(
            "danger",
            `${targetConfig.shortName}还车受阻`,
            `${target.blockedReturning} 名学生无法还车，投诉正在上升。`,
          );
        }
      } else {
        if (this.state.level.disableMaintenance) {
          target.availableBikes += 1;
        } else {
          // Station inventory is aggregate: sample departure charge, then consume
          // 2.5 percentage points per game minute of the actual ride.
          const drainMul = this.state.endless?.enabled
            ? this.state.endless.currentModifier.batteryDrainMultiplier
            : 1;
          const batteryAtArrival = Math.max(0,
            trip.batteryAtStart - (trip.arrivesAt - trip.startedAt) * 0.025 * drainMul);
          if (batteryAtArrival < 0.2) {
            target.lowBatteryBikes += 1;
          } else {
            target.availableBikes += 1;
          }
        }
        this.state.ridesCompleted += 1;
        const fareMul = this.state.endless?.enabled
          ? this.state.endless.currentModifier.fareMultiplier
          : 1;
        const fare = 1.5 * fareMul;
        this.state.revenue += fare;
        this.state.funds += fare;
      }
    }
    this.state.trips = stillMoving;
  }

  private updateComplaints(deltaMinutes: number) {
    let unresolvedBlocked = 0;
    let pressure = 0;
    for (const station of this.state.stations) {
      if (station.blockedReturning > 0) {
        const blocked = station.blockedReturning;
        const compliancePenalty =
          (0.02 + Math.min(0.24, blocked * 0.008)) * deltaMinutes;
        this.state.compliance -= compliancePenalty;
        pressure += Math.min(1.4, 0.24 + blocked * 0.1);
        this.recordIssue(
          station.id,
          "return_block",
          Math.ceil(blocked),
          blocked * deltaMinutes,
          blocked * 0.055 * deltaMinutes,
        );
        unresolvedBlocked += blocked;
        station.blockedReturning = Math.max(
          0,
          station.blockedReturning - deltaMinutes * 0.18,
        );
      }
      const shortage = Math.max(0, station.waitingStudents - station.availableBikes);
      if (shortage > 0) {
        const limit = stationBikeLimit(this.state.level, station.id);
        const waitRisk =
          Math.min(1.2, shortage / Math.max(6, limit * 0.16)) +
          (station.availableBikes === 0 ? 0.16 : 0);
        pressure += waitRisk;
      }
    }
    const targetComplaint = pressure <= 0 ? 0 : Math.min(88, 4 + pressure * 8.5);
    const response = targetComplaint > this.state.complaint ? 0.24 : 0.34;
    this.state.complaint +=
      (targetComplaint - this.state.complaint) * Math.min(1, deltaMinutes * response);
    const dangerLimit = this.state.level.complaintFailure;
    if (this.state.complaint >= dangerLimit) {
      this.state.complaintDangerMinutes += deltaMinutes;
    } else {
      this.state.complaintDangerMinutes = Math.max(
        0,
        this.state.complaintDangerMinutes - deltaMinutes * 1.5,
      );
    }
    if (unresolvedBlocked === 0 && this.state.compliance < 100) {
      this.state.compliance = Math.min(100, this.state.compliance + deltaMinutes * 0.003);
    }
  }

  private recordIssue(
    stationId: string,
    kind: IssueKind,
    affectedStudents: number,
    affectedMinutes: number,
    complaintAdded: number,
  ) {
    let issue = this.state.issues.find(
      (item) => item.stationId === stationId && item.kind === kind,
    );
    if (!issue) {
      issue = {
        stationId,
        kind,
        affectedStudents: 0,
        affectedMinutes: 0,
        complaintAdded: 0,
        firstMinute: this.state.gameMinute,
        lastMinute: this.state.gameMinute,
      };
      this.state.issues.push(issue);
    }
    issue.affectedStudents =
      kind === "return_block"
        ? Math.max(issue.affectedStudents, affectedStudents)
        : issue.affectedStudents + affectedStudents;
    issue.affectedMinutes += affectedMinutes;
    issue.complaintAdded += complaintAdded;
    issue.lastMinute = this.state.gameMinute;
  }

  private updateStudentVoices() {
    if (this.state.gameMinute < this.nextVoiceMinute) return;
    const currentWindow = this.getCurrentWindow();
    if (currentWindow?.phaseKind === "night_prep") {
      this.nextVoiceMinute = this.state.gameMinute + 15;
      return;
    }
    const demandFactor = currentWindow ? currentWindow.baseRate : 0.5;
    const stationStates = this.state.stations.map((station) => ({
      station,
      config: this.getConfig(station.id),
      pressure:
        station.waitingStudents +
        station.blockedReturning * 1.6 -
        station.availableBikes * 0.42,
    }));
    const focus = [...stationStates].sort((a, b) => b.pressure - a.pressure)[0];
    if (!focus?.config) return;

    const totalAvailable = this.state.stations.reduce(
      (sum, station) => sum + station.availableBikes,
      0,
    );
    const totalCapacity = this.state.level.stations.reduce(
      (sum, station) => sum + stationBikeLimit(this.state.level, station.id),
      0,
    );
    const availability = totalAvailable / Math.max(1, totalCapacity);
    const negative =
      this.state.complaint >= 42 ||
      focus.station.waitingStudents > Math.max(6, focus.station.availableBikes + 3) ||
      focus.station.blockedReturning > 1;
    const positive =
      !negative &&
      this.state.complaint < 18 &&
      availability > 0.24 &&
      focus.pressure < 2 &&
      demandFactor < 3.6;
    const mood = negative ? "negative" : positive ? "positive" : "neutral";
    const lines = studentVoiceLines[mood];
    const line = this.random.pick(lines);
    if (!line) return;

    const voice: StudentVoice = {
      id: this.voiceSequence,
      minute: this.state.gameMinute,
      stationId: focus.station.id,
      text: line.text,
      mood,
      emoji: line.emoji,
    };
    this.voiceSequence += 1;
    this.state.voices.unshift(voice);
    this.state.voices = this.state.voices.slice(0, 40);
    this.nextVoiceMinute = this.state.gameMinute + this.random.between(8, 13);
  }

  private checkTerminalState() {
    if (!this.state.endless?.enabled && this.state.gameMinute >= this.state.level.endMinute) {
      this.finish("closing");
    } else if (
      this.state.complaintDangerMinutes >=
      (this.state.level.complaintFailureMinutes ?? 12)
    ) {
      this.finish("complaint");
    } else if (this.state.funds <= this.state.level.bankruptcyLine) {
      this.finish("bankruptcy");
    }
  }

  private finish(reason: NonNullable<GameState["endReason"]>) {
    if (this.state.status === "finished") return;
    this.state.status = "finished";
    this.state.paused = true;
    this.state.endReason = reason;
    const fundRange = Math.max(1, this.state.level.startingFunds - this.state.level.bankruptcyLine);
    const fundRatio = Math.max(
      0,
      Math.min(1, (this.state.funds - this.state.level.bankruptcyLine) / fundRange),
    );
    const complaintRatio = Math.max(
      0,
      Math.min(1, 1 - this.state.complaint / Math.max(1, this.state.level.complaintFailure)),
    );
    const complianceRatio = Math.max(0, Math.min(1, this.state.compliance / 100));
    this.state.score = Math.round(
      (fundRatio * 40 + complaintRatio * 35 + complianceRatio * 25) * SCORE_SCALE,
    );
    this.state.grade = reason === "closing" ? gradeForScore(this.state.score) : "C";
    if (reason === "closing") {
      this.state.stars =
        this.state.score >= 90 * SCORE_SCALE ? 5 :
          this.state.score >= 75 * SCORE_SCALE ? 4 :
            this.state.score >= 60 * SCORE_SCALE ? 3 :
              this.state.score >= 45 * SCORE_SCALE ? 2 :
                this.state.score >= 30 * SCORE_SCALE ? 1 : 0;
    }
    const title =
      reason === "closing"
        ? "今日运营结束"
        : reason === "complaint"
          ? "投诉持续过高，触发校方整改"
          : "运营资金跌破破产线";
    this.log(
      reason === "closing" ? "success" : "danger",
      title,
      "可以查看复盘摘要、重试本关或进入下一关。",
    );
  }

  private log(tone: GameLog["tone"], title: string, detail: string) {
    this.state.logs.unshift({
      id: this.logSequence,
      minute: this.state.gameMinute,
      title,
      detail,
      tone,
    });
    this.logSequence += 1;
    this.state.logs = this.state.logs.slice(0, MAX_LOGS);
  }
}

export function previewTruckDispatch(
  engine: GameEngine,
  sourceId: string,
  targetId: string,
  unitId?: string,
) {
  if (sourceId === targetId) return null;
  const state = engine.getState();
  const source = engine.getStation(sourceId);
  const target = engine.getStation(targetId);
  const targetConfig = engine.getConfig(targetId);
  const unit = engine.getUnit(unitId);
  if (!source || !target || !targetConfig || !unit) return null;
  const path = findShortestPath(state.level, sourceId, targetId, state.gameMinute);
  if (!path) return null;
  const freeSlots = Math.max(
    0,
    stationBikeLimit(state.level, targetId) - stationOccupancy(target),
  );
  const plannedCount = Math.min(
    unit.capacity,
    source.availableBikes,
    freeSlots,
    MAX_TRANSFER_QUANTITY,
  );
  return {
    path,
    plannedCount,
    estimatedMinutes:
      truckRouteMinutes(path.minutes, plannedCount) +
      truckLoadingMinutes(plannedCount) +
      truckUnloadingMinutes(plannedCount),
    wage: unit.wageCharged ? 0 : state.level.unit.truckWage,
    canDispatch: unit.status === "idle" && plannedCount > 0,
  };
}

export function previewTruckMove(engine: GameEngine, targetId: string, unitId?: string) {
  const state = engine.getState();
  const unit = engine.getUnit(unitId);
  if (!unit || targetId === unit.stationId) return null;
  const targetConfig = engine.getConfig(targetId);
  if (!targetConfig) return null;
  const path = findShortestPath(
    state.level,
    unit.stationId,
    targetId,
    state.gameMinute,
  );
  if (!path) return null;
  return {
    path,
    estimatedMinutes: truckRouteMinutes(path.minutes, 0),
    canDispatch: unit.status === "idle",
  };
}

export function edgeDisplayMinutes(level: LevelConfig, edgeId: string, gameMinute: number) {
  const edge = level.edges.find((item) => item.id === edgeId);
  return edge ? pathTravelMinutes(edge, gameMinute) : 0;
}

export interface SmartTransferSuggestion {
  sourceId: string;
  targetId: string;
  count: number;
  estimatedMinutes: number;
  unitId: string | null;
}

/** 根据起点余量与终点空位，推荐一趟高效的拖车装载量（拖拽派车与一键补清共用）。 */
export function recommendTransferCount(
  engine: GameEngine,
  sourceId: string,
  targetId: string,
): number {
  const state = engine.getState();
  const source = engine.getStation(sourceId);
  const target = engine.getStation(targetId);
  if (!source || !target) return 0;
  const sourceLimit = stationBikeLimit(state.level, sourceId);
  const targetLimit = stationBikeLimit(state.level, targetId);
  const freeSlots = Math.max(0, targetLimit - stationOccupancy(target));
  if (source.availableBikes <= 0 || freeSlots <= 0) return 0;

  // 若终点紧缺或等待多，尽量多运；若起点本身有余量，留出少量保底
  const reserve = source.waitingStudents > 0
    ? Math.min(source.availableBikes - 1, Math.max(4, source.waitingStudents + 2))
    : Math.min(Math.floor(source.availableBikes * 0.2), Math.max(4, Math.round(sourceLimit * 0.1)));
  const comfortableSurplus = Math.max(1, source.availableBikes - Math.max(0, reserve));
  const targetNeed = Math.max(
    8,
    target.waitingStudents + Math.round(targetLimit * 0.35) - target.availableBikes,
  );
  const cap = state.level.unit.truckCapacity || MAX_TRANSFER_QUANTITY;
  const raw = Math.min(cap, MAX_TRANSFER_QUANTITY, freeSlots, source.availableBikes, Math.max(comfortableSurplus, Math.min(source.availableBikes, targetNeed)));
  return Math.max(1, Math.min(raw, source.availableBikes, freeSlots, MAX_TRANSFER_QUANTITY));
}

/** 为缺车站推荐最佳「一键补车」方案（最近且余量充足的源站 + 最优空闲拖车）。 */
export function recommendStationRefill(
  engine: GameEngine,
  targetId: string,
): SmartTransferSuggestion | null {
  const state = engine.getState();
  const target = engine.getStation(targetId);
  if (!target) return null;
  const targetFree = Math.max(0, stationBikeLimit(state.level, targetId) - stationOccupancy(target));
  if (targetFree < 3) return null;

  const idleUnits = state.units.filter((u) => u.status === "idle" && !u.task);
  const freeUnits = idleUnits.filter((u) => !u.loop);
  const unitPool = freeUnits.length > 0 ? freeUnits : idleUnits;

  let best: SmartTransferSuggestion | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const candidate of state.stations) {
    if (candidate.id === targetId) continue;
    const cfg = engine.getConfig(candidate.id);
    if (!cfg || cfg.isIntersection) continue;
    const limit = stationBikeLimit(state.level, candidate.id);
    const surplus = candidate.availableBikes - Math.max(6, candidate.waitingStudents * 2 + Math.round(limit * 0.14));
    if (surplus < 4) continue;

    const deliverPath = findShortestPath(state.level, candidate.id, targetId, state.gameMinute);
    if (!deliverPath) continue;

    let bestUnitId: string | null = null;
    let pickupMinutes = 0;
    if (unitPool.length > 0) {
      let shortestPickup = Number.POSITIVE_INFINITY;
      for (const u of unitPool) {
        const pMin = u.stationId === candidate.id
          ? 0
          : (findShortestPath(state.level, u.stationId, candidate.id, state.gameMinute)?.minutes ?? Number.POSITIVE_INFINITY);
        if (pMin < shortestPickup) {
          shortestPickup = pMin;
          bestUnitId = u.id;
        }
      }
      pickupMinutes = Number.isFinite(shortestPickup) ? shortestPickup : 0;
    }

    const count = Math.min(
      MAX_TRANSFER_QUANTITY,
      state.level.unit.truckCapacity,
      targetFree,
      surplus,
    );
    if (count < 4) continue;
    const totalMinutes = pickupMinutes + deliverPath.minutes;
    const score = count * 2.2 - totalMinutes * 3.1 + (pickupMinutes === 0 ? 5 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = {
        sourceId: candidate.id,
        targetId,
        count,
        estimatedMinutes: rounded(totalMinutes),
        unitId: bestUnitId,
      };
    }
  }
  return best;
}

/** 为满位/拥挤站推荐最佳「一键清淤」方案（清运至最近且缺口最大的目标站）。 */
export function recommendStationClear(
  engine: GameEngine,
  sourceId: string,
): SmartTransferSuggestion | null {
  const state = engine.getState();
  const source = engine.getStation(sourceId);
  if (!source || source.availableBikes < 5) return null;

  const idleUnits = state.units.filter((u) => u.status === "idle" && !u.task);
  const freeUnits = idleUnits.filter((u) => !u.loop);
  const unitPool = freeUnits.length > 0 ? freeUnits : idleUnits;

  let bestUnitId: string | null = null;
  let pickupMinutes = 0;
  if (unitPool.length > 0) {
    let shortestPickup = Number.POSITIVE_INFINITY;
    for (const u of unitPool) {
      const pMin = u.stationId === sourceId
        ? 0
        : (findShortestPath(state.level, u.stationId, sourceId, state.gameMinute)?.minutes ?? Number.POSITIVE_INFINITY);
      if (pMin < shortestPickup) {
        shortestPickup = pMin;
        bestUnitId = u.id;
      }
    }
    pickupMinutes = Number.isFinite(shortestPickup) ? shortestPickup : 0;
  }

  let best: SmartTransferSuggestion | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const candidate of state.stations) {
    if (candidate.id === sourceId) continue;
    const cfg = engine.getConfig(candidate.id);
    if (!cfg || cfg.isIntersection) continue;
    const targetLimit = stationBikeLimit(state.level, candidate.id);
    const freeSlots = Math.max(0, targetLimit - stationOccupancy(candidate));
    if (freeSlots < 5) continue;

    const deliverPath = findShortestPath(state.level, sourceId, candidate.id, state.gameMinute);
    if (!deliverPath) continue;

    const count = Math.min(
      MAX_TRANSFER_QUANTITY,
      state.level.unit.truckCapacity,
      freeSlots,
      Math.max(5, Math.min(source.availableBikes, 16)),
    );
    const lowStockBonus = Math.max(0, 1 - candidate.availableBikes / Math.max(1, targetLimit)) * 22;
    const waitBonus = candidate.waitingStudents * 3.5;
    const score = lowStockBonus + waitBonus + count * 0.9 - deliverPath.minutes * 2.4;
    if (score > bestScore) {
      bestScore = score;
      best = {
        sourceId,
        targetId: candidate.id,
        count,
        estimatedMinutes: rounded(pickupMinutes + deliverPath.minutes),
        unitId: bestUnitId,
      };
    }
  }
  return best;
}
