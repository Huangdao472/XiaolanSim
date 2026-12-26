import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { audioManager } from "../audio/audioManager";
import { MapCanvas } from "../components/MapCanvas";
import { campaignLevelAt, resolveUnlockedTools } from "../content/campaign";
import { loadEndlessRecords, recordEndlessRunResult } from "../content/endlessRecords";
import { syncEndlessRunToCloud } from "../content/endlessSync";
import {
  clearLevelTutorialsSeen,
  hasSeenEndlessTutorial,
  hasSeenLevelTutorial,
  markEndlessTutorialSeen,
  markLevelTutorialSeen,
  markTutorialPlayed,
} from "../content/lastAction";
import { parseLevelConfig } from "../content/loadLevel";
import { clearRunSnapshot, loadRunSnapshot, saveRunSnapshot } from "../content/runSave";
import { formatDayPrefix, formatDayTime, formatGameTime, getMinuteOfDay, MINUTES_PER_DAY } from "../lib/format";
import { registerBackHandler, subscribeAppActive } from "../lib/nativeBridge";
import { useAnimatedNumber } from "../lib/useAnimatedNumber";
import type { MapFitMode, MapRenderer, MapTheme, TutorialCanvasGuide } from "../render/MapRenderer";
import { AutoOperator } from "../sim/autoOperator";
import {
  ENDLESS_CAPACITY_UPGRADE_STEP,
  ENDLESS_DAY_START_MINUTE,
  quoteEndlessUpgrades,
} from "../sim/endless";
import {
  GameEngine,
  MAX_TRANSFER_QUANTITY,
  recommendStationClear,
  recommendStationRefill,
  recommendTransferCount,
  stationBikeLimit,
  stationOccupancy,
} from "../sim/GameEngine";
import type { GameSpeed, LevelConfig } from "../types/game";
import { DebugDrawer } from "./DebugDrawer";
import { Icon } from "./Icons";
import { ReportModal } from "./ReportModal";
import { SettingsModal } from "./SettingsModal";
import { TutorialOverlay, type TutorialTourStep } from "./TutorialOverlay";
import { stationDemandColor, stationGlyph, stationGlyphIcons } from "./stationVisuals";
import styles from "./GameScreen.module.css";

interface GameScreenProps {
  level: LevelConfig;
  levelNumber: number;
  highestUnlocked?: number;
  customRun?: boolean;
  endlessMode?: boolean;
  theme: MapTheme;
  debugEnabled: boolean;
  debugEntryUnlocked?: boolean;
  loading: boolean;
  musicEnabled: boolean;
  soundEnabled: boolean;
  musicVolume?: number;
  soundVolume?: number;
  onThemeChange: (theme: MapTheme) => void;
  onMusicChange: (enabled: boolean) => void;
  onSoundChange: (enabled: boolean) => void;
  onMusicVolumeChange?: (volume: number) => void;
  onSoundVolumeChange?: (volume: number) => void;
  onDebugChange: (enabled: boolean) => void;
  onExit: () => void;
  exitLabel?: string;
  onRestart: () => void;
  onLoadLevel: (level: LevelConfig) => void;
  onLevelComplete: (stars: number, score: number) => void;
  onNextLevel: () => void;
  onUnlockAll: () => void;
  onResetFreshPlay?: () => void;
  hasNextLevel: boolean;
}

type DispatchMode = "idle" | "pickSource" | "pickTarget" | "moveTarget" | "loopTarget";

interface ToastNotice {
  text: string;
  tone: "info" | "error" | "success";
  undo?: { label: string; run: () => void };
}

const PORTRAIT_QUERY = "(max-width: 760px), (orientation: portrait)";
const TRANSFER_PRESETS = [0, 5, 10, 15, MAX_TRANSFER_QUANTITY];

function detectPortrait() {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(PORTRAIT_QUERY).matches
    : false;
}

export function GameScreen({
  level,
  levelNumber,
  highestUnlocked = 1,
  customRun = false,
  endlessMode = false,
  theme,
  debugEnabled,
  debugEntryUnlocked = false,
  loading,
  musicEnabled,
  soundEnabled,
  musicVolume = 80,
  soundVolume = 80,
  onThemeChange,
  onMusicChange,
  onSoundChange,
  onMusicVolumeChange,
  onSoundVolumeChange,
  onDebugChange,
  onExit,
  exitLabel,
  onRestart,
  onLoadLevel,
  onLevelComplete,
  onNextLevel,
  onUnlockAll,
  onResetFreshPlay,
  hasNextLevel,
}: GameScreenProps) {
  const tools = resolveUnlockedTools({
    level,
    levelNumber,
    highestUnlocked,
    debugEnabled,
    customRun,
  });
  const levelCampaign = levelNumber > 0 ? campaignLevelAt(levelNumber) : null;
  const shouldShowIntroTutorial =
    !customRun &&
    (endlessMode
      ? !hasSeenEndlessTutorial()
      : ((levelNumber >= 1 && levelNumber <= 5) || levelNumber === 10) &&
        !hasSeenLevelTutorial(levelNumber));

  const [initialRun] = useState(() => {
    const nextEngine = new GameEngine(level, undefined, endlessMode ? { endless: true } : undefined);
    const saved = loadRunSnapshot(level);
    const resumed = Boolean(saved && nextEngine.restoreSnapshot(saved.snapshot));
    if (loading) nextEngine.setPaused(true);
    else if (resumed) nextEngine.setPaused(false);
    else if (shouldShowIntroTutorial) nextEngine.setPaused(true);
    return { engine: nextEngine, resumed };
  });
  const engine = initialRun.engine;
  const [, refresh] = useState(0);
  const [isPortrait, setIsPortrait] = useState(detectPortrait);
  const [mapFitMode, setMapFitMode] = useState<MapFitMode>(() =>
    detectPortrait() ? "cover" : "contain",
  );
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState(() => engine.getState().units[0]?.id ?? "");
  const [selectedWorkerId, setSelectedWorkerId] = useState(
    () => engine.getState().workers[0]?.id ?? "",
  );
  const [transferQuantities, setTransferQuantities] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      engine.getState().units.map((unit) => [unit.id, Math.min(12, unit.capacity)]),
    ),
  );
  const [dispatchMode, setDispatchMode] = useState<DispatchMode>("idle");
  const [dispatchSourceId, setDispatchSourceId] = useState<string | null>(null);
  const [truckOrderMode, setTruckOrderMode] = useState<"once" | "loop">("once");
  const [systemPaused, setSystemPaused] = useState(false);
  const [tacticalFrozen, setTacticalFrozen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const [latestLogVisible, setLatestLogVisible] = useState(false);
  const [missionOpen, setMissionOpen] = useState(false);
  const [tutorialOpen, setTutorialOpen] = useState(false);
  const [truckPanelOpen, setTruckPanelOpen] = useState(false);
  const [workerPanelOpen, setWorkerPanelOpen] = useState(false);
  const [maintenanceTarget, setMaintenanceTarget] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [voiceToastVisible, setVoiceToastVisible] = useState(false);
  const [unreadVoices, setUnreadVoices] = useState(0);
  const [voiceClosing, setVoiceClosing] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [showRoutes, setShowRoutes] = useState(false);
  const [endlessShopOpen, setEndlessShopOpen] = useState(false);
  const [autoOperateEnabled, setAutoOperateEnabled] = useState(false);
  const autoOperatorRef = useRef<AutoOperator | null>(null);
  if (!autoOperatorRef.current) {
    autoOperatorRef.current = new AutoOperator({ intervalMinutes: 2.5, autoSkipNightPrep: true });
  }
  const lastEndlessDayRef = useRef<number>(engine.getState().endless?.day ?? 1);
  const [viewedDorm, setViewedDorm] = useState(false);
  const [showTutorial, setShowTutorial] = useState(shouldShowIntroTutorial && !initialRun.resumed);
  const [tutorialStep, setTutorialStep] = useState(0);
  const [toast, setToast] = useState<ToastNotice | null>(
    initialRun.resumed ? { text: "已恢复上次运营进度", tone: "success" } : null,
  );
  const lastWindowIdRef = useRef<string | null>(null);
  const lastVoiceIdRef = useRef<number | null>(null);
  const lastLogIdRef = useRef<number | null>(null);
  const logPreviewTimerRef = useRef<number | null>(null);
  const voiceCloseTimerRef = useRef<number | null>(null);
  const mapRendererRef = useRef<MapRenderer | null>(null);
  const mapStageRef = useRef<HTMLElement | null>(null);
  const topHudRef = useRef<HTMLElement | null>(null);
  const hudLeftRef = useRef<HTMLDivElement | null>(null);
  const statusDockRef = useRef<HTMLDivElement | null>(null);
  const objectiveButtonRef = useRef<HTMLButtonElement | null>(null);
  const topControlsRef = useRef<HTMLDivElement | null>(null);
  const pauseButtonRef = useRef<HTMLButtonElement | null>(null);
  const voiceDockRef = useRef<HTMLButtonElement | null>(null);
  const intelDockRef = useRef<HTMLButtonElement | null>(null);
  const truckButtonRef = useRef<HTMLButtonElement | null>(null);
  const workerButtonRef = useRef<HTMLButtonElement | null>(null);
  const truckTransferBtnRef = useRef<HTMLButtonElement | null>(null);
  const truckLoopTabRef = useRef<HTMLButtonElement | null>(null);
  const truckLoopStartRef = useRef<HTMLButtonElement | null>(null);
  const workerQuickDispatchRef = useRef<HTMLButtonElement | null>(null);
  const workerPickBtnRef = useRef<HTMLButtonElement | null>(null);
  const stationSmartActionRef = useRef<HTMLButtonElement | null>(null);
  const [tutorialDone, setTutorialDone] = useState({
    station: false,
    mission: false,
    intel: false,
    truck: false,
    worker: false,
    firstDispatch: false,
    workerDispatch: false,
    tacticalPause: false,
    dragDispatch: false,
    smartAction: false,
    loopStart: false,
  });
  const [hudResourceWrapped, setHudResourceWrapped] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 540 : false,
  );
  const completedRef = useRef(false);
  const saveEnabledRef = useRef(true);
  const backgroundPausedRef = useRef(false);
  const backHandlerRef = useRef<() => boolean>(() => false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(PORTRAIT_QUERY);
    const sync = () => {
      setIsPortrait(media.matches);
      setMapFitMode(media.matches ? "cover" : "contain");
    };
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  // 仅当左右控件实际挤压掉中间三枚资源胶囊的可用空间时，才将资源胶囊换到第二行
  useEffect(() => {
    const hud = topHudRef.current;
    const left = hudLeftRef.current;
    const middle = statusDockRef.current;
    const right = topControlsRef.current;
    if (!hud || !left || !middle || !right) return;

    const measure = () => {
      const computed = window.getComputedStyle(hud);
      const padX =
        (parseFloat(computed.paddingLeft) || 0) +
        (parseFloat(computed.paddingRight) || 0);
      const available = hud.clientWidth - padX;
      const leftW = left.getBoundingClientRect().width;
      const middleW = middle.getBoundingClientRect().width;
      const rightW = right.getBoundingClientRect().width;
      const needed = leftW + middleW + rightW + 16;

      setHudResourceWrapped((prev) => (prev ? available < needed + 10 : available < needed));
    };

    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(hud);
    observer?.observe(left);
    observer?.observe(middle);
    observer?.observe(right);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const state = engine.getState();
  const currentWindow = engine.getCurrentWindow();
  const nightPrep = engine.getNightPrepProgress();
  const dayPrefix = formatDayPrefix(
    state.gameMinute,
    state.level.startMinute,
    Boolean(state.endless?.enabled),
  ).trim();
  const demandWeights = engine.getDemandWeights();
  const baseRate = currentWindow?.baseRate ?? 0;

  const selectedStation = state.stations.find((station) => station.id === selectedStationId);
  const selectedConfig = state.level.stations.find((station) => station.id === selectedStationId);
  const selectedUnit =
    state.units.find((unit) => unit.id === selectedUnitId) ?? state.units[0] ?? null;
  const selectedWorker =
    state.workers.find((worker) => worker.id === selectedWorkerId) ?? state.workers[0] ?? null;
  const transferQuantity = selectedUnit
    ? transferQuantities[selectedUnit.id] ?? Math.min(12, selectedUnit.capacity)
    : 0;
  const truckStation = state.level.stations.find(
    (station) => station.id === selectedUnit?.stationId,
  );
  const truckStationState = state.stations.find(
    (station) => station.id === selectedUnit?.stationId,
  );
  const workerStation = state.level.stations.find(
    (station) => station.id === selectedWorker?.stationId,
  );
  const workerStationState = state.stations.find(
    (station) => station.id === selectedWorker?.stationId,
  );
  const latestVoice = state.voices[0] ?? null;
  const latestLog = state.logs[0] ?? null;
  const animatedFunds = useAnimatedNumber(Math.round(state.funds), 240);
  const animatedComplaint = useAnimatedNumber(Math.round(state.complaint), 240);
  const animatedCompliance = useAnimatedNumber(Math.round(state.compliance), 240);
  const shiftProgress = state.endless?.enabled
    ? (((getMinuteOfDay(state.gameMinute) - ENDLESS_DAY_START_MINUTE + MINUTES_PER_DAY) %
        MINUTES_PER_DAY) /
        MINUTES_PER_DAY) *
      100
    : Math.max(
        0,
        Math.min(
          100,
          ((state.gameMinute - state.level.startMinute) /
            Math.max(1, state.level.endMinute - state.level.startMinute)) *
            100,
        ),
      );
  const complaintLimit = Math.max(1, state.level.complaintFailure);
  const complaintDangerLimit = state.level.complaintFailureMinutes ?? 12;
  const complaintRatio = Math.max(0, Math.min(100, (state.complaint / complaintLimit) * 100));
  const complaintTone =
    state.complaint >= complaintLimit * 0.85 || state.complaintDangerMinutes > 0
      ? "danger"
      : state.complaint >= complaintLimit * 0.58
        ? "warning"
        : "calm";
  const complaintRemainingMinutes = Math.max(
    0,
    Math.ceil(complaintDangerLimit - state.complaintDangerMinutes),
  );
  const idleTruckCount = state.units.filter((unit) => unit.status === "idle").length;
  const idleWorkerCount = state.workers.filter((worker) => worker.status === "idle").length;

  // 找出最急需维修工人前往的站点（有低电量或还车受阻且与当前工人不在同站）
  const urgentMaintenanceStation = selectedWorker
    ? state.stations
        .map((st) => ({
          st,
          cfg: state.level.stations.find((item) => item.id === st.id),
          score: st.blockedReturning * 3 + st.lowBatteryBikes,
        }))
        .filter(
          (item) =>
            item.cfg &&
            !item.cfg.isIntersection &&
            item.score > 0 &&
            item.st.id !== selectedWorker.stationId,
        )
        .sort((a, b) => b.score - a.score)[0] ?? null
    : null;

  const handleRendererReady = useCallback((renderer: MapRenderer) => {
    mapRendererRef.current = renderer;
  }, []);

  const stationPoint =
    !isPortrait && selectedStationId && mapRendererRef.current
      ? mapRendererRef.current.getStationScreenPosition(selectedStationId, state)
      : null;
  const mapViewport = mapRendererRef.current?.getViewportSize();
  const mapWidth = mapViewport?.width ?? 360;
  const stationCardWidth = Math.min(312, Math.max(256, mapWidth - 24));
  const stationCardLeft = stationPoint
    ? Math.min(
        Math.max(stationPoint.x, stationCardWidth / 2 + 12),
        (mapViewport?.width ?? stationPoint.x) - stationCardWidth / 2 - 12,
      )
    : 0;
  const stationCardBelow = Boolean(stationPoint && stationPoint.y < 280);

  const openSystemPause = () => {
    audioManager.playSfx("modalOpen");
    setSystemPaused(true);
    engine.setPaused(true);
    refresh((value) => value + 1);
  };

  const closeSystemPause = () => {
    audioManager.playSfx("toggleOn");
    setSystemPaused(false);
    engine.setPaused(settingsOpen || tacticalFrozen || showTutorial);
    refresh((value) => value + 1);
  };

  const openSettings = () => {
    setSystemPaused(false);
    setSettingsOpen(true);
    engine.setPaused(true);
    refresh((value) => value + 1);
  };

  const closeSettings = () => {
    setSettingsOpen(false);
    if (state.status === "playing") {
      engine.setPaused(systemPaused || tacticalFrozen || showTutorial);
    }
    refresh((value) => value + 1);
  };

  const toggleTacticalFreeze = () => {
    if (state.status !== "playing") return;
    setSystemPaused(false);
    setTacticalFrozen((prev) => {
      const next = !prev;
      if (!showTutorial) engine.setPaused(next);
      audioManager.playSfx(next ? "toggleOff" : "toggleOn");
      return next;
    });
    refresh((value) => value + 1);
  };

  useEffect(() => {
    if (!debugEnabled && autoOperateEnabled) {
      setAutoOperateEnabled(false);
    }
  }, [debugEnabled, autoOperateEnabled]);

  useEffect(() => {
    if (!nightPrep?.active && endlessShopOpen) {
      setEndlessShopOpen(false);
    }
  }, [nightPrep?.active, endlessShopOpen]);

  useEffect(() => {
    const day = state.endless?.day;
    if (!day) return;
    if (day > lastEndlessDayRef.current) {
      lastEndlessDayRef.current = day;
      audioManager.playSfx("task");
      setToast({
        text: `第 ${day} 天开启 ${state.endless?.currentModifier.name ?? ""}`.trim(),
        tone: "success",
      });
      void syncEndlessRunToCloud({
        level,
        snapshot: engine.toSnapshot(),
        records: loadEndlessRecords(),
      });
    }
  }, [engine, level, state.endless?.day, state.endless?.currentModifier.name]);

  useEffect(() => {
    let frame = 0;
    let lastRefresh = 0;
    let lastSignature = "";
    const update = (now: number) => {
      if (now - lastRefresh >= 100) {
        lastRefresh = now;
        const current = engine.getState();
        if (
          debugEnabled &&
          autoOperateEnabled &&
          current.status === "playing" &&
          !current.paused &&
          !showTutorial
        ) {
          autoOperatorRef.current?.tick(engine);
        }
        const viewSig = mapRendererRef.current?.getViewSignature() ?? "";
        const signature = `${current.gameMinute.toFixed(2)}|${current.paused}|${current.status}|${current.funds.toFixed(1)}|${current.complaint.toFixed(1)}|${current.logs[0]?.id ?? 0}|${current.voices[0]?.id ?? 0}|${current.trips.length}|${current.units.length}|${current.workers.length}|${current.endless?.day ?? 0}|${viewSig}`;
        if (signature !== lastSignature) {
          lastSignature = signature;
          refresh((value) => value + 1);
        }
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [engine, debugEnabled, autoOperateEnabled, showTutorial]);

  useEffect(() => {
    if (loading || showTutorial) {
      engine.setPaused(true);
    } else if (state.status === "playing") {
      engine.setPaused(systemPaused || settingsOpen || tacticalFrozen);
    }
  }, [engine, loading, showTutorial, state.status, systemPaused, settingsOpen, tacticalFrozen]);

  // 时段切换时若仍有循环专线运行，给予轻量提醒（不强行打断）
  useEffect(() => {
    const winId = currentWindow?.id ?? null;
    if (!winId) return;
    if (lastWindowIdRef.current === null) {
      lastWindowIdRef.current = winId;
      return;
    }
    if (lastWindowIdRef.current === winId) return;
    lastWindowIdRef.current = winId;
    const activeLoops = engine.getState().units.filter((unit) => unit.loop).length;
    if (activeLoops > 0) {
      setToast({
        text: `进入${currentWindow?.label ?? "新时段"} ${activeLoops} 条循环专线仍在运行`,
        tone: "info",
      });
    }
  }, [currentWindow?.id, currentWindow?.label, engine]);

  // 实时监测新手教学中的动手体验步骤，玩家完成真实操作后立即点亮绿色正向反馈
  useEffect(() => {
    if (!showTutorial) return;
    setTutorialDone((prev) => {
      const next = {
        ...prev,
        station: prev.station || Boolean(selectedStationId),
        mission: prev.mission || missionOpen,
        intel: prev.intel || tutorialOpen,
        truck: prev.truck || truckPanelOpen,
        worker: prev.worker || workerPanelOpen,
        tacticalPause: prev.tacticalPause || tacticalFrozen,
      };
      if (
        next.station === prev.station &&
        next.mission === prev.mission &&
        next.intel === prev.intel &&
        next.truck === prev.truck &&
        next.worker === prev.worker &&
        next.tacticalPause === prev.tacticalPause
      ) {
        return prev;
      }
      audioManager.playSfx("task");
      return next;
    });
  }, [showTutorial, selectedStationId, missionOpen, tutorialOpen, truckPanelOpen, workerPanelOpen, tacticalFrozen]);

  useEffect(() => {
    let lastSavedSignature = "";
    const persist = (force = false) => {
      if (!saveEnabledRef.current) return;
      const current = engine.getState();
      if (current.status === "playing") {
        const signature = `${current.gameMinute.toFixed(2)}|${current.logs[0]?.id ?? 0}|${current.funds.toFixed(1)}|${current.units.map((u) => `${u.stationId}:${u.task?.phase ?? "idle"}`).join(",")}|${current.workers.map((w) => `${w.stationId}:${w.task?.phase ?? "idle"}`).join(",")}`;
        if (!force && signature === lastSavedSignature) return;
        if (saveRunSnapshot(level, engine.toSnapshot())) {
          lastSavedSignature = signature;
          if (current.endless?.enabled) {
            void syncEndlessRunToCloud({
              level,
              snapshot: engine.toSnapshot(),
            });
          }
        }
      } else {
        clearRunSnapshot(level);
        lastSavedSignature = "";
      }
    };
    const handlePageHide = () => persist(true);
    const timer = window.setInterval(() => persist(false), 4000);
    window.addEventListener("pagehide", handlePageHide);
    const unsubscribeActive = subscribeAppActive((isActive) => {
      if (!isActive) {
        persist(true);
        const current = engine.getState();
        if (current.status === "playing" && !current.paused) {
          setSystemPaused(true);
          engine.setPaused(true);
          backgroundPausedRef.current = true;
          refresh((value) => value + 1);
        }
      } else if (backgroundPausedRef.current) {
        backgroundPausedRef.current = false;
        setToast({ text: "切回游戏，已自动暂停", tone: "info" });
        refresh((value) => value + 1);
      }
    });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("pagehide", handlePageHide);
      unsubscribeActive();
      persist(true);
    };
  }, [engine, level, state.status]);

  useEffect(() => {
    if (completedRef.current || state.status !== "finished") return;
    completedRef.current = true;
    clearRunSnapshot(level);
    if (levelNumber > 0) {
      markLevelTutorialSeen(levelNumber);
      if (levelNumber === 1) markTutorialPlayed();
    }
    if (state.endless?.enabled) {
      markEndlessTutorialSeen();
      recordEndlessRunResult({
        mapId: level.id,
        mapName: level.name,
        daysSurvived: state.endless.day,
        ridesCompleted: state.ridesCompleted,
        score: state.score,
      });
    }
    audioManager.playSfx(state.endless?.enabled || state.endReason === "closing" ? "complete" : "error");
    if (state.endReason === "closing" && !state.endless?.enabled) onLevelComplete(state.stars, state.score);
  }, [level, levelNumber, onLevelComplete, state.endReason, state.endless, state.ridesCompleted, state.score, state.stars, state.status]);

  useEffect(() => {
    if (!toast) return;
    const duration = toast.undo ? 4500 : 2400;
    const timer = window.setTimeout(() => setToast(null), duration);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!latestVoice || latestVoice.id === lastVoiceIdRef.current) return;
    lastVoiceIdRef.current = latestVoice.id;
    audioManager.playSfx("notification");
    if (!voiceOpen) {
      setVoiceToastVisible(true);
      setUnreadVoices((value) => value + 1);
    }
  }, [latestVoice, voiceOpen]);

  useEffect(() => {
    if (!latestLog || latestLog.id === lastLogIdRef.current) return;
    if (lastLogIdRef.current === null) {
      lastLogIdRef.current = latestLog.id;
      return;
    }
    lastLogIdRef.current = latestLog.id;
    if (
      latestLog.title.includes("调运指令") ||
      latestLog.title.includes("装车完成") ||
      latestLog.title.includes("任务已下达") ||
      latestLog.title.includes("工人前往")
    ) {
      audioManager.playSfx("dispatch");
    } else if (
      latestLog.title.includes("调运完成") ||
      latestLog.title.includes("货车已到位") ||
      latestLog.title.includes("补电完成") ||
      latestLog.title.includes("还车疏导完成") ||
      latestLog.title.includes("工人维修完成")
    ) {
      audioManager.playSfx("arrive");
    } else if (
      latestLog.tone === "danger" ||
      latestLog.title.includes("取消等待") ||
      latestLog.title.includes("还车受阻")
    ) {
      audioManager.playSfx("warning");
    }

    if (!logsOpen) {
      setLatestLogVisible(true);
      if (logPreviewTimerRef.current !== null) {
        window.clearTimeout(logPreviewTimerRef.current);
      }
      logPreviewTimerRef.current = window.setTimeout(() => {
        setLatestLogVisible(false);
        logPreviewTimerRef.current = null;
      }, 4200);
    }
  }, [latestLog, logsOpen]);

  useEffect(() => {
    if (!voiceToastVisible) return;
    const timer = window.setTimeout(() => setVoiceToastVisible(false), 5000);
    return () => window.clearTimeout(timer);
  }, [voiceToastVisible, latestVoice]);

  useEffect(() => {
    return () => {
      if (voiceCloseTimerRef.current !== null) window.clearTimeout(voiceCloseTimerRef.current);
      if (logPreviewTimerRef.current !== null) window.clearTimeout(logPreviewTimerRef.current);
    };
  }, []);

  const isTacticalPauseTutorialStep =
    showTutorial &&
    ((levelNumber === 1 && tutorialStep === 3) || (levelNumber === 3 && tutorialStep === 0));

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (showTutorial) {
        if (event.code === "Space") {
          event.preventDefault();
          if (isTacticalPauseTutorialStep) toggleTacticalFreeze();
        }
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        if (!systemPaused && !settingsOpen) {
          toggleTacticalFreeze();
        }
      }
      if (event.key.toLowerCase() === "d" && debugEnabled) {
        setDebugOpen((value) => !value);
      }
      if (event.key === "Escape") {
        if (systemPaused) closeSystemPause();
        else if (settingsOpen) closeSettings();
        else if (debugOpen) setDebugOpen(false);
        else if (logsOpen) setLogsOpen(false);
        else if (latestLogVisible) setLatestLogVisible(false);
        else if (voiceOpen) closeVoices();
        else if (voiceToastVisible) setVoiceToastVisible(false);
        else if (tutorialOpen) setTutorialOpen(false);
        else if (missionOpen) setMissionOpen(false);
        else if (workerPanelOpen) setWorkerPanelOpen(false);
        else if (truckPanelOpen) setTruckPanelOpen(false);
        else if (dispatchMode !== "idle" || maintenanceTarget) cancelDispatch();
        else setSelectedStationId(null);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [
    debugEnabled,
    debugOpen,
    systemPaused,
    settingsOpen,
    logsOpen,
    latestLogVisible,
    voiceOpen,
    voiceToastVisible,
    truckPanelOpen,
    workerPanelOpen,
    maintenanceTarget,
    tutorialOpen,
    missionOpen,
    dispatchMode,
    showTutorial,
    isTacticalPauseTutorialStep,
  ]);

  const notify = (
    text: string,
    tone: "info" | "error" | "success" = "info",
    undo?: { label: string; run: () => void },
  ) => {
    setToast({ text, tone, undo });
    audioManager.playSfx(tone === "error" ? "error" : tone === "success" ? "task" : "select");
  };

  const makeTruckUndo = (
    unitId: string | undefined,
    wageChargedNow?: boolean,
    stopLoop = false,
  ) => {
    if (!unitId) return undefined;
    return {
      label: "撤回",
      run: () => {
        const undoRes = engine.cancelTruckTask(unitId, {
          refundWage: Boolean(wageChargedNow),
          stopLoop,
        });
        setToast({
          text: undoRes.ok ? "已撤回调度" : undoRes.message,
          tone: undoRes.ok ? "info" : "error",
        });
        audioManager.playSfx(undoRes.ok ? "toggleOff" : "error");
        refresh((value) => value + 1);
      },
    };
  };

  const makeWorkerUndo = (workerId: string | undefined) => {
    if (!workerId) return undefined;
    return {
      label: "撤回",
      run: () => {
        const undoRes = engine.cancelWorkerTask(workerId);
        setToast({
          text: undoRes.ok ? "已撤回工人派单" : undoRes.message,
          tone: undoRes.ok ? "info" : "error",
        });
        audioManager.playSfx(undoRes.ok ? "toggleOff" : "error");
        refresh((value) => value + 1);
      },
    };
  };

  const closeTopPopovers = () => {
    setMissionOpen(false);
    setTutorialOpen(false);
    setLogsOpen(false);
    if (voiceOpen) closeVoices();
  };

  const closeBottomControls = () => {
    setTruckPanelOpen(false);
    setWorkerPanelOpen(false);
    setSelectedStationId(null);
  };

  const openVoices = () => {
    if (voiceCloseTimerRef.current !== null) {
      window.clearTimeout(voiceCloseTimerRef.current);
      voiceCloseTimerRef.current = null;
    }
    setVoiceClosing(false);
    setVoiceOpen(true);
    setVoiceToastVisible(false);
    setUnreadVoices(0);
    setLatestLogVisible(false);
    setMissionOpen(false);
    setTutorialOpen(false);
    setLogsOpen(false);
  };

  const closeVoices = () => {
    setVoiceClosing(true);
    voiceCloseTimerRef.current = window.setTimeout(() => {
      setVoiceOpen(false);
      setVoiceClosing(false);
      voiceCloseTimerRef.current = null;
    }, 160);
  };

  const dismissPanels = () => {
    closeTopPopovers();
    closeBottomControls();
    setLatestLogVisible(false);
    setVoiceToastVisible(false);
    if (dispatchMode !== "idle" || maintenanceTarget) cancelDispatch();
  };

  const resetSelection = () => {
    setDispatchMode("idle");
    setDispatchSourceId(null);
    setMaintenanceTarget(false);
  };

  const beginEmptyMove = () => {
    if (state.status !== "playing" || !selectedUnit) return;
    if (selectedUnit.status !== "idle") {
      notify("该拖车正在执行任务", "error");
      return;
    }
    if (dispatchMode === "moveTarget") {
      cancelDispatch();
      return;
    }
    setSelectedStationId(null);
    setWorkerPanelOpen(false);
    setDispatchMode("moveTarget");
    setDispatchSourceId(selectedUnit.stationId);
  };

  const beginTransferFromTruck = () => {
    if (!selectedUnit) return;
    if (selectedUnit.status !== "idle") {
      notify("该拖车正在执行任务", "error");
      return;
    }
    const targetMode: DispatchMode = truckOrderMode === "loop" && tools.loopDispatch ? "loopTarget" : "pickTarget";
    if (dispatchMode === targetMode) {
      cancelDispatch();
      return;
    }
    setSelectedStationId(null);
    setWorkerPanelOpen(false);
    setDispatchSourceId(selectedUnit.stationId);
    setDispatchMode(targetMode);
  };

  const handleDragDispatch = (sourceId: string, targetId: string) => {
    if (!tools.dragDispatch) return;
    const count = recommendTransferCount(engine, sourceId, targetId);
    if (count <= 0) {
      notify("当前无法发起该路线调运", "error");
      return;
    }
    const result = engine.issueChainedTruckDispatch(sourceId, targetId, count);
    if (result.ok) {
      if (result.unitId) setSelectedUnitId(result.unitId);
      setTutorialDone((prev) => (prev.dragDispatch ? prev : { ...prev, dragDispatch: true }));
      notify(result.message, "success", makeTruckUndo(result.unitId, result.wageChargedNow));
      refresh((value) => value + 1);
    } else {
      notify(result.message, "error");
    }
  };

  const runSmartTransfer = (sourceId: string, targetId: string, count: number, unitId?: string | null) => {
    const result = engine.issueChainedTruckDispatch(sourceId, targetId, count, unitId ?? undefined);
    if (result.ok) {
      if (result.unitId) setSelectedUnitId(result.unitId);
      setTutorialDone((prev) => (prev.smartAction ? prev : { ...prev, smartAction: true }));
      notify(result.message, "success", makeTruckUndo(result.unitId, result.wageChargedNow));
      refresh((value) => value + 1);
    } else {
      notify(result.message, "error");
    }
  };

  const beginWorkerMaintenance = () => {
    if (!selectedWorker || state.status !== "playing") return;
    if (selectedWorker.status !== "idle") {
      notify("维修工人正在执行其他任务", "error");
      return;
    }
    if (maintenanceTarget) {
      cancelDispatch();
      return;
    }
    setSelectedStationId(null);
    setTruckPanelOpen(false);
    setMaintenanceTarget(true);
  };

  const dispatchWorkerDirectly = (stationId: string) => {
    const candidate =
      selectedWorker && selectedWorker.status === "idle"
        ? selectedWorker
        : state.workers.find((worker) => worker.status === "idle");
    if (!candidate) {
      notify("当前没有空闲维修工人", "error");
      return;
    }
    setSelectedWorkerId(candidate.id);
    const result = engine.issueWorkerTask(candidate.id, stationId);
    notify(result.message, result.ok ? "success" : "error", result.ok ? makeWorkerUndo(result.workerId) : undefined);
    if (result.ok) {
      setTutorialDone((prev) => (prev.workerDispatch ? prev : { ...prev, workerDispatch: true }));
      resetSelection();
      refresh((value) => value + 1);
    }
  };

  const beginEmptyMoveToStation = () => {
    if (!selectedStationId) return;
    const candidate =
      selectedUnit && selectedUnit.status === "idle"
        ? selectedUnit
        : state.units.find((unit) => unit.status === "idle") ?? selectedUnit;
    if (!candidate) return;
    if (candidate.stationId === selectedStationId) {
      notify("拖车已经在该站点", "error");
      return;
    }
    setSelectedUnitId(candidate.id);
    const result = engine.issueEmptyMove(selectedStationId, candidate.id);
    notify(result.message, result.ok ? "success" : "error", result.ok ? makeTruckUndo(result.unitId) : undefined);
    resetSelection();
    refresh((value) => value + 1);
  };

  const handleSelectStation = (stationId: string) => {
    if (state.level.stations.find((station) => station.id === stationId)?.isIntersection) return;
    audioManager.playSfx("station");
    if (dispatchMode === "idle" && !maintenanceTarget) {
      setSelectedStationId(stationId);
      const unitsHere = state.units.filter((unit) => unit.stationId === stationId);
      const workersHere = state.workers.filter((worker) => worker.stationId === stationId);
      if (unitsHere.length > 0 && selectedUnit?.stationId !== stationId) {
        setSelectedUnitId(unitsHere[0]?.id ?? selectedUnitId);
      }
      if (workersHere.length > 0 && selectedWorker?.stationId !== stationId) {
        setSelectedWorkerId(workersHere[0]?.id ?? selectedWorkerId);
      }
      setTruckPanelOpen(false);
      setWorkerPanelOpen(false);
    }
    if (stationId === "tinghai") setViewedDorm(true);

    if (maintenanceTarget) {
      if (selectedWorker) {
        const result = engine.issueWorkerTask(selectedWorker.id, stationId);
        notify(result.message, result.ok ? "success" : "error", result.ok ? makeWorkerUndo(result.workerId) : undefined);
        if (result.ok) {
          setTutorialDone((prev) => (prev.workerDispatch ? prev : { ...prev, workerDispatch: true }));
          resetSelection();
          refresh((value) => value + 1);
        }
      }
      return;
    }

    if (dispatchMode === "pickSource") {
      if (!selectedUnit || stationId !== selectedUnit.stationId) {
        const station = state.level.stations.find((item) => item.id === stationId);
        notify(`${station?.shortName ?? "该站"}不是拖车当前位置`, "error");
        return;
      }
      setDispatchSourceId(stationId);
      setDispatchMode("pickTarget");
      notify("装车起点已确定，请选择目标站");
      return;
    }

    if (dispatchMode === "pickTarget" && dispatchSourceId) {
      if (stationId === dispatchSourceId) {
        notify("目标站不能与起点相同", "error");
        return;
      }
      if (!selectedUnit) return;
      const result = engine.issueTruckDispatch(
        dispatchSourceId,
        stationId,
        transferQuantity,
        selectedUnit.id,
      );
      notify(
        result.message,
        result.ok ? "success" : "error",
        result.ok ? makeTruckUndo(result.unitId, result.wageChargedNow) : undefined,
      );
      if (result.ok) {
        setTutorialDone((prev) => (prev.firstDispatch ? prev : { ...prev, firstDispatch: true }));
        resetSelection();
        refresh((value) => value + 1);
      }
      return;
    }

    if (dispatchMode === "loopTarget" && dispatchSourceId) {
      if (stationId === dispatchSourceId) {
        notify("循环终点不能与起点相同", "error");
        return;
      }
      if (!selectedUnit) return;
      const result = engine.issueTruckLoop(
        dispatchSourceId,
        stationId,
        transferQuantity,
        selectedUnit.id,
      );
      notify(
        result.message,
        result.ok ? "success" : "error",
        result.ok ? makeTruckUndo(result.unitId, result.wageChargedNow, true) : undefined,
      );
      if (result.ok) {
        setTutorialDone((prev) => (prev.loopStart ? prev : { ...prev, loopStart: true }));
        resetSelection();
        refresh((value) => value + 1);
      }
      return;
    }

    if (dispatchMode === "moveTarget") {
      if (!selectedUnit || stationId === selectedUnit.stationId) {
        notify("拖车已经在该站点", "error");
        return;
      }
      const result = engine.issueEmptyMove(stationId, selectedUnit.id);
      notify(
        result.message,
        result.ok ? "success" : "error",
        result.ok ? makeTruckUndo(result.unitId) : undefined,
      );
      if (result.ok) {
        resetSelection();
        refresh((value) => value + 1);
      }
    }
  };

  const cancelDispatch = () => {
    resetSelection();
  };

  backHandlerRef.current = () => {
    if (showTutorial) finishTutorial();
    else if (systemPaused) closeSystemPause();
    else if (settingsOpen) closeSettings();
    else if (debugOpen) setDebugOpen(false);
    else if (logsOpen) setLogsOpen(false);
    else if (latestLogVisible) setLatestLogVisible(false);
    else if (voiceOpen) closeVoices();
    else if (voiceToastVisible) setVoiceToastVisible(false);
    else if (tutorialOpen) setTutorialOpen(false);
    else if (missionOpen) setMissionOpen(false);
    else if (workerPanelOpen) setWorkerPanelOpen(false);
    else if (truckPanelOpen) setTruckPanelOpen(false);
    else if (dispatchMode !== "idle" || maintenanceTarget) cancelDispatch();
    else if (selectedStationId) setSelectedStationId(null);
    else if (state.status === "finished") onExit();
    else openSystemPause();
    return true;
  };

  useEffect(() => registerBackHandler(() => backHandlerRef.current(), 50), []);

  const cycleSpeed = () => {
    if (tacticalFrozen) {
      setTacticalFrozen(false);
      setSystemPaused(false);
      engine.setPaused(false);
      audioManager.playSfx("speed", state.speed === 1 ? 0 : state.speed === 2 ? 1 : 2);
      refresh((value) => value + 1);
      return;
    }
    const nextSpeed: GameSpeed = state.speed === 1 ? 2 : state.speed === 2 ? 4 : 1;
    engine.setSpeed(nextSpeed);
    audioManager.playSfx("speed", nextSpeed === 1 ? 0 : nextSpeed === 2 ? 1 : 2);
    refresh((value) => value + 1);
  };

  const toggleFitMode = () => {
    const next: MapFitMode = mapFitMode === "cover" ? "contain" : "cover";
    setMapFitMode(next);
    notify(next === "contain" ? "已切换至校园全景" : "已切换至竖屏近景", "info");
  };

  const restartRun = () => {
    saveEnabledRef.current = false;
    onRestart();
  };

  const exitRun = () => {
    if (state.status === "playing") saveRunSnapshot(level, engine.toSnapshot());
    onExit();
  };

  const task = selectedUnit?.task ?? null;
  const taskPhaseLabel = task
    ? task.phase === "pickup"
      ? "前往接车"
      : task.kind === "empty"
        ? "空车前往"
        : task.phase === "loading"
          ? "装车中"
          : task.phase === "moving"
            ? "载车前往"
            : "卸车中"
    : null;
  const taskProgress = task
    ? task.phase === "loading"
      ? Math.max(4, (1 - task.phaseMinutesRemaining) * 100)
      : task.phase === "moving" || task.phase === "pickup"
        ? Math.max(
            8,
            Math.min(94, (1 - task.phaseMinutesRemaining / Math.max(0.2, task.routeMinutes)) * 100),
          )
        : 97
    : 0;
  const workerTask = selectedWorker?.task ?? null;
  const workerTaskProgress = workerTask
    ? workerTask.phase === "moving"
      ? Math.min(
          92,
          Math.max(
            6,
            (1 - workerTask.phaseMinutesRemaining / Math.max(0.2, workerTask.routeMinutes)) * 100,
          ),
        )
      : 96
    : 0;

  const missionSteps = [
    { label: "观察地图情报与主要流向", done: viewedDorm || state.gameMinute >= level.startMinute + 2 },
    { label: "完成首次车队调运", done: state.tutorial.bikesRelocated > 0, detail: `已送达 ${state.tutorial.bikesRelocated} 辆` },
    { label: "将等待取消人数控制在低位", done: state.abandonedStudents === 0, detail: `${state.abandonedStudents} 人取消等待` },
    { label: "坚持到本关结算", done: state.status === "finished" && state.endReason === "closing" },
  ];
  const missionComplete = state.status === "finished" && state.endReason === "closing";

  const stationIntel = state.level.stations
    .filter((station) => !station.isIntersection)
    .map((config) => {
      const station = state.stations.find((item) => item.id === config.id);
      const origin = demandWeights.originWeights[config.id] ?? 0;
      const demand = demandWeights.destinationWeights[config.id] ?? 0;
      const limit = stationBikeLimit(state.level, config.id);
      const status = station
        ? stationDemandColor(station, limit, {
            outflowRate: baseRate * origin,
            inflowRate: baseRate * demand,
          })
        : null;
      return {
        config,
        waiting: station?.waitingStudents ?? 0,
        available: station?.availableBikes ?? 0,
        demand,
        origin,
        status,
      };
    })
    .sort((a, b) => b.origin + b.demand + b.waiting * 0.04 - (a.origin + a.demand + a.waiting * 0.04));

  const selectedLimit = selectedConfig ? stationBikeLimit(state.level, selectedConfig.id) : 1;
  const selectedOrigin = selectedConfig ? demandWeights.originWeights[selectedConfig.id] ?? 0 : 0;
  const selectedDest = selectedConfig ? demandWeights.destinationWeights[selectedConfig.id] ?? 0 : 0;
  const selectedSupply =
    selectedStation && selectedConfig
      ? stationDemandColor(selectedStation, selectedLimit, {
          outflowRate: baseRate * selectedOrigin,
          inflowRate: baseRate * selectedDest,
        })
      : null;
  const selectedUnitsHere = selectedConfig
    ? state.units.filter((unit) => unit.stationId === selectedConfig.id)
    : [];
  const hasIdleWorkerElsewhere = selectedConfig
    ? state.workers.some((worker) => worker.status === "idle" && worker.stationId !== selectedConfig.id)
    : false;

  const selectedRefillSuggestion =
    tools.smartStationActions && selectedConfig
      ? recommendStationRefill(engine, selectedConfig.id)
      : null;
  const selectedClearSuggestion =
    tools.smartStationActions && selectedConfig
      ? recommendStationClear(engine, selectedConfig.id)
      : null;
  const selectedOccupancyRatio =
    selectedStation ? stationOccupancy(selectedStation) / Math.max(1, selectedLimit) : 0;

  const stationScreenPoints = (ids: Array<string | null | undefined>) => {
    const renderer = mapRendererRef.current;
    if (!renderer) return [];
    const pts: Array<{ x: number; y: number }> = [];
    for (const id of ids) {
      if (!id) continue;
      const pos = renderer.getStationScreenPosition(id, state);
      if (pos) pts.push(pos);
    }
    return pts;
  };

  // 为各关教学自动选出当前最直观的可执行目标站点（低电维修 / 拖拽起终点 / 一键补清 / 循环终点）
  const tutorialLowBatteryStationId =
    urgentMaintenanceStation?.st.id ??
    state.stations
      .filter((st) => !state.level.stations.find((c) => c.id === st.id)?.isIntersection && st.id !== selectedWorker?.stationId)
      .sort((a, b) => (b.lowBatteryBikes + b.blockedReturning * 2) - (a.lowBatteryBikes + a.blockedReturning * 2))[0]?.id ??
    "tinghai";

  const tutorialDragPair = (() => {
    const playable = state.stations.filter(
      (st) => !state.level.stations.find((c) => c.id === st.id)?.isIntersection,
    );
    const sources = [...playable].sort((a, b) => b.availableBikes - a.availableBikes);
    const targets = [...playable].sort(
      (a, b) =>
        (b.waitingStudents * 10 - b.availableBikes) - (a.waitingStudents * 10 - a.availableBikes),
    );
    for (const src of sources) {
      for (const tgt of targets) {
        if (src.id === tgt.id) continue;
        if (recommendTransferCount(engine, src.id, tgt.id) > 0) {
          return { sourceId: src.id, targetId: tgt.id };
        }
      }
    }
    return {
      sourceId: sources[0]?.id ?? "teaching",
      targetId: targets.find((t) => t.id !== sources[0]?.id)?.id ?? "tinghai",
    };
  })();

  const tutorialSmartTargetId = (() => {
    const playable = state.stations.filter(
      (st) => !state.level.stations.find((c) => c.id === st.id)?.isIntersection,
    );
    for (const st of [...playable].sort((a, b) => b.waitingStudents - a.waitingStudents || a.availableBikes - b.availableBikes)) {
      if (recommendStationRefill(engine, st.id) || recommendStationClear(engine, st.id)) {
        return st.id;
      }
    }
    return playable[0]?.id ?? "tinghai";
  })();

  const tutorialLoopTargetId = (() => {
    const originId = selectedUnit?.stationId ?? state.units[0]?.stationId;
    const playable = state.stations.filter(
      (st) => !state.level.stations.find((c) => c.id === st.id)?.isIntersection && st.id !== originId,
    );
    return (
      [...playable].sort(
        (a, b) =>
          (b.waitingStudents * 8 - b.availableBikes) - (a.waitingStudents * 8 - a.availableBikes),
      )[0]?.id ?? "tinghai"
    );
  })();

  const stageLabelText = state.endless?.enabled
    ? `${state.endless.currentModifier.name} ${state.endless.demandMultiplier.toFixed(2)}×`
    : levelNumber > 0
      ? `${levelCampaign?.stageCode ?? `第${levelNumber}关`} ${level.name}`
      : level.name;

  // 按关卡渐进组织的实操教学：无限模式首次进入 3 步引导，第 1 关完整介绍界面与首次实战调度，2-5 与 10 关聚焦本关新机制
  const tutorialSteps: TutorialTourStep[] = (() => {
    if (endlessMode) {
      return [
        {
          eyebrow: "无限模式",
          title: "欢迎来到跨日永续运营",
          demo: "tide",
          description: "没有收班终点，守住投诉与资金底线，看你能连续运营多少天。",
          highlights: [
            { label: "每日日结", text: "每天 06:00 结算合规奖金、刷新日薪，客流逐日递增。" },
            { label: "事件轮换", text: "每天切换不同校园事件，提前看明日预告更好布车。" },
            { label: "夜间扩编", text: "22:30 进入夜间预置，可买车、雇工与扩容车厢。" },
          ],
          placement: "center",
        },
        {
          eyebrow: "界面指引 左上角",
          title: "查看事件预告与收官",
          description: "左上角实时显示天数、当日事件与客流倍率，点开可看明日预告或随时主动收官记分。",
          interactive: true,
          scrimMode: "cutout",
          pointerLabel: "点这里 看事件",
          actionPrompt: "点一下左上角高亮的时钟胶囊，查看今日事件与明日预告",
          completed: tutorialDone.mission,
          completedHint: "已打开无限概况，随时可在这里查看明日事件或主动收官",
          placement: "bottom-card",
          target: () => objectiveButtonRef.current,
        },
        {
          eyebrow: "跨日节奏",
          title: "深夜预置 一键迎新天",
          demo: "truck",
          description: "每晚 22:30 起全校零拥堵，记得补电预置并点「扩编」壮大车队，布好车点「跳至 06:00」直接天亮！",
          placement: "center",
        },
      ];
    }
    if (levelNumber === 2) {
      const workerStepTarget = !workerPanelOpen
        ? () => workerButtonRef.current
        : !maintenanceTarget
          ? () => workerQuickDispatchRef.current ?? workerPickBtnRef.current
          : undefined;
      return [
        {
          eyebrow: "新机制 维修补电",
          title: "电量消耗与维修工人",
          demo: "worker",
          description: "从本关起电单车骑行后会出现低电占位（站点左下角红标），同时开放双拖车协同。",
          highlights: [
            { label: "补电恢复", text: "派遣维修工前往红标站点，可快速将低电车恢复为可用车。" },
            { label: "车位规则", text: "工人驻站占用 1 个车位，若站点爆满需先用拖车清走几辆。" },
          ],
          placement: "center",
        },
        {
          eyebrow: "动手实操",
          title: "派出你的第一位维修工",
          description: "跟着高亮指引打开「工人」面板，点「速派」或「选站维护」把维修工派往低电站点。",
          interactive: true,
          scrimMode: !workerPanelOpen ? "cutout" : !maintenanceTarget ? "veil" : "none",
          pointerSide: workerPanelOpen ? "left" : "auto",
          pointerLabel: !workerPanelOpen
            ? "点这里 工人"
            : urgentMaintenanceStation
              ? "点这里 速派"
              : "点这里 选站",
          actionPrompt: !workerPanelOpen
            ? "第一步：点击底部高亮的「工人」按钮"
            : !maintenanceTarget
              ? urgentMaintenanceStation
                ? "第二步：点击高亮的「速派」立刻出发（也可点选站维护）"
                : "第二步：点击高亮的「选站维护」"
              : "第三步：点击地图上闪烁标记的低电站点完成派单",
          completed: tutorialDone.workerDispatch,
          completedHint: "维修工已经出发，到位后会自动补电并恢复库存",
          placement: "dock-corner",
          target: workerStepTarget,
          avoidPoints: () => (maintenanceTarget ? stationScreenPoints([tutorialLowBatteryStationId]) : []),
        },
      ];
    }
    if (levelNumber === 3) {
      const srcName = state.level.stations.find((s) => s.id === tutorialDragPair.sourceId)?.shortName ?? "余车站";
      const tgtName = state.level.stations.find((s) => s.id === tutorialDragPair.targetId)?.shortName ?? "缺车站";
      return [
        {
          eyebrow: "进阶技巧 停表排班",
          title: "先冻住时间 从容规划",
          description: "多栋教学楼并发上峰时不必抢手速。点右上角「⏸」或按空格立即冻结时间，无全屏遮挡，所有地图与派车操作照常生效。",
          interactive: true,
          scrimMode: "cutout",
          pointerLabel: "点这里 停表",
          actionPrompt: "点击右上角「⏸」（或按空格），看看顶部亮起蓝色规划态",
          completed: tutorialDone.tacticalPause,
          completedHint: "已进入停表规划态，接下来直接保持冻结体验地图拖拽发车",
          placement: "bottom-card",
          target: () => pauseButtonRef.current,
        },
        {
          eyebrow: "新工具 拖拽派车",
          title: "地图直接拖拽连线发车",
          demo: "drag",
          description: `顺着地图上的动态演示，按住余车站点（例如「${srcName}」）直接拖向「${tgtName}」（触屏短按站点后拖出），松手即派最近空闲拖车。`,
          interactive: true,
          scrimMode: "none",
          actionPrompt: `按住「${srcName}」拖向「${tgtName}」（或任意余车站拖向缺车站）`,
          completed: tutorialDone.dragDispatch,
          completedHint: "一步到位发车成功，误操作还可在顶部 4 秒内一键撤回",
          placement: "dock-corner",
          avoidPoints: () => stationScreenPoints([tutorialDragPair.sourceId, tutorialDragPair.targetId]),
        },
      ];
    }
    if (levelNumber === 4) {
      const hasSmartBtn = Boolean(selectedStationId && (selectedRefillSuggestion || selectedClearSuggestion));
      const targetName = state.level.stations.find((s) => s.id === tutorialSmartTargetId)?.shortName ?? "目标站";
      return [
        {
          eyebrow: "新工具 一键补清",
          title: "站点一键补车与清淤",
          description: "午间潮汐容易同时出现缺车与满位堵车。点开站点后可直接一键调用最近空闲拖车完成补车或清淤。",
          interactive: true,
          scrimMode: hasSmartBtn ? "veil" : "none",
          pointerSide: hasSmartBtn ? "left" : "auto",
          pointerLabel: "点这里 一键调度",
          actionPrompt: hasSmartBtn
            ? "点击站点卡片中高亮的「补车」或「清淤」按钮"
            : `点击地图上闪烁标记的「${targetName}」打开站点详情`,
          completed: tutorialDone.smartAction,
          completedHint: "已自动匹配最优站点与空闲拖车出发，点击开始运营迎接午高峰",
          placement: "dock-corner",
          target: hasSmartBtn ? () => stationSmartActionRef.current : undefined,
          avoidPoints: () => stationScreenPoints([tutorialSmartTargetId, selectedStationId]),
        },
      ];
    }
    if (levelNumber === 5) {
      const loopStepTarget = !truckPanelOpen
        ? () => truckButtonRef.current
        : truckOrderMode !== "loop"
          ? () => truckLoopTabRef.current
          : dispatchMode !== "loopTarget"
            ? () => truckLoopStartRef.current
            : undefined;
      const loopTargetName = state.level.stations.find((s) => s.id === tutorialLoopTargetId)?.shortName ?? "目标站";
      return [
        {
          eyebrow: "新工具 循环专线",
          title: "设定自动往返循环专线",
          demo: "loop",
          description: "面对早午晚长潮汐，切换「循环专线」并选定终点，拖车将自动保底装车、空驶回接、缺车原地蓄车。",
          highlights: [
            { label: "智能保护", text: "起点留有保底车，缺车或终点满位时自动待命不空跑。" },
            { label: "随时接管", text: "潮汐反转时可一键反转方向，下达新指令则立刻手动接管。" },
          ],
          interactive: true,
          scrimMode: !truckPanelOpen ? "cutout" : dispatchMode === "loopTarget" ? "none" : "veil",
          pointerSide: truckPanelOpen && truckOrderMode === "loop" ? "left" : "auto",
          pointerLabel: !truckPanelOpen
            ? "点这里 拖车"
            : truckOrderMode !== "loop"
              ? "切到循环"
              : "点这里 开启",
          actionPrompt: !truckPanelOpen
            ? "第一步：点击底部高亮的「拖车」面板"
            : truckOrderMode !== "loop"
              ? "第二步：点击高亮的「循环专线」标签切换模式"
              : dispatchMode !== "loopTarget"
                ? "第三步：点击高亮的「开启循环」按钮"
                : `第四步：点击地图上闪烁标记的「${loopTargetName}」建立专线`,
          completed: tutorialDone.loopStart,
          completedHint: "循环专线已启动，地图上已标出流动路线，随时可反转或停止",
          placement: "dock-corner",
          target: loopStepTarget,
          avoidPoints: () =>
            dispatchMode === "loopTarget"
              ? stationScreenPoints([dispatchSourceId ?? selectedUnit?.stationId, tutorialLoopTargetId])
              : [],
        },
      ];
    }

    if (levelNumber === 10) {
      return [
        {
          eyebrow: "新机制 跨夜运营",
          title: "从傍晚值守到次日中午",
          demo: "tide",
          description: "本关横跨 18:00 至次日 12:30。先稳住晚课散场，22:30 后校园将进入零客流、零拥堵的「夜间预置」窗口。",
          highlights: [
            { label: "傍晚收尾", text: "18:00–22:30 先消化晚餐与夜课回流，别让教学区低电车越积越多。" },
            { label: "深夜布阵", text: "22:30 起趁道路畅通，把散落车辆调回听海苑并清零全校低电。" },
          ],
          placement: "center",
        },
        {
          eyebrow: "新机制 夜间预置",
          title: "布车完毕可一键跳至天亮",
          demo: "truck",
          description: "进入夜间预置后顶部会显示目标清单（例如听海苑配车数与全校低电数），调配就绪后无需干等深夜，点击顶部「跳至 06:30」即可直接迎接次日早八大潮。",
          highlights: [
            { label: "在途照常结算", text: "点击跳过天亮时，已在途或运行循环专线的拖车与工人都会真实跑完到位。" },
            { label: "次日检验", text: "次日 07:30 听海苑会爆发早八潮汐，夜里预置越扎实，次日早午双峰越轻松。" },
          ],
          placement: "center",
        },
      ];
    }

    // 第 1 关：完整首玩引导（核心玩法 + 按界面布局顺序介绍全部控件 + 实战救援听海苑闭环）
    const dispatchSubTarget = !truckPanelOpen
      ? () => truckButtonRef.current
      : dispatchMode !== "pickTarget"
        ? () => truckTransferBtnRef.current
        : undefined;
    return [
      {
        eyebrow: "玩法速览",
        title: "欢迎上岗，小蓝调度员",
        demo: "tide",
        description: "你将负责全校共享电动车的潮汐调度，让同学们想借有车、骑完有位，平稳收班冲击五星。",
        highlights: [
          { label: "早八半高峰", text: "08:30 是上课时间，早高峰前需要提前在听海苑配置足够车辆，避免集中借车排队。" },
          { label: "预警色标", text: "站点随实时供需变色：绿平稳、黄偏紧、红告急（缺车或满位）。" },
          { label: "五星考核", text: "稳住资金、吐槽与校方合规，撑到本班收车即可通关。" },
        ],
        detail: "接下来按界面顺序带你快速摸透常用控件，并亲手完成首次发车救援。",
        placement: "center",
      },
      {
        eyebrow: "界面导览 左上角",
        title: "查看时段进度与任务",
        description: "左上角实时显示校园时钟、潮汐阶段与班次进度条，点击即可展开本关目标清单。",
        interactive: true,
        scrimMode: "cutout",
        pointerLabel: "点这里 看任务",
        actionPrompt: "点一下左上角高亮的时钟胶囊，查看本关目标",
        completed: tutorialDone.mission,
        completedHint: "已展开任务清单，结算由资金 40%、吐槽 35% 与合规 25% 组成",
        placement: "bottom-card",
        target: () => objectiveButtonRef.current,
      },
      {
        eyebrow: "界面导览 顶部中栏",
        title: "守住三条运营底线",
        description: "顶部三枚胶囊分别显示运营资金、万能圈吐槽值与校方合规分。",
        detail: "吐槽值持续超限才会触发整改，看到黄灯红灯及时调车就能稳稳压回安全线。",
        placement: "bottom",
        target: () => statusDockRef.current,
      },
      {
        eyebrow: "界面导览 右上角",
        title: "战术停表与倍速切换",
        description: "点「⏸」或按空格随时冻结时间从容排班（不遮挡地图），右侧专注切换 1× / 2× / 4× 倍速，齿轮或左上角返回键用于挂起休息与重开。",
        interactive: true,
        scrimMode: "cutout",
        pointerLabel: "点这里 停表",
        actionPrompt: "点一下右上角「⏸」（或按空格），体验顶部柔和蓝色规划态",
        completed: tutorialDone.tacticalPause,
        completedHint: "顶部已亮起「规划中 可正常调度」，再点 ▶ 或倍速键即可随时开跑",
        placement: "bottom-card",
        target: () => pauseButtonRef.current,
      },
      {
        eyebrow: "界面导览 右侧栏",
        title: "展开全校客流情报",
        description: "右侧工具栏汇总了同学反馈、全校客流情报、调度日志，以及全景与近景视图一键切换。",
        interactive: true,
        scrimMode: "cutout",
        pointerLabel: "点这里 情报",
        actionPrompt: "点一下右侧高亮的「情报」按钮，查看各站借还热力排序",
        completed: tutorialDone.intel,
        completedHint: "已打开客流情报，点列表中的任意站点即可直接定位查看",
        placement: "dock-corner",
        target: () => intelDockRef.current,
      },
      {
        eyebrow: "实战第一步",
        title: "查看告急的听海苑",
        demo: "colors",
        description: "08:30 上课前听海苑将迎来集中借车潮，必须提前在听海配置足够车辆。先点开地图上的「听海」查看当前库存与排队。",
        interactive: true,
        scrimMode: "none",
        actionPrompt: "点击地图上蓝色闪烁标记的「听海」站点",
        completed: tutorialDone.station,
        completedHint: "看清听海缺口了，接下来调用停在教学楼的 1 号拖车前去支援",
        placement: "dock-corner",
        avoidPoints: () => stationScreenPoints(["tinghai"]),
      },
      {
        eyebrow: "实战第二步",
        title: "呼出拖车调度面板",
        demo: "truck",
        description: "1 号拖车正停在余车充足的教学楼。点击底部「拖车」展开数量滑杆与快捷档位。",
        interactive: true,
        scrimMode: "veil",
        pointerLabel: "点这里 拖车",
        actionPrompt: "点击底部高亮的「拖车」按钮展开面板",
        completed: tutorialDone.truck,
        completedHint: "面板已展开，保持开启即可直接发车救援",
        placement: "dock-corner",
        target: () => truckButtonRef.current,
      },
      {
        eyebrow: "实战第三步",
        title: "发车救援听海苑",
        description: "08:30 是上课时间，需要提前在听海配足车辆。先在下方调整托运辆数，点「载运」再点地图上的「听海」发出首批补给。",
        interactive: true,
        keepPanelsOnEnter: true,
        scrimMode: dispatchMode === "pickTarget" ? "none" : "veil",
        pointerSide: truckPanelOpen ? "left" : "auto",
        pointerLabel: !truckPanelOpen ? "点这里 拖车" : "点载运",
        actionPrompt: !truckPanelOpen
          ? "先点底部「拖车」展开控制面板"
          : dispatchMode !== "pickTarget"
            ? "第一步：点击下方高亮的「载运」按钮（可先调数量）"
            : "第二步：顺着蓝色箭头点击地图上的「听海」完成发车",
        completed: tutorialDone.firstDispatch,
        completedHint: "干得漂亮，1 号拖车已出发前往听海苑，点击开始运营迎接 08:30 上课高峰",
        placement: "dock-corner",
        target: dispatchSubTarget,
        avoidPoints: () =>
          dispatchMode === "pickTarget" ? stationScreenPoints(["teaching", "tinghai"]) : [],
      },
    ];
  })();

  const activeTutorialGuide: TutorialCanvasGuide | null = (() => {
    if (!showTutorial) return null;
    const step = tutorialSteps[tutorialStep];
    if (!step?.interactive || step.completed) return null;
    if (levelNumber === 1) {
      if (tutorialStep === 5) {
        return { kind: "tap-station", targetStationId: "tinghai", label: "点这里 听海" };
      }
      if (tutorialStep === 7 && dispatchMode === "pickTarget") {
        return {
          kind: "route-arrow",
          fromStationId: dispatchSourceId ?? "teaching",
          targetStationId: "tinghai",
          label: "点这里 听海",
        };
      }
    }
    if (levelNumber === 2 && tutorialStep === 1 && maintenanceTarget) {
      return {
        kind: "tap-station",
        targetStationId: tutorialLowBatteryStationId,
        label: "点这里 派工",
      };
    }
    if (levelNumber === 3 && tutorialStep === 1) {
      return {
        kind: "drag-demo",
        fromStationId: tutorialDragPair.sourceId,
        targetStationId: tutorialDragPair.targetId,
        label: "按住拖向缺车站",
      };
    }
    if (levelNumber === 4 && tutorialStep === 0 && (!selectedStationId || (!selectedRefillSuggestion && !selectedClearSuggestion))) {
      return {
        kind: "tap-station",
        targetStationId: tutorialSmartTargetId,
        label: "点这里 查看",
      };
    }
    if (levelNumber === 5 && tutorialStep === 0 && dispatchMode === "loopTarget") {
      return {
        kind: "route-arrow",
        fromStationId: dispatchSourceId ?? selectedUnit?.stationId,
        targetStationId: tutorialLoopTargetId,
        label: "点这里 建专线",
      };
    }
    return null;
  })();

  const handleTutorialStepChange = (nextStep: number) => {
    const incoming = tutorialSteps[nextStep];
    // 在第 1 关离开停表演示步后自动收起蓝色停表态，保持后续画面清爽
    if (levelNumber === 1 && tutorialStep === 3 && nextStep !== 3) {
      setTacticalFrozen(false);
    }
    if (!incoming?.keepPanelsOnEnter) {
      closeTopPopovers();
      closeBottomControls();
      resetSelection();
    } else {
      closeTopPopovers();
    }
    setTutorialStep(nextStep);
  };

  const finishTutorial = () => {
    if (endlessMode) {
      markEndlessTutorialSeen();
    } else if (levelNumber > 0) {
      markLevelTutorialSeen(levelNumber);
      if (levelNumber === 1) markTutorialPlayed();
    }
    closeTopPopovers();
    if (levelNumber !== 1) closeBottomControls();
    resetSelection();
    setShowTutorial(false);
    setSystemPaused(false);
    setTacticalFrozen(false);
    engine.setPaused(false);
    audioManager.playSfx("task");
    refresh((value) => value + 1);
  };

  const anyTopInfoOpen = missionOpen || tutorialOpen || logsOpen || voiceOpen;

  // 顶部居中统一快讯：优先展示新同学反馈，其次展示最新调度动态（绝不与选点栏或 Toast 重叠）
  const activeBannerNotice =
    !anyTopInfoOpen && !toast && dispatchMode === "idle" && !maintenanceTarget
      ? voiceToastVisible && latestVoice
        ? {
            kind: "voice" as const,
            emoji: latestVoice.emoji,
            tone: "info" as const,
            title: state.level.stations.find((s) => s.id === latestVoice.stationId)?.shortName ?? "校园",
            text: latestVoice.text,
            minute: latestVoice.minute,
          }
        : latestLogVisible && latestLog
          ? {
              kind: "log" as const,
              emoji: null,
              tone: latestLog.tone,
              title: latestLog.title,
              text: latestLog.detail,
              minute: latestLog.minute,
            }
          : null
      : null;

  const selectedUnitMaxQty = Math.max(
    MAX_TRANSFER_QUANTITY,
    selectedUnit?.capacity ?? MAX_TRANSFER_QUANTITY,
  );
  const transferPresets =
    selectedUnitMaxQty > MAX_TRANSFER_QUANTITY
      ? [0, 8, 16, Math.round(selectedUnitMaxQty * 0.75), selectedUnitMaxQty]
      : TRANSFER_PRESETS;

  const setUnitQuantity = (next: number) => {
    if (!selectedUnit) return;
    const clamped = Math.max(0, Math.min(selectedUnitMaxQty, Math.round(next)));
    setTransferQuantities((current) => ({ ...current, [selectedUnit.id]: clamped }));
  };

  const actualLoadCount = Math.min(transferQuantity, truckStationState?.availableBikes ?? transferQuantity);

  const toggleAutoOperate = () => {
    if (!debugEnabled) return;
    setAutoOperateEnabled((prev) => {
      const next = !prev;
      if (next) {
        autoOperatorRef.current?.reset();
        if (state.status === "playing" && !state.paused && !showTutorial) {
          autoOperatorRef.current?.tick(engine, true);
        }
        setToast({ text: "已开启自动运营沙盒（仅调试模式）", tone: "success" });
        audioManager.playSfx("toggleOn");
      } else {
        setToast({ text: "已停止自动运营，恢复手动调度", tone: "info" });
        audioManager.playSfx("toggleOff");
      }
      refresh((value) => value + 1);
      return next;
    });
  };

  const endlessUpgrades = state.endless?.enabled
    ? quoteEndlessUpgrades(
        state.level,
        state.endless,
        state.units.length,
        state.workers.length,
        state.funds,
      )
    : [];

  const handleBuyEndlessUpgrade = (kind: "buy_truck" | "hire_worker" | "upgrade_capacity") => {
    if (!state.endless?.enabled) return;
    const quote = endlessUpgrades.find((item) => item.kind === kind);
    if (!quote || !quote.available) {
      notify(quote?.reason ?? "当前不可升级", "error");
      return;
    }
    const operational = state.level.stations.filter((s) => !s.isIntersection);
    if (kind === "buy_truck") {
      const preferred =
        (selectedStationId && operational.find((s) => s.id === selectedStationId)?.id) ||
        operational.find((s) => s.kind === "dormitory")?.id ||
        operational[0]?.id;
      if (!preferred) return;
      const res = engine.addTruckAtStation(preferred, quote.cost);
      notify(res.message, res.ok ? "success" : "error");
      if (res.ok && res.unitId) {
        const added = engine.getUnit(res.unitId);
        setTransferQuantities((cur) => ({
          ...cur,
          [res.unitId!]: Math.min(12, added?.capacity ?? MAX_TRANSFER_QUANTITY),
        }));
      }
      refresh((value) => value + 1);
      return;
    }
    if (kind === "hire_worker") {
      const hasFreeSlot = (id: string) => {
        const st = engine.getStation(id);
        return Boolean(st && stationOccupancy(st) < stationBikeLimit(state.level, id));
      };
      const preferred =
        (selectedStationId && hasFreeSlot(selectedStationId) ? selectedStationId : null) ||
        operational.find((s) => hasFreeSlot(s.id))?.id;
      if (!preferred) {
        notify("全校站点车位均已满，请先清出 1 个空位再增聘工人", "error");
        return;
      }
      const res = engine.addWorkerAtStation(preferred, quote.cost);
      notify(res.message, res.ok ? "success" : "error");
      refresh((value) => value + 1);
      return;
    }
    const res = engine.upgradeTruckCapacity(ENDLESS_CAPACITY_UPGRADE_STEP, quote.cost);
    notify(res.message, res.ok ? "success" : "error");
    refresh((value) => value + 1);
  };

  const handleFastForwardNightPrep = () => {
    const res = engine.fastForwardNightPrep();
    if (!res.ok) {
      notify(res.message, "error");
      return;
    }
    audioManager.playSfx("task");
    setToast({ text: res.message, tone: "success" });
    refresh((value) => value + 1);
  };

  const handleResetFreshPlay = onResetFreshPlay
    ? () => {
        saveEnabledRef.current = false;
        onResetFreshPlay();
      }
    : undefined;

  return (
    <div
      className={`${styles.screen} ${state.paused && !showTutorial ? styles.isPaused : ""} ${complaintTone === "danger" ? styles.screenDanger : ""}`}
    >
      <main
        className={`${styles.mapStage} ${hudResourceWrapped ? styles.hudWrapped : styles.hudInline}`}
        ref={mapStageRef}
      >
        <MapCanvas
          engine={engine}
          selectedStationId={selectedStationId}
          selectedUnitId={selectedUnitId}
          dispatchSourceId={dispatchMode === "pickTarget" || dispatchMode === "loopTarget" ? dispatchSourceId : null}
          previewPath={null}
          showGrid={showGrid}
          showRoutes={showRoutes}
          theme={theme}
          fitMode={mapFitMode}
          dragDispatchEnabled={tools.dragDispatch && dispatchMode === "idle" && !maintenanceTarget}
          onDragDispatch={handleDragDispatch}
          tutorialGuide={activeTutorialGuide}
          onSelectStation={handleSelectStation}
          onRendererReady={handleRendererReady}
          onBackgroundClick={dismissPanels}
        />

        {/* ===== 顶部蓝白轻拟态 HUD ===== */}
        <header
          ref={topHudRef}
          className={`${styles.topHud} ${hudResourceWrapped ? styles.topHudWrapped : styles.topHudInline}`}
        >
          <div className={styles.hudBar}>
            <div className={styles.hudRowPrimary}>
              <div className={styles.hudLeft} ref={hudLeftRef}>
              <button
                type="button"
                data-sfx="none"
                className={`${styles.roundBtn} ${systemPaused ? styles.roundBtnActive : ""}`}
                onClick={openSystemPause}
                aria-label="系统暂停菜单"
                title="暂停菜单 / 退出关卡"
              >
                <Icon name="exit" size={18} />
              </button>

              <button
                ref={objectiveButtonRef}
                type="button"
                data-sfx="task"
                className={`${styles.clockPill} ${missionOpen ? styles.clockPillOpen : ""} ${missionComplete ? styles.clockPillDone : ""} ${tacticalFrozen ? styles.clockPillFrozen : ""} ${nightPrep && !tacticalFrozen ? styles.clockPillNight : ""}`}
                onClick={() => {
                  const next = !missionOpen;
                  closeTopPopovers();
                  setMissionOpen(next);
                }}
              >
                <span className={styles.clockTop}>
                  <Icon name={missionComplete ? "check" : nightPrep ? "moon" : "clock"} size={13} />
                  {dayPrefix && <span className={styles.dayBadge}>{dayPrefix}</span>}
                  <strong>{formatGameTime(state.gameMinute)}</strong>
                  <em className={tacticalFrozen ? styles.phaseTagFrozen : nightPrep ? styles.phaseTagNight : styles.phaseTag}>
                    {tacticalFrozen ? (
                      <>
                        <i className={styles.freezeDot} aria-hidden="true" />
                        规划中
                      </>
                    ) : (
                      currentWindow?.label ?? "收尾"
                    )}
                  </em>
                </span>
                <span className={styles.clockMeta}>
                  <span className={tacticalFrozen ? styles.stageSubFrozen : styles.stageSub}>
                    {tacticalFrozen
                      ? "可正常调度"
                      : missionComplete
                        ? "关卡完成"
                        : stageLabelText}
                  </span>
                </span>
                <span className={styles.shiftBar} aria-hidden="true">
                  <i style={{ width: `${shiftProgress.toFixed(1)}%` }} />
                </span>
              </button>
            </div>

            <div className={styles.hudRight} ref={topControlsRef}>
              <button
                ref={pauseButtonRef}
                type="button"
                data-sfx="none"
                className={`${styles.roundBtn} ${tacticalFrozen ? styles.roundBtnFrozen : ""}`}
                onClick={toggleTacticalFreeze}
                aria-label={tacticalFrozen ? "恢复运行" : "战术停表"}
                title={tacticalFrozen ? "恢复运行 (空格)" : "战术停表 0× (空格)"}
              >
                <Icon name={tacticalFrozen ? "play" : "pause"} size={16} />
              </button>

              <button
                key={`speed-${state.speed}-${tacticalFrozen ? "f" : "r"}`}
                type="button"
                data-sfx="none"
                className={`${styles.speedBtn} ${
                  tacticalFrozen
                    ? styles.speedFrozen
                    : state.speed === 4
                      ? styles.speed4
                      : state.speed === 2
                        ? styles.speed2
                        : ""
                }`}
                onClick={cycleSpeed}
                aria-label={tacticalFrozen ? `当前已停表，点击以 ${state.speed} 倍速恢复` : `当前速度 ${state.speed} 倍，点击切换`}
                title={tacticalFrozen ? `点击直接以 ${state.speed}× 恢复运行` : "切换速度 1× / 2× / 4×"}
              >
                {state.speed}×
              </button>

              <button
                type="button"
                data-sfx="none"
                className={`${styles.roundBtn} ${settingsOpen ? styles.roundBtnActive : ""}`}
                onClick={openSettings}
                aria-label="打开设置与系统菜单"
                title="设置 / 系统菜单"
              >
                <Icon name="settings" size={16} />
              </button>
            </div>
          </div>

          {/* 数值胶囊栏 */}
          <div className={styles.resourceRow} ref={statusDockRef}>
            <div className={styles.resPill} title="运营资金">
              <span className={styles.resIconBlue}><Icon name="coin" size={15} /></span>
              <strong>{Math.round(animatedFunds).toLocaleString("zh-CN")}</strong>
            </div>

            <div
              className={`${styles.resPill} ${styles.resComplaint} ${
                complaintTone === "danger"
                  ? styles.resDanger
                  : complaintTone === "warning"
                    ? styles.resWarning
                    : ""
              }`}
              title={`万能圈吐槽（上限 ${complaintLimit}%）`}
            >
              <span className={styles.resIconStatus}><Icon name="alert" size={15} /></span>
              <strong>{Math.round(animatedComplaint)}%</strong>
              {state.complaintDangerMinutes > 0 && (
                <em className={styles.dangerTimer}>{complaintRemainingMinutes}m</em>
              )}
              <span className={styles.complaintGauge} aria-hidden="true">
                <i style={{ width: `${complaintRatio.toFixed(0)}%` }} />
              </span>
            </div>

            <div className={styles.resPill} title="校方合规">
              <span className={styles.resIconGreen}><Icon name="shield" size={15} /></span>
              <strong>{Math.round(animatedCompliance)}</strong>
            </div>
          </div>
          </div>

          {/* 夜间预置状态与一键跳至天亮控制条 */}
          {nightPrep && !anyTopInfoOpen && !showTutorial && state.status === "playing" && (
            <div className={styles.nightPrepBar} role="region" aria-label="夜间预置进度">
              <span className={styles.nightPrepLead}>
                <Icon name="moon" size={14} />
                <b>{nightPrep.windowLabel}</b>
              </span>
              <div className={styles.nightPrepChips}>
                {state.endless?.enabled && (
                  <span
                    className={styles.nightPrepForecastChip}
                    title={state.endless.nextModifier.description}
                  >
                    明日 {state.endless.nextModifier.name}
                  </span>
                )}
                {nightPrep.stations.map((item) => (
                  <button
                    key={item.stationId}
                    type="button"
                    data-sfx="select"
                    className={`${styles.nightPrepChip} ${item.met ? styles.nightPrepChipDone : ""}`}
                    onClick={() => handleSelectStation(item.stationId)}
                    title={`查看 ${item.shortName} 预置进度`}
                  >
                    <span>{item.shortName}</span>
                    <strong>{item.available}/{item.target}</strong>
                    {item.met && <Icon name="check" size={11} />}
                  </button>
                ))}
                {nightPrep.maxLowBattery !== null && (
                  <span
                    className={`${styles.nightPrepChip} ${nightPrep.lowBatteryMet ? styles.nightPrepChipDone : ""}`}
                    title={`目标：全校低电车不超过 ${nightPrep.maxLowBattery} 辆`}
                  >
                    <span>全校低电</span>
                    <strong>
                      {nightPrep.lowBatteryMet
                        ? `${nightPrep.totalLowBattery} 达标`
                        : `${nightPrep.totalLowBattery} (≤${nightPrep.maxLowBattery})`}
                    </strong>
                    {nightPrep.lowBatteryMet && <Icon name="check" size={11} />}
                  </span>
                )}
              </div>
              {state.endless?.enabled && (
                <button
                  type="button"
                  data-sfx="select"
                  className={`${styles.nightPrepShopBtn} ${endlessShopOpen ? styles.nightPrepShopBtnActive : ""}`}
                  onClick={() => setEndlessShopOpen((prev) => !prev)}
                  aria-expanded={endlessShopOpen}
                >
                  <Icon name="spark" size={13} />
                  <span>扩编</span>
                </button>
              )}
              <button
                type="button"
                data-sfx="task"
                className={`${styles.nightPrepSkipBtn} ${nightPrep.allMet ? styles.nightPrepSkipBtnReady : ""}`}
                onClick={handleFastForwardNightPrep}
                title={`快进至 ${formatDayTime(nightPrep.wakeMinute, state.level.startMinute, Boolean(state.endless?.enabled))}（在途拖车与工人照常结算）`}
              >
                <Icon name="sun" size={13} />
                <span>{nightPrep.allMet ? `预置完毕 跳至 ${formatGameTime(nightPrep.wakeMinute)}` : `跳至 ${formatGameTime(nightPrep.wakeMinute)}`}</span>
              </button>
            </div>
          )}

          {/* 无限模式夜间扩编升级浮卡 */}
          {state.endless?.enabled && nightPrep && endlessShopOpen && !anyTopInfoOpen && !showTutorial && state.status === "playing" && (
            <section className={styles.endlessShopCard} role="dialog" aria-label="夜间车队扩编">
              <header className={styles.endlessShopHead}>
                <strong>夜间车队扩编</strong>
                <small>当前资金 ¥{Math.round(state.funds).toLocaleString("zh-CN")}</small>
                <button
                  type="button"
                  data-sfx="none"
                  className={styles.closeMini}
                  onClick={() => setEndlessShopOpen(false)}
                  aria-label="关闭扩编面板"
                >
                  <Icon name="close" size={13} />
                </button>
              </header>
              <div className={styles.endlessShopList}>
                {endlessUpgrades.map((item) => (
                  <div key={item.kind} className={styles.endlessShopRow}>
                    <div>
                      <strong>{item.label}</strong>
                      <small>{item.description}</small>
                    </div>
                    <button
                      type="button"
                      data-sfx="task"
                      className={item.available ? styles.endlessBuyBtn : styles.endlessBuyBtnDisabled}
                      disabled={!item.available}
                      onClick={() => handleBuyEndlessUpgrade(item.kind)}
                    >
                      {item.available ? `¥${item.cost}` : (item.reason ?? `¥${item.cost}`)}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 顶部居中统一轻量新消息提示（反馈与调度动态合流，不再出现在左下角） */}
          {activeBannerNotice && !nightPrep && (
            <button
              type="button"
              data-sfx="notification"
              className={styles.topNoticePill}
              onClick={() => {
                if (activeBannerNotice.kind === "voice") {
                  openVoices();
                } else {
                  closeTopPopovers();
                  setLatestLogVisible(false);
                  setLogsOpen(true);
                }
              }}
            >
              {activeBannerNotice.emoji ? (
                <span className={styles.noticeEmoji}>{activeBannerNotice.emoji}</span>
              ) : (
                <i className={styles[`tone_${activeBannerNotice.tone}`]} />
              )}
              <span className={styles.noticeBody}>
                <b>{activeBannerNotice.title}</b>
                <span>{activeBannerNotice.text}</span>
              </span>
              <time>{formatGameTime(activeBannerNotice.minute)}</time>
            </button>
          )}
        </header>

        {/* ===== 右侧工具栏（信息与视角） ===== */}
        <aside className={styles.sideRail} aria-label="地图工具栏">
          <button
            ref={voiceDockRef}
            type="button"
            data-sfx="notification"
            className={`${styles.railBtn} ${voiceOpen ? styles.railBtnActive : ""}`}
            onClick={() => (voiceOpen ? closeVoices() : openVoices())}
            aria-label="查看同学评价"
            title="同学们说"
          >
            <Icon name="message" size={17} />
            <span>反馈</span>
            {unreadVoices > 0 && <i className={styles.railBadge}>{Math.min(9, unreadVoices)}</i>}
          </button>

          <button
            ref={intelDockRef}
            type="button"
            className={`${styles.railBtn} ${tutorialOpen ? styles.railBtnActive : ""}`}
            onClick={() => {
              const next = !tutorialOpen;
              closeTopPopovers();
              setLatestLogVisible(false);
              setTutorialOpen(next);
            }}
            aria-label="打开地图情报"
            title="地图情报"
          >
            <Icon name="map" size={17} />
            <span>情报</span>
          </button>

          <button
            type="button"
            className={`${styles.railBtn} ${logsOpen ? styles.railBtnActive : ""}`}
            onClick={() => {
              const next = !logsOpen;
              closeTopPopovers();
              setLatestLogVisible(false);
              setLogsOpen(next);
            }}
            aria-label="打开调度记录"
            title="调度记录"
          >
            <Icon name="route" size={17} />
            <span>日志</span>
            {state.logs.length > 0 && <i className={styles.railBadgeBlue}>{Math.min(9, state.logs.length)}</i>}
          </button>

          <button
            type="button"
            className={styles.railBtn}
            onClick={toggleFitMode}
            aria-label={mapFitMode === "cover" ? "切换全景视图" : "切换近景视图"}
            title={mapFitMode === "cover" ? "切换校园全景" : "切换竖屏近景"}
          >
            <Icon name="grid" size={17} />
            <span>{mapFitMode === "cover" ? "全景" : "近景"}</span>
          </button>

          {debugEnabled && (
            <>
              <button
                type="button"
                data-sfx="none"
                className={`${styles.railBtn} ${autoOperateEnabled ? styles.railBtnAutoActive : ""}`}
                onClick={toggleAutoOperate}
                aria-label={autoOperateEnabled ? "关闭自动运营" : "开启自动运营"}
                aria-pressed={autoOperateEnabled}
                title={autoOperateEnabled ? "关闭自动运营，恢复手动操作" : "开启自动运营沙盒（仅调试模式）"}
              >
                <Icon name="spark" size={17} />
                <span>自动</span>
                {autoOperateEnabled && <i className={styles.railPulseDot} aria-hidden="true" />}
              </button>

              <button
                type="button"
                className={styles.railBtn}
                onClick={() => setDebugOpen(true)}
                aria-label="打开调试工具"
                title="调试工具"
              >
                <Icon name="debug" size={17} />
                <span>调试</span>
              </button>
            </>
          )}
        </aside>

        {/* ===== 顶部锚定：精简关卡任务 / 无限运营简报弹层 ===== */}
        {missionOpen && (
          <section className={styles.missionPopover} data-tutorial-avoid="true" role="dialog" aria-label={state.endless?.enabled ? "无限模式概况" : "关卡任务"}>
            {state.endless?.enabled ? (
              <>
                <header className={styles.popHead}>
                  <strong>第 {state.endless.day} 天 无限概况</strong>
                  <button type="button" data-sfx="none" className={styles.closeMini} onClick={() => setMissionOpen(false)} aria-label="关闭概况">
                    <Icon name="close" size={14} />
                  </button>
                </header>
                <div className={styles.endlessMissionBody}>
                  <div className={styles.endlessEventCard}>
                    <div className={styles.endlessEventRow}>
                      <span>今日</span>
                      <strong>{state.endless.currentModifier.name}</strong>
                    </div>
                    <div className={styles.endlessEventTags}>
                      <em>客流 {(state.endless.demandMultiplier * state.endless.currentModifier.demandMultiplier).toFixed(2)}×</em>
                      <em>耗电 {state.endless.currentModifier.batteryDrainMultiplier.toFixed(2)}×</em>
                      <em>车费 {state.endless.currentModifier.fareMultiplier.toFixed(2)}×</em>
                    </div>
                  </div>
                  <div className={styles.endlessForecastRow}>
                    <span>明日预告</span>
                    <strong>{state.endless.nextModifier.name}</strong>
                  </div>
                  {state.endless.history.length > 0 && (
                    <div className={styles.endlessHistoryList}>
                      <small>近期日结</small>
                      {state.endless.history.slice(-3).reverse().map((row) => (
                        <div key={row.day} className={styles.endlessHistoryRow}>
                          <b>第 {row.day} 天</b>
                          <span>骑行 {row.ridesCompleted}</span>
                          <span>+¥{row.complianceBonus}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    data-sfx="task"
                    className={styles.endlessFinishBtn}
                    onClick={() => {
                      setMissionOpen(false);
                      engine.finishEndlessRun();
                      refresh((value) => value + 1);
                    }}
                  >
                    <Icon name="flag" size={14} />
                    主动收官并记分
                  </button>
                </div>
              </>
            ) : (
              <>
                <header className={styles.popHead}>
                  <strong>{level.tutorial.title}</strong>
                  <button type="button" data-sfx="none" className={styles.closeMini} onClick={() => setMissionOpen(false)} aria-label="关闭任务">
                    <Icon name="close" size={14} />
                  </button>
                </header>
                <p className={styles.missionGoal}>{level.tutorial.goal}</p>
                <div className={styles.missionSteps}>
                  {missionSteps.map((step, index) => (
                    <div className={step.done ? styles.missionStepDone : ""} key={step.label}>
                      <span className={styles.stepNum}>{step.done ? <Icon name="check" size={11} /> : index + 1}</span>
                      <strong>{step.label}</strong>
                      {step.detail && <small>{step.detail}</small>}
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {/* ===== 右侧贴合精简弹层：同学们说 ===== */}
        {voiceOpen && (
          <section
            className={`${styles.railPopover} ${voiceClosing ? styles.railPopoverClosing : ""}`}
            role="dialog"
            aria-label="同学们说"
          >
            <header className={styles.popHead}>
              <strong>同学们说</strong>
              <button type="button" data-sfx="none" className={styles.closeMini} onClick={closeVoices} aria-label="关闭反馈">
                <Icon name="close" size={14} />
              </button>
            </header>
            <div className={styles.popScroll}>
              {state.voices.length === 0 ? (
                <p className={styles.emptyState}>校园平稳运行，暂无新反馈</p>
              ) : (
                <div className={styles.voiceList}>
                  {state.voices.map((voice) => (
                    <article key={voice.id} className={`${styles.voiceCard} ${styles[`mood_${voice.mood}`]}`}>
                      <span className={styles.voiceCardEmoji}>{voice.emoji}</span>
                      <div>
                        <p>{voice.text}</p>
                        <small>
                          {state.level.stations.find((station) => station.id === voice.stationId)?.shortName}
                          <time>{formatDayTime(voice.minute, state.level.startMinute, Boolean(state.endless?.enabled))}</time>
                        </small>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ===== 右侧贴合精简弹层：实时客流情报 ===== */}
        {tutorialOpen && (
          <section className={styles.railPopover} data-tutorial-avoid="true" role="dialog" aria-label="地图情报">
            <header className={styles.popHead}>
              <div className={styles.popTitleInline}>
                <strong>客流情报</strong>
                <span className={styles.popChip}>{currentWindow?.label ?? "平峰"} {baseRate.toFixed(1)}/分</span>
              </div>
              <button type="button" data-sfx="none" className={styles.closeMini} onClick={() => setTutorialOpen(false)} aria-label="关闭情报">
                <Icon name="close" size={14} />
              </button>
            </header>

            <div className={styles.popScroll}>
              <div className={styles.intelList}>
                {stationIntel.map((item) => (
                  <button
                    type="button"
                    key={item.config.id}
                    className={styles.intelRow}
                    onClick={() => {
                      handleSelectStation(item.config.id);
                    }}
                  >
                    <span
                      className={styles.statusDot}
                      style={{ background: item.status?.fill ?? "#1ea86b" }}
                    />
                    <div className={styles.intelName}>
                      <strong>{item.config.shortName}</strong>
                      <small>{item.status?.state ?? "平稳"}</small>
                    </div>
                    <dl className={styles.intelNums}>
                      <div><dt>借</dt><dd>{Math.round(item.origin * 100)}%</dd></div>
                      <div><dt>还</dt><dd>{Math.round(item.demand * 100)}%</dd></div>
                      <div><dt>等</dt><dd className={item.waiting > 0 ? styles.intelWaitHot : ""}>{item.waiting}</dd></div>
                    </dl>
                  </button>
                ))}
              </div>
            </div>

            <div className={styles.legendRow}>
              <span><i className={styles.supplyGreen} />平稳</span>
              <span><i className={styles.supplyAmber} />偏紧</span>
              <span><i className={styles.supplyRed} />急缺/满位</span>
            </div>
          </section>
        )}

        {/* ===== 右侧贴合精简弹层：调度日志 ===== */}
        {logsOpen && (
          <section className={styles.railPopover} role="dialog" aria-label="调度记录">
            <header className={styles.popHead}>
              <strong>调度记录</strong>
              <button type="button" data-sfx="none" className={styles.closeMini} onClick={() => setLogsOpen(false)} aria-label="关闭日志">
                <Icon name="close" size={14} />
              </button>
            </header>
            <div className={styles.popScroll}>
              {state.logs.length === 0 ? (
                <p className={styles.emptyState}>暂无调度记录</p>
              ) : (
                <div className={styles.logList}>
                  {state.logs.slice(0, 14).map((log) => (
                    <article key={log.id} className={styles.logItem}>
                      <i className={styles[`tone_${log.tone}`]} />
                      <div>
                        <span><strong>{log.title}</strong><time>{formatDayTime(log.minute, state.level.startMinute, Boolean(state.endless?.enabled))}</time></span>
                        <p>{log.detail}</p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ===== 选点引导横幅（教学进行中自动隐藏，避免与教学卡叠压） ===== */}
        {!showTutorial && (dispatchMode !== "idle" || maintenanceTarget) && (
          <div className={styles.selectionBanner}>
            <span className={styles.selectionDot} />
            <div className={styles.selectionCopy}>
              <strong>
                {maintenanceTarget
                  ? "选择维修站点"
                  : dispatchMode === "pickSource"
                    ? "选择装车起点"
                    : dispatchMode === "pickTarget"
                      ? `点选终点 载运 ${transferQuantity} 辆`
                      : dispatchMode === "loopTarget"
                        ? `点选终点 循环 ${transferQuantity} 辆`
                        : "点选空车目的地"}
              </strong>
              <small>
                {maintenanceTarget
                  ? "驻站占 1 车位，自动补电与疏导"
                  : dispatchMode === "pickSource"
                    ? `请点击 ${truckStation?.shortName ?? "货车所在站"}`
                    : "在地图直接点选目标站点"}
              </small>
            </div>
            <button type="button" className={styles.cancelPickBtn} onClick={cancelDispatch}>
              取消
            </button>
          </div>
        )}

        {/* ===== Toast（带 4 秒误操作撤回兜底） ===== */}
        {toast && (
          <div className={`${styles.toast} ${styles[`toast_${toast.tone}`]} ${toast.undo ? styles.toastInteractive : ""}`}>
            <Icon name={toast.tone === "error" ? "alert" : toast.tone === "success" ? "check" : "spark"} size={14} />
            <span>{toast.text}</span>
            {toast.undo && (
              <button
                type="button"
                className={styles.toastUndoBtn}
                onClick={() => toast.undo?.run()}
              >
                {toast.undo.label}
              </button>
            )}
          </div>
        )}

        {/* ===== 超精简站点浮条（仅 ~96px 高度） ===== */}
        {selectedStation && selectedConfig && (
          <section
            data-tutorial-avoid="true"
            className={`${styles.stationCard} ${isPortrait ? styles.compactControlCard : styles.stationFloatDesktop}`}
            style={
              !isPortrait && stationPoint
                ? {
                    width: Math.min(286, stationCardWidth),
                    left: stationCardLeft,
                    top: stationPoint.y,
                    transform: stationCardBelow
                      ? "translate(-50%, 34px)"
                      : "translate(-50%, calc(-100% - 34px))",
                  }
                : undefined
            }
          >
            <header className={styles.stationTop}>
              <span className={styles.stationIconWell} style={{ color: selectedSupply?.fill }}>
                <Icon name={stationGlyphIcons[stationGlyph(selectedConfig)]} size={14} />
              </span>
              <strong className={styles.stationNameText}>{selectedConfig.shortName}</strong>
              <span
                className={styles.demandTag}
                style={{
                  color: selectedSupply?.deep,
                  background: selectedSupply?.pale,
                }}
              >
                {selectedSupply?.state}
              </span>
              <span className={styles.stationStockInline}>
                <b>{selectedStation.availableBikes}</b>/{selectedLimit}
              </span>
              <button
                type="button"
                data-sfx="none"
                className={styles.closeMini}
                onClick={() => setSelectedStationId(null)}
                aria-label="关闭站点详情"
              >
                <Icon name="close" size={13} />
              </button>
            </header>

            <div className={styles.stationInlineStats}>
              <span className={selectedStation.waitingStudents > 0 ? styles.statHot : ""}>
                等 <b>{selectedStation.waitingStudents}</b>
              </span>
              {!level.disableMaintenance && (
                <>
                  <span className={selectedStation.lowBatteryBikes > 0 ? styles.statWarn : ""}>
                    低电 <b>{selectedStation.lowBatteryBikes}</b>
                  </span>
                  <span className={selectedStation.blockedReturning > 0 ? styles.statHot : ""}>
                    受阻 <b>{Math.round(selectedStation.blockedReturning)}</b>
                  </span>
                </>
              )}
              <span>
                借<b>{Math.round(selectedOrigin * 100)}%</b> 还<b>{Math.round(selectedDest * 100)}%</b>
              </span>
              {tools.workers && <span>工 <b>{selectedStation.assignedWorkers}</b></span>}
            </div>

            <div className={styles.miniCapTrack}>
              <i
                style={{
                  width: `${Math.min(100, Math.round((selectedStation.availableBikes / Math.max(1, selectedLimit)) * 100))}%`,
                  background: selectedSupply?.fill,
                }}
              />
            </div>

            <div className={styles.compactActions}>
              {(() => {
                const needRefill =
                  selectedSupply?.state === "借车偏紧" ||
                  selectedSupply?.state === "急缺车辆" ||
                  selectedStation.waitingStudents > 0;
                const needClear =
                  selectedOccupancyRatio >= 0.72 || selectedStation.blockedReturning > 0;
                const smartSuggestion = tools.smartStationActions
                  ? needRefill && selectedRefillSuggestion
                    ? { kind: "refill" as const, data: selectedRefillSuggestion }
                    : needClear && selectedClearSuggestion
                      ? { kind: "clear" as const, data: selectedClearSuggestion }
                      : selectedRefillSuggestion
                        ? { kind: "refill" as const, data: selectedRefillSuggestion }
                        : selectedClearSuggestion
                          ? { kind: "clear" as const, data: selectedClearSuggestion }
                          : null
                  : null;
                const smartBtn = smartSuggestion ? (
                  <button
                    ref={stationSmartActionRef}
                    type="button"
                    className={styles.miniBtnPeer}
                    title={
                      smartSuggestion.kind === "refill"
                        ? `从${state.level.stations.find((s) => s.id === smartSuggestion.data.sourceId)?.shortName ?? "富余站"}调派 ${smartSuggestion.data.count} 辆`
                        : `清运 ${smartSuggestion.data.count} 辆至${state.level.stations.find((s) => s.id === smartSuggestion.data.targetId)?.shortName ?? "缺车站"}`
                    }
                    onClick={() =>
                      runSmartTransfer(
                        smartSuggestion.data.sourceId,
                        smartSuggestion.data.targetId,
                        smartSuggestion.data.count,
                        smartSuggestion.data.unitId,
                      )
                    }
                  >
                    <Icon name="truck" size={13} />
                    {smartSuggestion.kind === "refill" ? "补车" : "清淤"} {smartSuggestion.data.count}
                  </button>
                ) : null;

                const truckBtn =
                  selectedUnitsHere.length > 0 ? (
                    <button
                      type="button"
                      className={styles.miniBtnPeer}
                      onClick={() => {
                        setSelectedUnitId(selectedUnitsHere[0]!.id);
                        setSelectedStationId(null);
                        setTruckPanelOpen(true);
                      }}
                    >
                      <Icon name="truck" size={13} />
                      调拖车({selectedUnitsHere.length})
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.miniBtnPeer}
                      onClick={beginEmptyMoveToStation}
                    >
                      <Icon name="route" size={13} />
                      空车来
                    </button>
                  );

                return (
                  <>
                    {smartBtn}
                    {truckBtn}
                  </>
                );
              })()}

              {tools.workers && hasIdleWorkerElsewhere && (
                <button
                  type="button"
                  className={styles.miniBtnPeer}
                  onClick={() => dispatchWorkerDirectly(selectedConfig.id)}
                >
                  <Icon name="wrench" size={13} />
                  派工人
                </button>
              )}
            </div>
          </section>
        )}

        {/* ===== 超精简拖车控制条（多车无滚动条自适应网格 + 操作后保持开启） ===== */}
        {truckPanelOpen && selectedUnit && (
          <section className={styles.compactControlCard} data-tutorial-avoid="true" role="dialog" aria-label="拖车调度面板">
            {(() => {
              const unitIndex = Math.max(0, state.units.findIndex((item) => item.id === selectedUnit.id));
              const nextIdleUnit = state.units.find(
                (item) => item.id !== selectedUnit.id && item.status === "idle",
              );
              const cycleUnit = (delta: number) => {
                if (state.units.length <= 1) return;
                const nextIdx = (unitIndex + delta + state.units.length) % state.units.length;
                setSelectedUnitId(state.units[nextIdx]!.id);
              };
              return (
                <>
                  <header className={styles.controlBarHead}>
                    {state.units.length > 1 && (
                      <button
                        type="button"
                        className={styles.navUnitBtn}
                        onClick={() => cycleUnit(-1)}
                        aria-label="上一辆拖车"
                      >
                        ‹
                      </button>
                    )}
                    <div className={styles.activeUnitSummary}>
                      <i className={selectedUnit.status === "idle" ? styles.dotIdle : styles.dotBusy} />
                      <strong>{String(unitIndex + 1).padStart(2, "0")}号</strong>
                      <span>{truckStation?.shortName ?? "在途"}</span>
                    </div>
                    {state.units.length > 1 && (
                      <button
                        type="button"
                        className={styles.navUnitBtn}
                        onClick={() => cycleUnit(1)}
                        aria-label="下一辆拖车"
                      >
                        ›
                      </button>
                    )}
                    {!task && truckStationState ? (
                      <span className={styles.stockChip} title="拖车所在站可用电动车">
                        存{truckStationState.availableBikes}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      data-sfx="none"
                      className={styles.closeMini}
                      onClick={() => {
                        setTruckPanelOpen(false);
                        if (dispatchMode !== "idle") cancelDispatch();
                      }}
                      aria-label="关闭拖车面板"
                    >
                      <Icon name="close" size={13} />
                    </button>
                  </header>

                  {state.units.length > 1 && (
                    <div className={styles.unitGrid} role="tablist" aria-label="切换拖车">
                      {state.units.map((unit, index) => (
                        <button
                          type="button"
                          role="tab"
                          aria-selected={unit.id === selectedUnit.id}
                          key={unit.id}
                          className={unit.id === selectedUnit.id ? styles.unitGridActive : styles.unitGridItem}
                          onClick={() => setSelectedUnitId(unit.id)}
                          title={`${String(index + 1).padStart(2, "0")}号 ${state.level.stations.find((s) => s.id === unit.stationId)?.shortName ?? "在途"}`}
                        >
                          <i className={unit.status === "idle" ? styles.dotIdle : styles.dotBusy} />
                          <span>{String(index + 1).padStart(2, "0")}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {!task ? (
                    <>
                      {selectedUnit.loop && (
                        <div className={styles.loopStatusCard}>
                          <div className={styles.loopStatusHead}>
                            <strong>
                              循环 {state.level.stations.find((s) => s.id === selectedUnit.loop?.sourceId)?.shortName}
                              <Icon name="arrow" size={12} />
                              {state.level.stations.find((s) => s.id === selectedUnit.loop?.targetId)?.shortName}
                            </strong>
                            <span>
                              {selectedUnit.loop.status === "waiting_bikes"
                                ? "蓄车待命"
                                : selectedUnit.loop.status === "waiting_space"
                                  ? "待终点空位"
                                  : `已运 ${selectedUnit.loop.tripsCompleted} 趟`}
                            </span>
                          </div>
                          <div className={styles.compactActions}>
                            <button
                              type="button"
                              className={styles.miniBtnPeer}
                              onClick={() => {
                                const res = engine.reverseTruckLoop(selectedUnit.id);
                                notify(res.message, res.ok ? "info" : "error");
                                refresh((value) => value + 1);
                              }}
                            >
                              <Icon name="restart" size={13} />
                              反转方向
                            </button>
                            <button
                              type="button"
                              className={styles.miniBtnPeer}
                              onClick={() => {
                                const res = engine.stopTruckLoop(selectedUnit.id);
                                notify(res.message, res.ok ? "info" : "error");
                                refresh((value) => value + 1);
                              }}
                            >
                              <Icon name="close" size={13} />
                              停止循环
                            </button>
                          </div>
                        </div>
                      )}

                      {!selectedUnit.loop && (
                        <>
                          {tools.loopDispatch && (
                            <div className={styles.modeSegRow} role="tablist" aria-label="调度模式">
                              <button
                                type="button"
                                role="tab"
                                aria-selected={truckOrderMode === "once"}
                                className={truckOrderMode === "once" ? styles.modeSegActive : styles.modeSegBtn}
                                onClick={() => {
                                  setTruckOrderMode("once");
                                  if (dispatchMode === "loopTarget") cancelDispatch();
                                }}
                              >
                                单次调度
                              </button>
                              <button
                                ref={truckLoopTabRef}
                                type="button"
                                role="tab"
                                aria-selected={truckOrderMode === "loop"}
                                className={truckOrderMode === "loop" ? styles.modeSegActive : styles.modeSegBtn}
                                onClick={() => {
                                  setTruckOrderMode("loop");
                                  if (dispatchMode === "pickTarget" || dispatchMode === "moveTarget") cancelDispatch();
                                }}
                              >
                                循环专线
                              </button>
                            </div>
                          )}

                          <div className={styles.inlineSliderRow}>
                            <button
                              type="button"
                              className={styles.stepMiniBtn}
                              onClick={() => setUnitQuantity(Math.floor((transferQuantity - 1) / 5) * 5)}
                              disabled={transferQuantity <= 0}
                              aria-label="减少托运数量"
                            >
                              −
                            </button>
                            <input
                              type="range"
                              min="0"
                              max={selectedUnitMaxQty}
                              step="1"
                              value={transferQuantity}
                              aria-label="拖车托运数量"
                              className={styles.loadSlider}
                              style={{ "--load-percent": `${(transferQuantity / selectedUnitMaxQty) * 100}%` } as CSSProperties}
                              onChange={(event) => setUnitQuantity(Number(event.target.value))}
                            />
                            <button
                              type="button"
                              className={styles.stepMiniBtn}
                              onClick={() => setUnitQuantity(Math.ceil((transferQuantity + 1) / 5) * 5)}
                              disabled={transferQuantity >= selectedUnitMaxQty}
                              aria-label="增加托运数量"
                            >
                              +
                            </button>
                            <strong className={styles.loadQtyBadge} title={truckStationState && transferQuantity > truckStationState.availableBikes ? `实装 ${actualLoadCount} 辆` : undefined}>
                              {transferQuantity}辆
                            </strong>
                          </div>

                          <div className={styles.quickPresets} aria-label="快捷托运数量">
                            {transferPresets.map((qty) => (
                              <button
                                type="button"
                                key={qty}
                                className={transferQuantity === qty ? styles.presetActive : styles.presetChip}
                                onClick={() => setUnitQuantity(qty)}
                              >
                                {qty === 0 ? "空车" : qty === selectedUnitMaxQty ? `满${qty}` : `${qty}辆`}
                              </button>
                            ))}
                          </div>

                          {truckOrderMode === "loop" && tools.loopDispatch ? (
                            <div className={styles.compactActions}>
                              <button
                                ref={truckLoopStartRef}
                                type="button"
                                className={dispatchMode === "loopTarget" ? styles.miniBtnPeerActive : styles.miniBtnPeer}
                                onClick={beginTransferFromTruck}
                                disabled={selectedUnit.status !== "idle" || transferQuantity <= 0}
                              >
                                <Icon name="restart" size={14} />
                                {dispatchMode === "loopTarget" ? "选循环终点…" : `开启循环 ${transferQuantity}辆`}
                              </button>
                            </div>
                          ) : (
                            <div className={styles.compactActions}>
                              <button
                                ref={truckTransferBtnRef}
                                type="button"
                                className={dispatchMode === "pickTarget" ? styles.miniBtnPeerActive : styles.miniBtnPeer}
                                onClick={beginTransferFromTruck}
                                disabled={selectedUnit.status !== "idle" || transferQuantity <= 0}
                              >
                                <Icon name="truck" size={14} />
                                {dispatchMode === "pickTarget"
                                  ? "选终点站…"
                                  : `载运${truckStationState && transferQuantity > truckStationState.availableBikes ? ` ${actualLoadCount}/${transferQuantity}辆` : ` ${transferQuantity}辆`}`}
                              </button>
                              <button
                                type="button"
                                className={dispatchMode === "moveTarget" ? styles.miniBtnPeerActive : styles.miniBtnPeer}
                                onClick={beginEmptyMove}
                                disabled={selectedUnit.status !== "idle"}
                              >
                                <Icon name="route" size={14} />
                                {dispatchMode === "moveTarget" ? "选终点站…" : "空车移动"}
                              </button>
                            </div>
                          )}
                        </>
                      )}
                    </>
                  ) : (
                    <div className={styles.compactTaskBox}>
                      <div className={styles.compactTaskRow}>
                        <strong>
                          {state.level.stations.find((station) => station.id === (task.phase === "pickup" ? (task.pickupFromId ?? task.sourceId) : task.sourceId))?.shortName}
                          <Icon name="arrow" size={12} />
                          {state.level.stations.find((station) => station.id === (task.phase === "pickup" ? task.sourceId : task.targetId))?.shortName}
                        </strong>
                        <span>
                          {taskPhaseLabel} {task.kind === "transfer" ? `${task.loadedCount || task.requestedCount}辆` : "空驶"} {Math.max(1, Math.ceil(task.phaseMinutesRemaining))}分
                        </span>
                        {(task.phase === "loading" || task.phase === "pickup" || (task.kind === "empty" && task.phase === "moving")) && (
                          <button
                            type="button"
                            className={styles.cancelTaskLink}
                            onClick={() => {
                              const result = engine.cancelTruckTask(selectedUnit.id);
                              notify(result.message, result.ok ? "info" : "error");
                              refresh((value) => value + 1);
                            }}
                          >
                            取消
                          </button>
                        )}
                      </div>
                      <div className={styles.taskBar}><i style={{ width: `${taskProgress}%` }} /></div>
                      {selectedUnit.loop && (
                        <div className={styles.loopInlineActions}>
                          <small>循环中 已运 {selectedUnit.loop.tripsCompleted} 趟</small>
                          <button
                            type="button"
                            className={styles.loopMiniBtn}
                            onClick={() => {
                              const res = engine.reverseTruckLoop(selectedUnit.id);
                              notify(res.message, res.ok ? "info" : "error");
                              refresh((value) => value + 1);
                            }}
                          >
                            反转
                          </button>
                          <button
                            type="button"
                            className={styles.loopMiniBtn}
                            onClick={() => {
                              const res = engine.stopTruckLoop(selectedUnit.id);
                              notify(res.message, res.ok ? "info" : "error");
                              refresh((value) => value + 1);
                            }}
                          >
                            停循环
                          </button>
                        </div>
                      )}
                      {nextIdleUnit && (
                        <button
                          type="button"
                          className={styles.nextIdleBtn}
                          onClick={() => setSelectedUnitId(nextIdleUnit.id)}
                        >
                          <i className={styles.dotIdle} />
                          切换空闲拖车 {String(state.units.findIndex((u) => u.id === nextIdleUnit.id) + 1).padStart(2, "0")}号
                        </button>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </section>
        )}

        {/* ===== 超精简维修工人控制条（多工无滚动条自适应网格 + 操作后保持开启） ===== */}
        {workerPanelOpen && selectedWorker && (
          <section className={styles.compactControlCard} data-tutorial-avoid="true" role="dialog" aria-label="维修工人面板">
            {(() => {
              const workerIndex = Math.max(0, state.workers.findIndex((item) => item.id === selectedWorker.id));
              const nextIdleWorker = state.workers.find(
                (item) => item.id !== selectedWorker.id && item.status === "idle",
              );
              const cycleWorker = (delta: number) => {
                if (state.workers.length <= 1) return;
                const nextIdx = (workerIndex + delta + state.workers.length) % state.workers.length;
                setSelectedWorkerId(state.workers[nextIdx]!.id);
              };
              return (
                <>
                  <header className={styles.controlBarHead}>
                    {state.workers.length > 1 && (
                      <button
                        type="button"
                        className={styles.navUnitBtn}
                        onClick={() => cycleWorker(-1)}
                        aria-label="上一位工人"
                      >
                        ‹
                      </button>
                    )}
                    <div className={styles.activeUnitSummary}>
                      <i className={selectedWorker.status === "idle" ? styles.dotIdle : styles.dotBusy} />
                      <strong>{String(workerIndex + 1).padStart(2, "0")}号</strong>
                      <span>
                        {selectedWorker.task
                          ? "在途"
                          : workerStation?.shortName ?? "待命"}
                      </span>
                    </div>
                    {state.workers.length > 1 && (
                      <button
                        type="button"
                        className={styles.navUnitBtn}
                        onClick={() => cycleWorker(1)}
                        aria-label="下一位工人"
                      >
                        ›
                      </button>
                    )}
                    {!workerTask && workerStationState ? (
                      <span className={styles.stockChip} title="所在站低电量与受阻还车">
                        电{workerStationState.lowBatteryBikes}/阻{Math.round(workerStationState.blockedReturning)}
                      </span>
                    ) : null}
                    <button
                      type="button"
                      data-sfx="none"
                      className={styles.closeMini}
                      onClick={() => {
                        setWorkerPanelOpen(false);
                        if (maintenanceTarget) cancelDispatch();
                      }}
                      aria-label="关闭工人面板"
                    >
                      <Icon name="close" size={13} />
                    </button>
                  </header>

                  {state.workers.length > 1 && (
                    <div className={styles.unitGrid} role="tablist" aria-label="切换维修工人">
                      {state.workers.map((worker, index) => (
                        <button
                          type="button"
                          role="tab"
                          aria-selected={worker.id === selectedWorker.id}
                          key={worker.id}
                          className={worker.id === selectedWorker.id ? styles.unitGridActive : styles.unitGridItem}
                          onClick={() => setSelectedWorkerId(worker.id)}
                          title={`${String(index + 1).padStart(2, "0")}号 ${worker.task ? "在途" : state.level.stations.find((s) => s.id === worker.stationId)?.shortName ?? "待命"}`}
                        >
                          <i className={worker.status === "idle" ? styles.dotIdle : styles.dotBusy} />
                          <span>{String(index + 1).padStart(2, "0")}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {workerTask ? (
                    <div className={styles.compactTaskBox}>
                      <div className={styles.compactTaskRow}>
                        <strong>
                          {state.level.stations.find((station) => station.id === workerTask.sourceId)?.shortName}
                          <Icon name="arrow" size={12} />
                          {state.level.stations.find((station) => station.id === workerTask.targetId)?.shortName}
                        </strong>
                        <span>
                          {workerTask.phase === "moving" ? "前往中" : "维护中"} {Math.max(1, Math.ceil(workerTask.phaseMinutesRemaining))}分
                        </span>
                        {workerTask.phase === "moving" && (
                          <button
                            type="button"
                            className={styles.cancelTaskLink}
                            onClick={() => {
                              const result = engine.cancelWorkerTask(selectedWorker.id);
                              notify(result.message, result.ok ? "info" : "error");
                              refresh((value) => value + 1);
                            }}
                          >
                            撤回
                          </button>
                        )}
                      </div>
                      <div className={styles.taskBar}><i style={{ width: `${workerTaskProgress}%` }} /></div>
                      {nextIdleWorker && (
                        <button
                          type="button"
                          className={styles.nextIdleBtn}
                          onClick={() => setSelectedWorkerId(nextIdleWorker.id)}
                        >
                          <i className={styles.dotIdle} />
                          切换空闲工人 {String(state.workers.findIndex((w) => w.id === nextIdleWorker.id) + 1).padStart(2, "0")}号
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className={styles.compactActions}>
                      <button
                        ref={workerPickBtnRef}
                        type="button"
                        className={maintenanceTarget ? styles.miniBtnPeerActive : styles.miniBtnPeer}
                        onClick={beginWorkerMaintenance}
                        disabled={selectedWorker.status !== "idle"}
                      >
                        <Icon name="route" size={14} />
                        {maintenanceTarget ? "选目标站…" : "选站维护"}
                      </button>
                      {urgentMaintenanceStation?.cfg && (
                        <button
                          ref={workerQuickDispatchRef}
                          type="button"
                          className={styles.miniBtnPeer}
                          disabled={selectedWorker.status !== "idle"}
                          onClick={() => dispatchWorkerDirectly(urgentMaintenanceStation.st.id)}
                        >
                          <Icon name="wrench" size={14} />
                          速派→{urgentMaintenanceStation.cfg.shortName}
                        </button>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </section>
        )}
      </main>

      {/* 调试模式自动运营沙盒状态条（可随时一键停止并恢复手动接管） */}
      {debugEnabled && autoOperateEnabled && !showTutorial && state.status === "playing" && (
        <div className={styles.autoPilotBanner} role="status" aria-live="polite">
          <span className={styles.autoPilotDot} aria-hidden="true" />
          <strong>自动运营沙盒</strong>
          <small>
            派车 {autoOperatorRef.current?.getStats().dispatches ?? 0} 维修 {autoOperatorRef.current?.getStats().workerMoves ?? 0}
          </small>
          <button type="button" data-sfx="toggleOff" onClick={toggleAutoOperate}>
            接管
          </button>
        </div>
      )}

      {/* ===== 底部悬浮精巧指挥双胶囊（自然紧凑宽度，不占满底边） ===== */}
      <footer className={styles.commandDock}>
        <button
          ref={truckButtonRef}
          type="button"
          className={`${styles.dockPill} ${truckPanelOpen ? styles.dockPillActive : ""}`}
          onClick={() => {
            const next = !truckPanelOpen;
            setWorkerPanelOpen(false);
            setSelectedStationId(null);
            setTruckPanelOpen(next);
          }}
          aria-label="打开拖车面板"
          aria-pressed={truckPanelOpen}
        >
          <span className={styles.dockPillIcon}>
            <Icon name="truck" size={16} />
            <i className={idleTruckCount > 0 ? styles.dotIdle : styles.dotBusy} />
          </span>
          <span className={styles.dockPillLabel}>
            <strong>拖车</strong>
            <small>{idleTruckCount}/{state.units.length}</small>
          </span>
        </button>

        {tools.workers && (
          <button
            ref={workerButtonRef}
            type="button"
            className={`${styles.dockPill} ${workerPanelOpen ? styles.dockPillActive : ""}`}
            onClick={() => {
              const next = !workerPanelOpen;
              setTruckPanelOpen(false);
              setSelectedStationId(null);
              setWorkerPanelOpen(next);
            }}
            aria-label="打开维修工人面板"
            aria-pressed={workerPanelOpen}
            disabled={state.workers.length === 0}
          >
            <span className={styles.dockPillIcon}>
              <Icon name="wrench" size={15} />
              <i className={idleWorkerCount > 0 ? styles.dotIdle : styles.dotBusy} />
            </span>
            <span className={styles.dockPillLabel}>
              <strong>工人</strong>
              <small>{state.workers.length === 0 ? "无" : `${idleWorkerCount}/${state.workers.length}`}</small>
            </span>
          </button>
        )}
      </footer>

      {/* ===== 系统暂停菜单（左上返回键触发，毛玻璃遮罩彻底挂起；右上 ⏸ 仅作无遮罩战术停表） ===== */}
      {systemPaused && !showTutorial && !settingsOpen && state.status === "playing" && (
        <div
          className={styles.pauseBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) closeSystemPause();
          }}
        >
          <section className={styles.pauseCard} role="dialog" aria-modal="true" aria-label="系统暂停菜单">
            <span className={styles.pauseBadgeIcon}>
              <Icon name="pause" size={24} />
            </span>
            <h2>暂停休息</h2>
            <p>
              {stageLabelText} {formatDayTime(state.gameMinute, state.level.startMinute, Boolean(state.endless?.enabled))}
            </p>
            <small className={styles.pauseSaveHint}>当前运营进度已自动保存</small>
            <button
              type="button"
              data-sfx="none"
              className={`mg-btn mg-btn--block ${styles.pauseResumeBtn}`}
              onClick={closeSystemPause}
            >
              <Icon name="play" size={18} />
              继续调度
            </button>
            <div className={styles.pauseSubActions}>
              <button
                type="button"
                className="mg-btn mg-btn--white mg-btn--sm"
                onClick={restartRun}
              >
                <Icon name="restart" size={14} />
                重开
              </button>
              <button
                type="button"
                data-sfx="none"
                className="mg-btn mg-btn--white mg-btn--sm"
                onClick={openSettings}
              >
                <Icon name="settings" size={14} />
                设置
              </button>
              <button
                type="button"
                data-sfx="modalClose"
                className="mg-btn mg-btn--white mg-btn--sm"
                onClick={exitRun}
              >
                <Icon name="exit" size={14} />
                退出
              </button>
            </div>
          </section>
        </div>
      )}

      <SettingsModal
        open={settingsOpen}
        theme={theme}
        musicEnabled={musicEnabled}
        soundEnabled={soundEnabled}
        musicVolume={musicVolume}
        soundVolume={soundVolume}
        debugEnabled={debugEnabled}
        showDebugSection={debugEntryUnlocked}
        inGameActions={
          state.status === "playing"
            ? {
                stageLabel: stageLabelText,
                gameTime: formatDayTime(state.gameMinute, state.level.startMinute, Boolean(state.endless?.enabled)),
                onRestart: restartRun,
                onExit: exitRun,
              }
            : undefined
        }
        onThemeChange={onThemeChange}
        onMusicChange={onMusicChange}
        onSoundChange={onSoundChange}
        onMusicVolumeChange={onMusicVolumeChange}
        onSoundVolumeChange={onSoundVolumeChange}
        onDebugChange={onDebugChange}
        onResetFreshPlay={handleResetFreshPlay}
        onClose={closeSettings}
      />

      <DebugDrawer
        engine={engine}
        open={debugEnabled && debugOpen}
        selectedStationId={selectedStationId ?? selectedUnit?.stationId ?? state.level.stations[0]?.id ?? ""}
        showGrid={showGrid}
        showRoutes={showRoutes}
        onShowGrid={setShowGrid}
        onShowRoutes={setShowRoutes}
        onClose={() => setDebugOpen(false)}
        onRefresh={() => refresh((value) => value + 1)}
        onRestart={restartRun}
        onExit={exitRun}
        onUnlockAll={onUnlockAll}
        onReplayTutorial={
          !customRun && (endlessMode || (levelNumber >= 1 && levelNumber <= 5) || levelNumber === 10)
            ? () => {
                setDebugOpen(false);
                closeTopPopovers();
                closeBottomControls();
                resetSelection();
                setTutorialDone({
                  station: false,
                  mission: false,
                  intel: false,
                  truck: false,
                  worker: false,
                  firstDispatch: false,
                  workerDispatch: false,
                  tacticalPause: false,
                  dragDispatch: false,
                  smartAction: false,
                  loopStart: false,
                });
                setTutorialStep(0);
                setShowTutorial(true);
                engine.setPaused(true);
                refresh((value) => value + 1);
              }
            : undefined
        }
        onResetTutorials={() => {
          clearLevelTutorialsSeen();
          notify("已重置全部教学标记，进关将重新引导", "success");
        }}
        onResetFreshPlay={handleResetFreshPlay}
        onImportLevel={(raw) => {
          const customLevel = parseLevelConfig(raw);
          onLoadLevel(customLevel);
          setDebugOpen(false);
        }}
      />

      {showTutorial && (
        <TutorialOverlay
          steps={tutorialSteps}
          currentStep={tutorialStep}
          layoutKey={`${levelNumber}|${tutorialStep}|${truckPanelOpen}|${workerPanelOpen}|${selectedStationId ?? ""}|${dispatchMode}|${truckOrderMode}|${maintenanceTarget}|${tacticalFrozen}|${hudResourceWrapped}|${missionOpen}|${tutorialOpen}`}
          topSafeOffset={hudResourceWrapped ? 96 : 62}
          onStepChange={handleTutorialStepChange}
          onFinish={finishTutorial}
          onSkip={finishTutorial}
        />
      )}

      {state.status === "finished" && (
        <ReportModal
          state={state}
          levelNumber={levelNumber}
          missionComplete={state.endReason === "closing"}
          onRestart={restartRun}
          onExit={onExit}
          exitLabel={exitLabel}
          onNext={onNextLevel}
          hasNext={hasNextLevel}
        />
      )}
    </div>
  );
}
