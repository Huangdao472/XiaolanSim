import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { audioManager } from "../audio/audioManager";
import { MapCanvas } from "../components/MapCanvas";
import { parseLevelConfig } from "../content/loadLevel";
import { clearRunSnapshot, loadRunSnapshot, saveRunSnapshot } from "../content/runSave";
import { formatGameTime } from "../lib/format";
import { registerBackHandler, subscribeAppActive } from "../lib/nativeBridge";
import { useAnimatedNumber } from "../lib/useAnimatedNumber";
import type { MapFitMode, MapRenderer, MapTheme } from "../render/MapRenderer";
import { GameEngine, MAX_TRANSFER_QUANTITY, stationBikeLimit } from "../sim/GameEngine";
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
  theme: MapTheme;
  debugEnabled: boolean;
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
  onRestart: () => void;
  onLoadLevel: (level: LevelConfig) => void;
  onLevelComplete: (stars: number, score: number) => void;
  onNextLevel: () => void;
  onUnlockAll: () => void;
  onResetFreshPlay?: () => void;
  hasNextLevel: boolean;
}

type DispatchMode = "idle" | "pickSource" | "pickTarget" | "moveTarget";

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
  theme,
  debugEnabled,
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
  onRestart,
  onLoadLevel,
  onLevelComplete,
  onNextLevel,
  onUnlockAll,
  onResetFreshPlay,
  hasNextLevel,
}: GameScreenProps) {
  const [initialRun] = useState(() => {
    const nextEngine = new GameEngine(level);
    const saved = loadRunSnapshot(level);
    const resumed = Boolean(saved && nextEngine.restoreSnapshot(saved.snapshot));
    if (loading) nextEngine.setPaused(true);
    else if (resumed) nextEngine.setPaused(false);
    else if (levelNumber === 1) nextEngine.setPaused(true);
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
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  const [exitConfirmClosing, setExitConfirmClosing] = useState(false);
  const exitCloseTimerRef = useRef<number | null>(null);
  const [showGrid, setShowGrid] = useState(false);
  const [showRoutes, setShowRoutes] = useState(false);
  const [viewedDorm, setViewedDorm] = useState(false);
  const [showTutorial, setShowTutorial] = useState(levelNumber === 1 && !initialRun.resumed);
  const [tutorialStep, setTutorialStep] = useState(0);
  const [toast, setToast] = useState<{ text: string; tone: "info" | "error" | "success" } | null>(
    initialRun.resumed ? { text: "已恢复上次运营进度", tone: "success" } : null,
  );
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
  const voiceDockRef = useRef<HTMLButtonElement | null>(null);
  const truckButtonRef = useRef<HTMLButtonElement | null>(null);
  const workerButtonRef = useRef<HTMLButtonElement | null>(null);
  const [hudResourceWrapped, setHudResourceWrapped] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth < 540 : false,
  );
  const completedRef = useRef(false);
  const saveEnabledRef = useRef(true);
  const settingsPausedGameRef = useRef(false);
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
  const shiftProgress = Math.max(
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

  const openSettings = () => {
    settingsPausedGameRef.current = state.status === "playing" && !state.paused;
    if (settingsPausedGameRef.current) engine.setPaused(true);
    setSettingsOpen(true);
    refresh((value) => value + 1);
  };

  const closeSettings = () => {
    setSettingsOpen(false);
    if (settingsPausedGameRef.current && state.status === "playing") {
      engine.setPaused(false);
    }
    settingsPausedGameRef.current = false;
    refresh((value) => value + 1);
  };

  useEffect(() => {
    let frame = 0;
    let lastRefresh = 0;
    let lastSignature = "";
    const update = (now: number) => {
      if (now - lastRefresh >= 100) {
        lastRefresh = now;
        const current = engine.getState();
        const viewSig = mapRendererRef.current?.getViewSignature() ?? "";
        const signature = `${current.gameMinute.toFixed(2)}|${current.paused}|${current.status}|${current.funds.toFixed(1)}|${current.complaint.toFixed(1)}|${current.logs[0]?.id ?? 0}|${current.voices[0]?.id ?? 0}|${current.trips.length}|${viewSig}`;
        if (signature !== lastSignature) {
          lastSignature = signature;
          refresh((value) => value + 1);
        }
      }
      frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [engine]);

  useEffect(() => {
    if (loading) {
      engine.setPaused(true);
    } else if (state.status === "playing" && !showTutorial) {
      engine.setPaused(false);
    }
  }, [engine, loading, showTutorial, state.status]);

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
    audioManager.playSfx(state.endReason === "closing" ? "complete" : "error");
    if (state.endReason === "closing") onLevelComplete(state.stars, state.score);
  }, [level, onLevelComplete, state.endReason, state.score, state.stars, state.status]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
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

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (showTutorial) {
        if (event.code === "Space") event.preventDefault();
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        engine.togglePause();
        refresh((value) => value + 1);
      }
      if (event.key.toLowerCase() === "d" && debugEnabled) {
        setDebugOpen((value) => !value);
      }
      if (event.key === "Escape") {
        if (exitConfirmOpen) closeExitConfirm();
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
    exitConfirmOpen,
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
  ]);

  const notify = (text: string, tone: "info" | "error" | "success" = "info") => {
    setToast({ text, tone });
    audioManager.playSfx(tone === "error" ? "error" : tone === "success" ? "task" : "select");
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
    setSelectedStationId(null);
    setTruckPanelOpen(false);
    setWorkerPanelOpen(false);
    closeTopPopovers();
    setDispatchMode("moveTarget");
    setDispatchSourceId(selectedUnit.stationId);
    notify("请点击地图上的目标站点");
  };

  const beginTransferFromTruck = () => {
    if (!selectedUnit) return;
    if (selectedUnit.status !== "idle") {
      notify("该拖车正在执行任务", "error");
      return;
    }
    setSelectedStationId(null);
    setTruckPanelOpen(false);
    setWorkerPanelOpen(false);
    closeTopPopovers();
    setDispatchSourceId(selectedUnit.stationId);
    setDispatchMode("pickTarget");
    notify(`托运 ${transferQuantity} 辆：请点击终点站点`);
  };

  const beginWorkerMaintenance = () => {
    if (!selectedWorker || state.status !== "playing") return;
    if (selectedWorker.status !== "idle") {
      notify("维修工人正在执行其他任务", "error");
      return;
    }
    setSelectedStationId(null);
    setWorkerPanelOpen(false);
    setTruckPanelOpen(false);
    closeTopPopovers();
    setMaintenanceTarget(true);
    notify("请点击需要维护的站点");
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
    notify(result.message, result.ok ? "success" : "error");
    if (result.ok) {
      resetSelection();
      setSelectedStationId(null);
      setWorkerPanelOpen(false);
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
      notify("货车已经在该站点", "error");
      return;
    }
    setSelectedUnitId(candidate.id);
    const result = engine.issueEmptyMove(selectedStationId, candidate.id);
    notify(result.message, result.ok ? "success" : "error");
    resetSelection();
    setSelectedStationId(null);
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
      closeTopPopovers();
    }
    if (stationId === "tinghai") setViewedDorm(true);

    if (maintenanceTarget) {
      if (selectedWorker) {
        const result = engine.issueWorkerTask(selectedWorker.id, stationId);
        notify(result.message, result.ok ? "success" : "error");
        if (result.ok) {
          resetSelection();
          setSelectedStationId(null);
          refresh((value) => value + 1);
        }
      }
      return;
    }

    if (dispatchMode === "pickSource") {
      if (!selectedUnit || stationId !== selectedUnit.stationId) {
        const station = state.level.stations.find((item) => item.id === stationId);
        notify(`${station?.shortName ?? "该站"}不是货车当前位置`, "error");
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
      notify(result.message, result.ok ? "success" : "error");
      if (result.ok) {
        resetSelection();
        setSelectedStationId(null);
        refresh((value) => value + 1);
      }
      return;
    }

    if (dispatchMode === "moveTarget") {
      if (!selectedUnit || stationId === selectedUnit.stationId) {
        notify("货车已经在该站点", "error");
        return;
      }
      const result = engine.issueEmptyMove(stationId, selectedUnit.id);
      notify(result.message, result.ok ? "success" : "error");
      if (result.ok) {
        resetSelection();
        setSelectedStationId(null);
        refresh((value) => value + 1);
      }
    }
  };

  const cancelDispatch = () => {
    resetSelection();
  };

  const openExitConfirm = () => {
    if (exitCloseTimerRef.current !== null) {
      window.clearTimeout(exitCloseTimerRef.current);
      exitCloseTimerRef.current = null;
    }
    setExitConfirmClosing(false);
    audioManager.playSfx("modalOpen");
    setExitConfirmOpen(true);
  };

  const closeExitConfirm = () => {
    if (exitConfirmClosing) return;
    audioManager.playSfx("modalClose");
    setExitConfirmClosing(true);
    exitCloseTimerRef.current = window.setTimeout(() => {
      setExitConfirmOpen(false);
      setExitConfirmClosing(false);
      exitCloseTimerRef.current = null;
    }, 180);
  };

  useEffect(() => {
    return () => {
      if (exitCloseTimerRef.current !== null) window.clearTimeout(exitCloseTimerRef.current);
    };
  }, []);

  backHandlerRef.current = () => {
    if (exitConfirmOpen) closeExitConfirm();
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
    else openExitConfirm();
    return true;
  };

  useEffect(() => registerBackHandler(() => backHandlerRef.current(), 50), []);

  const cycleSpeed = () => {
    const nextSpeed: GameSpeed = state.speed === 1 ? 2 : state.speed === 2 ? 4 : 1;
    engine.setSpeed(nextSpeed);
    audioManager.playSfx("speed", nextSpeed === 1 ? 0 : nextSpeed === 2 ? 1 : 2);
    refresh((value) => value + 1);
  };

  const toggleFitMode = () => {
    const next: MapFitMode = mapFitMode === "cover" ? "contain" : "cover";
    setMapFitMode(next);
    notify(next === "contain" ? "已切换：校园全景" : "已切换：竖屏近景", "info");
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
    ? task.kind === "empty"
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
      : task.phase === "moving"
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

  const tutorialSteps: TutorialTourStep[] = [
    {
      eyebrow: "玩法速览",
      title: "认识小蓝调度员",
      description: "你将担任校园共享单车调度员，在早中晚潮汐客流中保持各站点借车顺畅、还车不堵。",
      highlights: [
        { label: "潮汐客流", text: "上课宿舍涌向教学区，饭点与放学向食堂和宿舍回流。" },
        { label: "借还危机", text: "无车可借会引发久等投诉，车位满员会堵住学生还车。" },
        { label: "五星目标", text: "守住资金、投诉与合规三条底线，平稳运营至收班结算。" },
      ],
      placement: "center",
    },
    {
      eyebrow: "核心玩法",
      title: "调度三步循环",
      description: "平峰提前预置车辆，高峰精准补位救急，灵活配合拖车与维修工稳住校园路网。",
      highlights: [
        { label: "看需求色", text: "站点按实时客流动态变色：绿平稳、黄偏紧、红告急。" },
        { label: "拖车调运", text: "将闲置站单车成批运往高需求站，单趟可调 0–20 辆。" },
        { label: "工人维保", text: "派维修工驻站补电并疏通还车故障，及时化解拥堵。" },
      ],
      detail: "接下来快速认识各项界面控件，完成后即可开始你的第一天值班。",
      placement: "center",
    },
    {
      eyebrow: "界面指引",
      title: "校园地图",
      description: "单指拖动平移，双指或右侧按钮缩放；点击任意站点可查看实时库存与需求。",
      detail: "站点颜色按当前客流需求动态变化：绿色平稳、黄色偏紧、红色急需补车或清车。",
      placement: "center",
      target: () => mapStageRef.current?.querySelector("canvas") ?? null,
    },
    {
      eyebrow: "界面指引",
      title: "时段与任务",
      description: "左上角显示校园时间、当前客流阶段与班次进度，点击可展开任务目标。",
      detail: "结算分数由资金 40%、投诉 35% 和合规 25% 组成，最高五星。",
      placement: "bottom",
      target: () => objectiveButtonRef.current,
    },
    {
      eyebrow: "界面指引",
      title: "运营指标",
      description: "顶部中间实时展示运营资金、万能圈投诉值与校方合规分。",
      detail: "投诉持续超限 20 分钟才会触发整改结束，提前预调即可稳定局势。",
      placement: "bottom",
      target: () => statusDockRef.current,
    },
    {
      eyebrow: "界面指引",
      title: "暂停与倍速",
      description: "右上角可随时暂停、切换 1×/2×/4× 倍速或打开设置。",
      detail: "善用平峰期倍速预置车辆，高峰期可暂停从容思考调度路线。",
      placement: "bottom",
      target: () => topControlsRef.current,
    },
    {
      eyebrow: "界面指引",
      title: "反馈与情报",
      description: "右侧工具栏可随时展开同学反馈、客流情报、调度日志与全景切换。",
      detail: "学生等车满 8 分钟会取消等待，记得留意高需求站点的实时动态。",
      placement: "auto",
      target: () => voiceDockRef.current,
    },
    {
      eyebrow: "界面指引",
      title: "拖车调度",
      description: "点击底部拖车入口，调节托运数量并点击地图目标站完成跨站调运。",
      detail: "支持一键预设 0–20 辆，面板内直接显示所在站可用库存。",
      placement: "top",
      target: () => truckButtonRef.current,
    },
    {
      eyebrow: "界面指引",
      title: "维修工人",
      description: "底部右侧可派遣维修工人驻站补电并疏通还车积压，点击下方即可正式值班。",
      detail: "工人驻站占 1 个车位；站点满位时需先由拖车移走车辆。",
      placement: "top",
      target: () => workerButtonRef.current,
    },
  ];

  const finishTutorial = () => {
    setShowTutorial(false);
    engine.setPaused(false);
    audioManager.playSfx("task");
    refresh((value) => value + 1);
  };

  const anyBottomControlOpen =
    truckPanelOpen || workerPanelOpen || (isPortrait && Boolean(selectedStation));
  const anyTopInfoOpen = missionOpen || tutorialOpen || logsOpen || voiceOpen;
  const anyOverlayOpen = anyBottomControlOpen || anyTopInfoOpen;

  // 顶部居中统一快讯：优先展示新同学反馈，其次展示最新调度动态（绝不再出现在左下角）
  const activeBannerNotice =
    !anyTopInfoOpen && dispatchMode === "idle" && !maintenanceTarget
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

  const setUnitQuantity = (next: number) => {
    if (!selectedUnit) return;
    const clamped = Math.max(0, Math.min(MAX_TRANSFER_QUANTITY, Math.round(next)));
    setTransferQuantities((current) => ({ ...current, [selectedUnit.id]: clamped }));
  };

  const actualLoadCount = Math.min(transferQuantity, truckStationState?.availableBikes ?? transferQuantity);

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
          dispatchSourceId={dispatchMode === "pickTarget" ? dispatchSourceId : null}
          previewPath={null}
          showGrid={showGrid}
          showRoutes={showRoutes}
          theme={theme}
          fitMode={mapFitMode}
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
                className={styles.roundBtn}
                onClick={openExitConfirm}
                aria-label="退出关卡"
                title="退出关卡"
              >
                <Icon name="exit" size={18} />
              </button>

              <button
                ref={objectiveButtonRef}
                type="button"
                data-sfx="task"
                className={`${styles.clockPill} ${missionOpen ? styles.clockPillOpen : ""} ${missionComplete ? styles.clockPillDone : ""}`}
                onClick={() => {
                  const next = !missionOpen;
                  closeTopPopovers();
                  setMissionOpen(next);
                }}
              >
                <span className={styles.clockTop}>
                  <Icon name={missionComplete ? "check" : "clock"} size={13} />
                  <strong>{formatGameTime(state.gameMinute)}</strong>
                  <em className={styles.phaseTag}>{currentWindow?.label ?? "收尾"}</em>
                </span>
                <span className={styles.clockMeta}>
                  <span className={styles.stageSub}>
                    {missionComplete
                      ? "关卡完成"
                      : levelNumber > 0
                        ? `第${levelNumber}关 · ${level.name}`
                        : level.name}
                  </span>
                </span>
                <span className={styles.shiftBar} aria-hidden="true">
                  <i style={{ width: `${shiftProgress.toFixed(1)}%` }} />
                </span>
              </button>
            </div>

            <div className={styles.hudRight} ref={topControlsRef}>
              <button
                type="button"
                data-sfx="none"
                className={`${styles.roundBtn} ${state.paused ? styles.roundBtnActive : ""}`}
                onClick={() => {
                  engine.togglePause();
                  audioManager.playSfx(engine.getState().paused ? "toggleOff" : "toggleOn");
                  refresh((value) => value + 1);
                }}
                aria-label={state.paused ? "继续游戏" : "暂停游戏"}
                title={state.paused ? "继续游戏" : "暂停游戏"}
              >
                <Icon name={state.paused ? "play" : "pause"} size={16} />
              </button>

              <button
                key={`speed-${state.speed}`}
                type="button"
                data-sfx="none"
                className={`${styles.speedBtn} ${state.speed === 4 ? styles.speed4 : state.speed === 2 ? styles.speed2 : ""}`}
                onClick={cycleSpeed}
                aria-label={`当前速度 ${state.speed} 倍，点击切换`}
                title="切换速度 1× / 2× / 4×"
              >
                {state.speed}×
              </button>

              <button
                type="button"
                data-sfx="none"
                className={styles.roundBtn}
                onClick={openSettings}
                aria-label="打开设置"
                title="设置"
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

          {/* 顶部居中统一轻量新消息提示（反馈与调度动态合流，不再出现在左下角） */}
          {activeBannerNotice && (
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
          )}
        </aside>

        {/* ===== 顶部锚定：精简关卡任务弹层 ===== */}
        {missionOpen && (
          <section className={styles.missionPopover} role="dialog" aria-label="关卡任务">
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
                          <time>{formatGameTime(voice.minute)}</time>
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
          <section className={styles.railPopover} role="dialog" aria-label="地图情报">
            <header className={styles.popHead}>
              <div className={styles.popTitleInline}>
                <strong>客流情报</strong>
                <span className={styles.popChip}>{currentWindow?.label ?? "平峰"} · {baseRate.toFixed(1)}/分</span>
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
                      setTutorialOpen(false);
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
                        <span><strong>{log.title}</strong><time>{formatGameTime(log.minute)}</time></span>
                        <p>{log.detail}</p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ===== 选点引导横幅 ===== */}
        {(dispatchMode !== "idle" || maintenanceTarget) && (
          <div className={styles.selectionBanner}>
            <span className={styles.selectionDot} />
            <div className={styles.selectionCopy}>
              <strong>
                {maintenanceTarget
                  ? "选择维修站点"
                  : dispatchMode === "pickSource"
                    ? "选择装车起点"
                    : dispatchMode === "pickTarget"
                      ? `点击终点站 · 托运 ${transferQuantity} 辆`
                      : "点击空车目的地"}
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

        {/* ===== Toast ===== */}
        {toast && (
          <div className={`${styles.toast} ${styles[`toast_${toast.tone}`]}`}>
            <Icon name={toast.tone === "error" ? "alert" : toast.tone === "success" ? "check" : "spark"} size={14} />
            <span>{toast.text}</span>
          </div>
        )}

        {/* ===== 超精简站点浮条（仅 ~96px 高度） ===== */}
        {selectedStation && selectedConfig && (
          <section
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
              <span className={selectedStation.lowBatteryBikes > 0 ? styles.statWarn : ""}>
                低电 <b>{selectedStation.lowBatteryBikes}</b>
              </span>
              <span className={selectedStation.blockedReturning > 0 ? styles.statHot : ""}>
                受阻 <b>{Math.round(selectedStation.blockedReturning)}</b>
              </span>
              <span>
                借<b>{Math.round(selectedOrigin * 100)}%</b>·还<b>{Math.round(selectedDest * 100)}%</b>
              </span>
              <span>工 <b>{selectedStation.assignedWorkers}</b></span>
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
              {selectedUnitsHere.length === 0 ? (
                <button type="button" className={`${styles.miniBtnPrimary} ${styles.btnMain}`} onClick={beginEmptyMoveToStation}>
                  <Icon name="truck" size={14} />
                  空车来此
                </button>
              ) : (
                <button
                  type="button"
                  className={`${styles.miniBtnPrimary} ${styles.btnMain}`}
                  onClick={() => {
                    setSelectedUnitId(selectedUnitsHere[0]!.id);
                    setSelectedStationId(null);
                    setTruckPanelOpen(true);
                  }}
                >
                  <Icon name="truck" size={14} />
                  调本站拖车({selectedUnitsHere.length})
                </button>
              )}

              {hasIdleWorkerElsewhere && (
                <button
                  type="button"
                  className={
                    selectedStation.lowBatteryBikes + selectedStation.blockedReturning > 0
                      ? styles.miniBtnTint
                      : styles.miniBtnWhite
                  }
                  onClick={() => dispatchWorkerDirectly(selectedConfig.id)}
                >
                  <Icon name="wrench" size={13} />
                  派工人
                </button>
              )}
            </div>
          </section>
        )}

        {/* ===== 超精简拖车控制条（仅 ~108px 高度） ===== */}
        {truckPanelOpen && (
          <section className={styles.compactControlCard} role="dialog" aria-label="拖车调度面板">
            <header className={styles.controlBarHead}>
              <div className={styles.unitPills} aria-label="拖车列表">
                {state.units.map((unit, index) => (
                  <button
                    type="button"
                    key={unit.id}
                    className={unit.id === selectedUnitId ? styles.unitPillActive : styles.unitPill}
                    onClick={() => setSelectedUnitId(unit.id)}
                  >
                    <i className={unit.status === "idle" ? styles.dotIdle : styles.dotBusy} />
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <b>{state.level.stations.find((station) => station.id === unit.stationId)?.shortName ?? "在途"}</b>
                  </button>
                ))}
              </div>
              {!task && truckStationState ? (
                <span className={styles.stockChip} title="拖车所在站可用单车">
                  存{truckStationState.availableBikes}
                </span>
              ) : null}
              <button
                type="button"
                data-sfx="none"
                className={styles.closeMini}
                onClick={() => setTruckPanelOpen(false)}
                aria-label="关闭拖车面板"
              >
                <Icon name="close" size={13} />
              </button>
            </header>

            {!task ? (
              <>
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
                    max={MAX_TRANSFER_QUANTITY}
                    step="1"
                    value={transferQuantity}
                    aria-label="拖车托运数量"
                    className={styles.loadSlider}
                    style={{ "--load-percent": `${(transferQuantity / MAX_TRANSFER_QUANTITY) * 100}%` } as CSSProperties}
                    onChange={(event) => setUnitQuantity(Number(event.target.value))}
                  />
                  <button
                    type="button"
                    className={styles.stepMiniBtn}
                    onClick={() => setUnitQuantity(Math.ceil((transferQuantity + 1) / 5) * 5)}
                    disabled={transferQuantity >= MAX_TRANSFER_QUANTITY}
                    aria-label="增加托运数量"
                  >
                    +
                  </button>
                  <strong className={styles.loadQtyBadge} title={truckStationState && transferQuantity > truckStationState.availableBikes ? `实装 ${actualLoadCount} 辆` : undefined}>
                    {transferQuantity}辆
                  </strong>
                </div>

                <div className={styles.quickPresets} aria-label="快捷托运数量">
                  {TRANSFER_PRESETS.map((qty) => (
                    <button
                      type="button"
                      key={qty}
                      className={transferQuantity === qty ? styles.presetActive : styles.presetChip}
                      onClick={() => setUnitQuantity(qty)}
                    >
                      {qty === 0 ? "空车" : qty === MAX_TRANSFER_QUANTITY ? `满${qty}` : `${qty}辆`}
                    </button>
                  ))}
                </div>

                <div className={styles.compactActions}>
                  <button
                    type="button"
                    className={`${styles.miniBtnPrimary} ${styles.btnMain}`}
                    onClick={beginTransferFromTruck}
                    disabled={selectedUnit?.status !== "idle" || transferQuantity <= 0}
                  >
                    <Icon name="truck" size={14} />
                    调运{truckStationState && transferQuantity > truckStationState.availableBikes ? ` ${actualLoadCount}/${transferQuantity}辆` : ` ${transferQuantity}辆`}
                  </button>
                  <button
                    type="button"
                    className={styles.miniBtnWhite}
                    onClick={beginEmptyMove}
                    disabled={selectedUnit?.status !== "idle"}
                  >
                    <Icon name="route" size={13} />
                    空车
                  </button>
                </div>
              </>
            ) : (
              <div className={styles.compactTaskBox}>
                <div className={styles.compactTaskRow}>
                  <strong>
                    {state.level.stations.find((station) => station.id === task.sourceId)?.shortName}
                    <Icon name="arrow" size={12} />
                    {state.level.stations.find((station) => station.id === task.targetId)?.shortName}
                  </strong>
                  <span>
                    {taskPhaseLabel}·{task.kind === "transfer" ? `${task.loadedCount || task.requestedCount}辆` : "空驶"}·{Math.max(1, Math.ceil(task.phaseMinutesRemaining))}分
                  </span>
                  {task.phase === "loading" && (
                    <button
                      type="button"
                      className={styles.cancelTaskLink}
                      onClick={() => {
                        const result = engine.cancelTruckTask(selectedUnit?.id);
                        notify(result.message, result.ok ? "info" : "error");
                        refresh((value) => value + 1);
                      }}
                    >
                      取消
                    </button>
                  )}
                </div>
                <div className={styles.taskBar}><i style={{ width: `${taskProgress}%` }} /></div>
              </div>
            )}
          </section>
        )}

        {/* ===== 超精简维修工人控制条（仅 ~76px 高度） ===== */}
        {workerPanelOpen && (
          <section className={styles.compactControlCard} role="dialog" aria-label="维修工人面板">
            <header className={styles.controlBarHead}>
              <div className={styles.unitPills} aria-label="维修工人列表">
                {state.workers.map((worker, index) => (
                  <button
                    type="button"
                    key={worker.id}
                    className={worker.id === selectedWorkerId ? styles.unitPillActive : styles.unitPill}
                    onClick={() => setSelectedWorkerId(worker.id)}
                  >
                    <i className={worker.status === "idle" ? styles.dotIdle : styles.dotBusy} />
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <b>
                      {worker.task
                        ? "在途"
                        : state.level.stations.find((station) => station.id === worker.stationId)?.shortName ?? "待命"}
                    </b>
                  </button>
                ))}
              </div>
              {!workerTask && workerStationState ? (
                <span className={styles.stockChip} title="所在站低电量与受阻还车">
                  电{workerStationState.lowBatteryBikes}/阻{Math.round(workerStationState.blockedReturning)}
                </span>
              ) : null}
              <button
                type="button"
                data-sfx="none"
                className={styles.closeMini}
                onClick={() => setWorkerPanelOpen(false)}
                aria-label="关闭工人面板"
              >
                <Icon name="close" size={13} />
              </button>
            </header>

            {workerTask ? (
              <div className={styles.compactTaskBox}>
                <div className={styles.compactTaskRow}>
                  <strong>
                    {state.level.stations.find((station) => station.id === workerTask.sourceId)?.shortName}
                    <Icon name="arrow" size={12} />
                    {state.level.stations.find((station) => station.id === workerTask.targetId)?.shortName}
                  </strong>
                  <span>
                    {workerTask.phase === "moving" ? "前往中" : "维护中"}·{Math.max(1, Math.ceil(workerTask.phaseMinutesRemaining))}分
                  </span>
                </div>
                <div className={styles.taskBar}><i style={{ width: `${workerTaskProgress}%` }} /></div>
              </div>
            ) : (
              <div className={styles.compactActions}>
                <button
                  type="button"
                  className={styles.miniBtnPrimary}
                  onClick={beginWorkerMaintenance}
                  disabled={selectedWorker?.status !== "idle"}
                >
                  <Icon name="route" size={14} />
                  选站维护
                </button>
                {urgentMaintenanceStation?.cfg && (
                  <button
                    type="button"
                    className={styles.miniBtnTint}
                    disabled={selectedWorker?.status !== "idle"}
                    onClick={() => dispatchWorkerDirectly(urgentMaintenanceStation.st.id)}
                  >
                    <Icon name="wrench" size={13} />
                    速派→{urgentMaintenanceStation.cfg.shortName}
                  </button>
                )}
              </div>
            )}
          </section>
        )}
      </main>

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
      </footer>

      {/* ===== 暂停遮罩与大号居中面板（置于全屏顶层，轻虚化含底栏在内的整个画面） ===== */}
      {state.paused && !showTutorial && !settingsOpen && !exitConfirmOpen && state.status === "playing" && !anyOverlayOpen && (
        <div
          className={styles.pauseBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) {
              engine.setPaused(false);
              audioManager.playSfx("toggleOn");
              refresh((value) => value + 1);
            }
          }}
        >
          <section className={styles.pauseCard} role="dialog" aria-label="游戏已暂停">
            <span className={styles.pauseBadgeIcon}>
              <Icon name="pause" size={24} />
            </span>
            <h2>游戏已暂停</h2>
            <p>
              {levelNumber > 0 ? `第 ${levelNumber} 关 · ${level.name}` : level.name}
              {" · "}
              {formatGameTime(state.gameMinute)}
            </p>
            <button
              type="button"
              data-sfx="none"
              className={`mg-btn mg-btn--block ${styles.pauseResumeBtn}`}
              onClick={() => {
                engine.setPaused(false);
                audioManager.playSfx("toggleOn");
                refresh((value) => value + 1);
              }}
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
                重开本局
              </button>
              <button
                type="button"
                data-sfx="none"
                className="mg-btn mg-btn--white mg-btn--sm"
                onClick={openExitConfirm}
              >
                <Icon name="exit" size={14} />
                退出关卡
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
        onResetFreshPlay={handleResetFreshPlay}
        onImportLevel={(raw) => {
          const customLevel = parseLevelConfig(raw);
          onLoadLevel(customLevel);
          setDebugOpen(false);
        }}
      />

      {exitConfirmOpen && (
        <div
          className={`${styles.exitBackdrop} ${exitConfirmClosing ? styles.exitBackdropClosing : ""}`}
          onPointerDown={(event) => event.target === event.currentTarget && closeExitConfirm()}
        >
          <section
            className={`${styles.exitDialog} ${exitConfirmClosing ? styles.exitDialogClosing : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label="退出确认"
          >
            <span className={styles.exitIcon}><Icon name="alert" size={22} /></span>
            <h2>暂时离开本局？</h2>
            <p>当前运营进度已自动保存，稍后可随时继续调度。</p>
            <div className={styles.exitActions}>
              <button type="button" data-sfx="none" className="mg-btn" onClick={closeExitConfirm}>
                继续调度
              </button>
              <button type="button" data-sfx="modalClose" className="mg-btn mg-btn--white" onClick={exitRun}>
                退出返回
              </button>
            </div>
          </section>
        </div>
      )}

      {showTutorial && (
        <TutorialOverlay
          steps={tutorialSteps}
          currentStep={tutorialStep}
          onStepChange={setTutorialStep}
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
          onNext={onNextLevel}
          hasNext={hasNextLevel}
        />
      )}
    </div>
  );
}
