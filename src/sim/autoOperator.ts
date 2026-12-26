import type { GameEngine } from "./GameEngine";
import { stationBikeLimit, stationOccupancy } from "./GameEngine";
import { findShortestPath } from "./pathfinding";

export interface AutoOperatorOptions {
  /** 每次决策之间的最小游戏分钟间隔（默认 2.5 分钟，兼顾流畅与观感）。 */
  intervalMinutes?: number;
  /** 夜间预置达标且全队空闲时，是否自动快进至黎明以支持无人值守跨日观察。 */
  autoSkipNightPrep?: boolean;
}

export interface AutoOperatorStats {
  dispatches: number;
  emptyMoves: number;
  workerMoves: number;
  nightSkips: number;
  lastDecisionMinute: number;
  lastActionText: string;
}

/**
 * 独立可复用的沙盒自动运营控制器。
 * 严格只调用 GameEngine 公开调度接口（无任何作弊、注水或私改状态），
 * 当前仅供调试模式独立按钮启用，后续可直接独立为正式「观战/智能托管」模块。
 */
export class AutoOperator {
  private readonly intervalMinutes: number;
  private readonly autoSkipNightPrep: boolean;
  private stats: AutoOperatorStats = {
    dispatches: 0,
    emptyMoves: 0,
    workerMoves: 0,
    nightSkips: 0,
    lastDecisionMinute: Number.NEGATIVE_INFINITY,
    lastActionText: "自动运营待命中",
  };

  constructor(options?: AutoOperatorOptions) {
    this.intervalMinutes = Math.max(0.5, options?.intervalMinutes ?? 2.5);
    this.autoSkipNightPrep = options?.autoSkipNightPrep ?? true;
  }

  reset() {
    this.stats = {
      dispatches: 0,
      emptyMoves: 0,
      workerMoves: 0,
      nightSkips: 0,
      lastDecisionMinute: Number.NEGATIVE_INFINITY,
      lastActionText: "自动运营待命中",
    };
  }

  getStats(): AutoOperatorStats {
    return { ...this.stats };
  }

  /** 按游戏时间节奏评估一次全校态势并下发调度指令；返回是否执行了至少一个动作。 */
  tick(engine: GameEngine, force = false): boolean {
    const state = engine.getState();
    if (state.status !== "playing") return false;
    if (!force && state.gameMinute - this.stats.lastDecisionMinute < this.intervalMinutes) {
      return false;
    }
    this.stats.lastDecisionMinute = state.gameMinute;

    const { level } = state;
    const nightPrep = engine.getNightPrepProgress();
    const weights = engine.getDemandWeights();
    const rate = engine.getCurrentWindow()?.baseRate ?? 0;
    const originSum = Object.values(weights.originWeights).reduce((a, b) => a + b, 0) || 1;
    const operational = state.stations.filter(
      (s) => !level.stations.find((cfg) => cfg.id === s.id)?.isIntersection,
    );

    const prepTargetMap = new Map(
      (nightPrep?.stations ?? []).map((item) => [item.stationId, item.target]),
    );

    const distance = (a: string, b: string) =>
      a === b
        ? 0
        : (findShortestPath(level, a, b, state.gameMinute)?.minutes ?? Number.POSITIVE_INFINITY);

    const reserve = (stationId: string) => {
      const limit = stationBikeLimit(level, stationId);
      if (nightPrep?.active) {
        const target = prepTargetMap.get(stationId);
        return target !== undefined ? Math.min(limit - 1, target + 3) : 0;
      }
      const raw = 5 + 12 * rate * ((weights.originWeights[stationId] ?? 0) / originSum);
      return Math.min(Math.max(4, limit * 0.72), raw);
    };

    const incoming = new Map<string, number>();
    const outgoing = new Map<string, number>();
    for (const unit of state.units) {
      const task = unit.task;
      if (!task || task.kind !== "transfer") continue;
      const quantity =
        task.phase === "loading" || task.phase === "pickup" ? task.requestedCount : task.loadedCount;
      incoming.set(task.targetId, (incoming.get(task.targetId) ?? 0) + quantity);
      if (task.phase === "loading" || task.phase === "pickup") {
        outgoing.set(task.sourceId, (outgoing.get(task.sourceId) ?? 0) + quantity);
      }
    }

    const usable = (station: (typeof operational)[number]) =>
      station.availableBikes - (outgoing.get(station.id) ?? 0);

    const freeSpace = (station: (typeof operational)[number]) =>
      stationBikeLimit(level, station.id) - stationOccupancy(station) - (incoming.get(station.id) ?? 0);

    const deficit = (station: (typeof operational)[number]) =>
      Math.min(
        freeSpace(station),
        reserve(station.id) + station.waitingStudents - station.availableBikes - (incoming.get(station.id) ?? 0),
      );

    const surplus = (station: (typeof operational)[number]) => {
      if (nightPrep?.active && prepTargetMap.has(station.id)) return 0;
      const limit = stationBikeLimit(level, station.id);
      const occRatio = stationOccupancy(station) / Math.max(1, limit);
      // 若站点即将满位或正在发生还车阻塞，主动视作高优先级清淤余量
      if (!nightPrep?.active && (station.blockedReturning > 0 || occRatio >= 0.88)) {
        return Math.max(usable(station) - reserve(station.id), Math.min(usable(station), 14));
      }
      return usable(station) - reserve(station.id);
    };

    let acted = false;
    const minDeficit = nightPrep?.active ? 2 : 4;
    const minSurplus = nightPrep?.active ? 4 : 6;

    // 1. 拖车调度（支持直接装运、跨站连贯调运、与满站清淤）
    for (const unit of state.units) {
      if (unit.status !== "idle" || unit.task || unit.loop) continue;
      const here = engine.getStation(unit.stationId);
      if (!here) continue;

      const allTargets = operational
        .filter((s) => deficit(s) >= minDeficit)
        .sort(
          (a, b) =>
            (deficit(b) + b.waitingStudents * 2.2) / (2 + distance(here.id, b.id)) -
            (deficit(a) + a.waitingStudents * 2.2) / (2 + distance(here.id, a.id)),
        );

      const remoteTarget = allTargets.find((s) => s.id !== here.id);
      if (surplus(here) >= minDeficit && remoteTarget) {
        const quantity = Math.floor(Math.min(unit.capacity, surplus(here), deficit(remoteTarget)));
        if (quantity >= minDeficit) {
          const res = engine.issueTruckDispatch(here.id, remoteTarget.id, quantity, unit.id);
          if (res.ok) {
            this.stats.dispatches += 1;
            this.stats.lastActionText = `${unit.name} ${res.message}`;
            incoming.set(remoteTarget.id, (incoming.get(remoteTarget.id) ?? 0) + quantity);
            outgoing.set(here.id, (outgoing.get(here.id) ?? 0) + quantity);
            acted = true;
            continue;
          }
        }
      }

      if (allTargets.length > 0) {
        const target = allTargets[0]!;
        const sources = operational
          .filter((s) => s.id !== here.id && s.id !== target.id && surplus(s) >= minSurplus)
          .sort(
            (a, b) =>
              Math.min(unit.capacity, surplus(b)) / (2 + distance(here.id, b.id) + distance(b.id, target.id)) -
              Math.min(unit.capacity, surplus(a)) / (2 + distance(here.id, a.id) + distance(a.id, target.id)),
          );
        const source = sources[0];
        if (source) {
          const quantity = Math.floor(Math.min(unit.capacity, surplus(source), deficit(target)));
          if (quantity >= minDeficit) {
            const res = engine.issueChainedTruckDispatch(source.id, target.id, quantity, unit.id);
            if (res.ok) {
              this.stats.dispatches += 1;
              this.stats.lastActionText = `${unit.name} ${res.message}`;
              incoming.set(target.id, (incoming.get(target.id) ?? 0) + quantity);
              outgoing.set(source.id, (outgoing.get(source.id) ?? 0) + quantity);
              acted = true;
              continue;
            }
          }
          const moveRes = engine.issueEmptyMove(source.id, unit.id);
          if (moveRes.ok) {
            this.stats.emptyMoves += 1;
            this.stats.lastActionText = `${unit.name} ${moveRes.message}`;
            acted = true;
            continue;
          }
        }
      }

      // 兜底清淤：如果没有显著缺车站，但有站点还车受阻/爆满，主动清运到空位最多的站点
      if (!nightPrep?.active) {
        const congested = operational
          .filter(
            (s) =>
              (s.blockedReturning > 0 || stationOccupancy(s) / Math.max(1, stationBikeLimit(level, s.id)) >= 0.92) &&
              usable(s) >= 8,
          )
          .sort((a, b) => b.blockedReturning - a.blockedReturning || usable(b) - usable(a))[0];
        if (congested) {
          const receiver = operational
            .filter((s) => s.id !== congested.id && freeSpace(s) >= 10)
            .sort((a, b) => freeSpace(b) / (2 + distance(congested.id, b.id)) - freeSpace(a) / (2 + distance(congested.id, a.id)))[0];
          if (receiver) {
            const quantity = Math.floor(Math.min(unit.capacity, usable(congested), freeSpace(receiver), 14));
            if (quantity >= 6) {
              const res = engine.issueChainedTruckDispatch(congested.id, receiver.id, quantity, unit.id);
              if (res.ok) {
                this.stats.dispatches += 1;
                this.stats.lastActionText = `清淤 ${res.message}`;
                incoming.set(receiver.id, (incoming.get(receiver.id) ?? 0) + quantity);
                outgoing.set(congested.id, (outgoing.get(congested.id) ?? 0) + quantity);
                acted = true;
              }
            }
          }
        }
      }
    }

    // 2. 维修工人巡检补电与疏导
    if (!level.disableMaintenance && state.workers.length > 0) {
      for (const worker of state.workers) {
        if (worker.status !== "idle" || worker.task) continue;
        const here = engine.getStation(worker.stationId);
        if (!here) continue;
        const minLowHere = nightPrep?.active ? 1 : 2;
        if (here.lowBatteryBikes >= minLowHere || here.blockedReturning >= 1) continue;

        const occupiedTargets = new Set(
          state.workers
            .filter((w) => w.id !== worker.id)
            .map((w) => w.task?.targetId ?? w.stationId),
        );
        const minLowTarget = nightPrep?.active ? 1 : 3;
        const target = operational
          .filter(
            (s) =>
              s.id !== here.id &&
              !occupiedTargets.has(s.id) &&
              (s.lowBatteryBikes >= minLowTarget || s.blockedReturning >= 1) &&
              stationOccupancy(s) < stationBikeLimit(level, s.id),
          )
          .sort(
            (a, b) =>
              (b.lowBatteryBikes + b.blockedReturning * 3) / (2 + distance(here.id, b.id)) -
              (a.lowBatteryBikes + a.blockedReturning * 3) / (2 + distance(here.id, a.id)),
          )[0];

        if (target) {
          const res = engine.issueWorkerTask(worker.id, target.id);
          if (res.ok) {
            this.stats.workerMoves += 1;
            this.stats.lastActionText = res.message;
            acted = true;
          }
        }
      }
    }

    // 3. 夜间预置达标后自动快进至黎明（便于无人值守连续观察多日沙盒）
    if (
      this.autoSkipNightPrep &&
      nightPrep?.active &&
      nightPrep.allMet &&
      nightPrep.remainingMinutes > 15 &&
      state.units.every((u) => u.status === "idle") &&
      state.workers.every((w) => w.status === "idle")
    ) {
      const skip = engine.fastForwardNightPrep();
      if (skip.ok) {
        this.stats.nightSkips += 1;
        this.stats.lastActionText = skip.message;
        acted = true;
      }
    }

    return acted;
  }
}
