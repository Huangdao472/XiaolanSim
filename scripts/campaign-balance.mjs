// A reproducible, non-omniscient policy: inspect only current inventory/window every
// four game minutes. All actions go through the public engine APIs; no debug jump,
// injected bikes/funds, snapshot mutation, or private simulation methods.
export const BALANCE_SEEDS = [7, 42, 2025, 8102, 65537];
export const ADVANCED_GOALS = { 7: 300, 8: 500, 9: 700 };

export function runCampaignSimulation(api, level, seed, policy = 'balanced') {
  const { GameEngine, stationBikeLimit, stationOccupancy, findShortestPath } = api;
  const engine = new GameEngine(level, seed);
  let dispatches = 0, emptyMoves = 0, workerMoves = 0, maxComplaint = 0;
  let complaintMinutes = 0, blockedMinutes = 0, elapsed = 0;
  const distance = (a, b) => a === b ? 0 : findShortestPath(level, a, b, engine.getState().gameMinute)?.minutes ?? Infinity;
  function schedule() {
    const state = engine.getState();
    const weights = engine.getDemandWeights();
    const rate = engine.getCurrentWindow()?.baseRate ?? 0;
    const originSum = Object.values(weights.originWeights).reduce((a, b) => a + b, 0) || 1;
    const reserve = id => 5 + 12 * rate * (weights.originWeights[id] ?? 0) / originSum;
    const incoming = new Map(), outgoing = new Map();
    for (const unit of state.units) {
      const task = unit.task;
      if (task?.kind !== 'transfer') continue;
      const quantity = task.phase === 'loading' ? task.requestedCount : task.loadedCount;
      incoming.set(task.targetId, (incoming.get(task.targetId) ?? 0) + quantity);
      if (task.phase === 'loading') outgoing.set(task.sourceId, (outgoing.get(task.sourceId) ?? 0) + quantity);
    }
    const usable = station => station.availableBikes - (outgoing.get(station.id) ?? 0);
    const deficit = station => Math.min(
      stationBikeLimit(level, station.id) - stationOccupancy(station) - (incoming.get(station.id) ?? 0),
      reserve(station.id) + station.waitingStudents - station.availableBikes - (incoming.get(station.id) ?? 0));
    const surplus = station => usable(station) - reserve(station.id);
    for (const unit of state.units) {
      if (unit.status !== 'idle') continue;
      const here = engine.getStation(unit.stationId);
      const targets = state.stations.filter(s => s.id !== here.id && deficit(s) >= 4)
        .sort((a, b) => (deficit(b) + b.waitingStudents * 2) / (2 + distance(here.id, b.id)) -
          (deficit(a) + a.waitingStudents * 2) / (2 + distance(here.id, a.id)));
      const target = targets[0];
      if (!target) continue;
      if (surplus(here) >= 4) {
        const quantity = Math.floor(Math.min(20, surplus(here), deficit(target)));
        if (quantity >= 4 && engine.issueTruckDispatch(here.id, target.id, quantity, unit.id).ok) {
          dispatches++;
          incoming.set(target.id, (incoming.get(target.id) ?? 0) + quantity);
          outgoing.set(here.id, (outgoing.get(here.id) ?? 0) + quantity);
        }
      } else {
        const sources = state.stations.filter(s => s.id !== here.id && surplus(s) >= 6)
          .sort((a, b) => Math.min(20, surplus(b)) / (2 + distance(here.id, b.id) + distance(b.id, target.id)) -
            Math.min(20, surplus(a)) / (2 + distance(here.id, a.id) + distance(a.id, target.id)));
        const source = sources[0];
        if (source && engine.issueEmptyMove(source.id, unit.id).ok) emptyMoves++;
      }
    }
    for (const worker of state.workers) {
      if (worker.status !== 'idle') continue;
      const here = engine.getStation(worker.stationId);
      if (here.lowBatteryBikes >= 2 || here.blockedReturning >= 1) continue;
      const occupiedTargets = new Set(state.workers.filter(w => w.id !== worker.id).map(w => w.task?.targetId ?? w.stationId));
      const target = state.stations.filter(s => s.id !== here.id && !occupiedTargets.has(s.id) &&
          s.lowBatteryBikes >= 3 && stationOccupancy(s) < stationBikeLimit(level, s.id))
        .sort((a, b) => b.lowBatteryBikes / (2 + distance(here.id, b.id)) - a.lowBatteryBikes / (2 + distance(here.id, a.id)))[0];
      if (target && engine.issueWorkerTask(worker.id, target.id).ok) workerMoves++;
    }
  }
  while (engine.getState().status === 'playing') {
    if (policy === 'balanced' || (policy === 'steady' && elapsed % 8 === 0)) schedule();
    // Keep sampling comparable across strategies and respect the configured 0.1 step.
    for (let minute = 0; minute < 4 && engine.getState().status === 'playing'; minute++) {
      engine.advanceGameMinutes(1);
      const state = engine.getState();
      maxComplaint = Math.max(maxComplaint, state.complaint);
      complaintMinutes += state.complaint;
      blockedMinutes += state.stations.reduce((sum, s) => sum + s.blockedReturning, 0);
      elapsed++;
      for (const station of state.stations) {
        if (stationOccupancy(station) > stationBikeLimit(level, station.id) + 1e-7 ||
            [station.availableBikes, station.lowBatteryBikes, station.unavailableBikes].some(n => n < 0)) {
          throw new Error(`Invalid inventory ${level.id}/${seed}/${station.id}`);
        }
      }
    }
  }
  const state = engine.getState();
  return {
    level: level.id, seed, policy, endReason: state.endReason,
    endMinute: Number(state.gameMinute.toFixed(1)), score: state.score, stars: state.stars,
    complaint: Number(state.complaint.toFixed(2)), maxComplaint: Number(maxComplaint.toFixed(2)),
    meanComplaint: Number((complaintMinutes / elapsed).toFixed(2)),
    rides: state.ridesCompleted, abandoned: state.abandonedStudents,
    blockedMinutes: Number(blockedMinutes.toFixed(1)),
    relocated: state.tutorial.bikesRelocated, dispatches, emptyMoves, workerMoves,
    funds: Number(state.funds.toFixed(1)),
  };
}
