export type StationKind = "dormitory" | "teaching" | "academy" | "study" | "life";
export type StationGlyph =
  | "dormitory"
  | "teaching"
  | "academy"
  | "study"
  | "food"
  | "gate"
  | "hospital"
  | "parcel";
export type GameStatus = "playing" | "finished";
export type GameSpeed = 1 | 2 | 4;
export type ScoreGrade = "S" | "A" | "B" | "C";

export interface Point {
  x: number;
  y: number;
}

export interface CoordinateSystem {
  width: number;
  height: number;
  precision: number;
}

export interface StationConfig {
  id: string;
  name: string;
  shortName: string;
  kind: StationKind;
  glyph?: StationGlyph;
  position: Point;
  population: number;
  capacity: number;
  initialAvailable: number;
  initialLowBattery: number;
  initialUnavailable: number;
  initialWaiting: number;
  initialTrucks?: number;
  initialWorkers?: number;
  isIntersection?: boolean;
}

export interface EdgeConfig {
  id: string;
  from: string;
  to: string;
  points: Point[];
  minutes: number;
  arterial: boolean;
  peakCongestion: number;
}

export type DecorationKind = "water" | "park" | "building";

export interface DecorationConfig {
  id: string;
  type: DecorationKind;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  rotationOrigin?: "center";
  rings?: number;
  shape?: "rectangle" | "ellipse" | "triangle";
}

export interface TimedRouteSegment {
  points: Point[];
  minutes: number;
  arterial?: boolean;
}

export type StationKindWeights = Partial<Record<StationKind, number>>;

export interface DemandSourceRule {
  kind: StationKind;
  share: number;
  destinationKindWeights: StationKindWeights;
}

export interface DemandFlowConfig {
  sources: DemandSourceRule[];
}

export interface DemandWindow {
  id: string;
  label: string;
  startMinute: number;
  endMinute: number;
  baseRate: number;
  originWeights?: Record<string, number>;
  destinationWeights?: Record<string, number>;
  flow?: DemandFlowConfig;
}

export interface TutorialConfig {
  eyebrow: string;
  title: string;
  description: string;
  goal: string;
  steps: string[];
}

export interface UnitConfig {
  truckStartStationId: string;
  truckCount: number;
  truckCapacity: number;
  bikeLimit: number;
  workerCount: number;
  truckWage: number;
  truckName: string;
}

export interface LevelConfig {
  schemaVersion: 1;
  coordinateSystem: CoordinateSystem;
  id: string;
  name: string;
  subtitle: string;
  description: string;
  startMinute: number;
  endMinute: number;
  startingFunds: number;
  bankruptcyLine: number;
  simulationStepMinutes: number;
  complaintFailure: number;
  complaintFailureMinutes?: number;
  disableMaintenance?: boolean;
  tutorial: TutorialConfig;
  stations: StationConfig[];
  edges: EdgeConfig[];
  decorations?: DecorationConfig[];
  demandWindows: DemandWindow[];
  unit: UnitConfig;
}

export interface StationState {
  id: string;
  availableBikes: number;
  lowBatteryBikes: number;
  unavailableBikes: number;
  waitingStudents: number;
  blockedReturning: number;
  waitPressureMinutes: number;
  waitingQueue: WaitingStudent[];
  assignedWorkers: number;
}

export interface WaitingStudent {
  id: number;
  destinationId: string;
  minutesWaiting: number;
}

export type TruckPhase = "pickup" | "loading" | "moving" | "unloading";

export type MaintenanceTaskKind = "recharge" | "return";

export interface TruckLoopState {
  sourceId: string;
  targetId: string;
  requestedCount: number;
  tripsCompleted: number;
  status: "active" | "waiting_bikes" | "waiting_space";
}

export interface DispatchTask {
  kind: "empty" | "transfer";
  sourceId: string;
  targetId: string;
  pickupFromId?: string;
  requestedCount: number;
  loadedCount: number;
  phase: TruckPhase;
  phaseMinutesRemaining: number;
  routeMinutes: number;
  route: Point[];
  routeSegments?: TimedRouteSegment[];
}

export interface DispatchUnitState {
  id: string;
  name: string;
  type: "flatbed";
  stationId: string;
  capacity: number;
  status: "idle" | "busy";
  task: DispatchTask | null;
  loop?: TruckLoopState | null;
  wageCharged: boolean;
}

export type WorkerPhase = "moving" | "working";

export interface WorkerTask {
  kind: "auto";
  sourceId: string;
  targetId: string;
  phase: WorkerPhase;
  phaseMinutesRemaining: number;
  routeMinutes: number;
  route: Point[];
  routeSegments?: TimedRouteSegment[];
}

export interface WorkerUnitState {
  id: string;
  name: string;
  stationId: string;
  status: "idle" | "busy";
  task: WorkerTask | null;
}

export interface TripVisual {
  id: string;
  fromId: string;
  toId: string;
  route: Point[];
  routeSegments?: TimedRouteSegment[];
  startedAt: number;
  arrivesAt: number;
  batteryAtStart: number;
}

export type LogTone = "info" | "success" | "warning" | "danger";

export interface GameLog {
  id: number;
  minute: number;
  title: string;
  detail: string;
  tone: LogTone;
}

export type StudentVoiceMood = "positive" | "neutral" | "negative";

export interface StudentVoice {
  id: number;
  minute: number;
  stationId: string;
  text: string;
  mood: StudentVoiceMood;
  emoji: string;
}

export interface TutorialProgress {
  dispatchedBeforePeak: boolean;
  bikesRelocated: number;
  sawPeak: boolean;
}

export type IssueKind = "wait_cancel" | "return_block";

export interface IssueSummary {
  stationId: string;
  kind: IssueKind;
  affectedStudents: number;
  affectedMinutes: number;
  complaintAdded: number;
  firstMinute: number;
  lastMinute: number;
}

export interface GameState {
  level: LevelConfig;
  seed: number;
  gameMinute: number;
  speed: GameSpeed;
  paused: boolean;
  status: GameStatus;
  funds: number;
  complaint: number;
  complaintDangerMinutes: number;
  compliance: number;
  stations: StationState[];
  units: DispatchUnitState[];
  workers: WorkerUnitState[];
  trips: TripVisual[];
  logs: GameLog[];
  voices: StudentVoice[];
  ridesCompleted: number;
  abandonedStudents: number;
  complainedStudents: number;
  complaintsFromAbandonment: number;
  cancelledWaitMinutes: number;
  revenue: number;
  wageSpent: number;
  tutorial: TutorialProgress;
  issues: IssueSummary[];
  endReason: "closing" | "complaint" | "bankruptcy" | null;
  score: number;
  stars: number;
  grade: ScoreGrade | null;
}

export interface GameEngineSnapshot {
  version: 1;
  state: GameState;
  randomState: number;
  accumulatedRealMinutes: number;
  demandAccumulators: Array<[string, number]>;
  logSequence: number;
  voiceSequence: number;
  waitingSequence: number;
  nextVoiceMinute: number;
  maintenanceCooldowns: Array<[string, number]>;
}

export interface DispatchResult {
  ok: boolean;
  message: string;
  unitId?: string;
  workerId?: string;
  wageChargedNow?: boolean;
  count?: number;
}

export interface PathResult {
  stationIds: string[];
  edgeIds: string[];
  points: Point[];
  segments: TimedRouteSegment[];
  minutes: number;
}
