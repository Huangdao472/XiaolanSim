import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { audioManager } from "../audio/audioManager";
import { MapCanvas } from "../components/MapCanvas";
import { parseLevelConfig } from "../content/loadLevel";
import { clearRunSnapshot, loadRunSnapshot, saveRunSnapshot } from "../content/runSave";
import { formatGameTime } from "../lib/format";
import { registerBackHandler, subscribeAppActive } from "../lib/nativeBridge";
import { useAnimatedNumber } from "../lib/useAnimatedNumber";
import type { MapRenderer, MapTheme } from "../render/MapRenderer";
import { GameEngine, MAX_TRANSFER_QUANTITY, stationBikeLimit } from "../sim/GameEngine";
import type { GameSpeed, LevelConfig } from "../types/game";
import { DebugDrawer } from "./DebugDrawer";
import { Icon } from "./Icons";
import { ReportModal } from "./ReportModal";
import { SettingsModal } from "./SettingsModal";
import { TutorialOverlay, type TutorialTourStep } from "./TutorialOverlay";
import { stationGlyph, stationGlyphIcons, supplyColor } from "./stationVisuals";
import styles from "./GameScreen.module.css";

interface GameScreenProps {
  level: LevelConfig;
  levelNumber: number;
  theme: MapTheme;
  debugEnabled: boolean;
  loading: boolean;
  musicEnabled: boolean;
  soundEnabled: boolean;
  onThemeChange: (theme: MapTheme) => void;
  onMusicChange: (enabled: boolean) => void;
  onSoundChange: (enabled: boolean) => void;
  onDebugChange: (enabled: boolean) => void;
  onExit: () => void;
  onRestart: () => void;
  onLoadLevel: (level: LevelConfig) => void;
  onLevelComplete: (stars: number, score: number) => void;
  onNextLevel: () => void;
  onUnlockAll: () => void;
  hasNextLevel: boolean;
}

type DispatchMode =
  | "idle"
  | "pickSource"
  | "pickTarget"
  | "moveTarget";

export function GameScreen({
  level,
  levelNumber,
  theme,
  debugEnabled,
  loading,
  musicEnabled,
  soundEnabled,
  onThemeChange,
  onMusicChange,
  onSoundChange,
  onDebugChange,
  onExit,
  onRestart,
  onLoadLevel,
  onLevelComplete,
  onNextLevel,
  onUnlockAll,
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
  const [truckPanelAnchor, setTruckPanelAnchor] = useState({ left: 16, bottom: 96 });
  const [workerPanelAnchor, setWorkerPanelAnchor] = useState({ left: 16, bottom: 96 });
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
  const statusDockRef = useRef<HTMLElement | null>(null);
  const objectiveButtonRef = useRef<HTMLButtonElement | null>(null);
  const topControlsRef = useRef<HTMLDivElement | null>(null);
  const voiceDockRef = useRef<HTMLDivElement | null>(null);
  const truckButtonRef = useRef<HTMLButtonElement | null>(null);
  const workerButtonRef = useRef<HTMLButtonElement | null>(null);
  const completedRef = useRef(false);
  const saveEnabledRef = useRef(true);
  const settingsPausedGameRef = useRef(false);
  const backgroundPausedRef = useRef(false);
  const backHandlerRef = useRef<() => boolean>(() => false);

  const state = engine.getState();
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
  const workerStation = state.level.stations.find(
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
  const handleRendererReady = useCallback((renderer: MapRenderer) => {
    mapRendererRef.current = renderer;
  }, []);
  const stationPoint =
    selectedStationId && mapRendererRef.current
      ? mapRendererRef.current.getStationScreenPosition(selectedStationId, state)
      : null;
  const mapViewport = mapRendererRef.current?.getViewportSize();
  const mapWidth = mapViewport?.width ?? 320;
  const stationCardWidth = mapWidth < 520
    ? Math.min(248, Math.max(216, mapWidth - 16))
    : Math.min(300, Math.max(240, mapWidth - 22));
  const stationCardLeft = stationPoint
    ? Math.min(
        Math.max(stationPoint.x, stationCardWidth / 2 + 8),
        (mapViewport?.width ?? stationPoint.x) - stationCardWidth / 2 - 8,
      )
    : 0;
  const stationCardBelow = Boolean(stationPoint && stationPoint.y < 275);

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
      setTutorialOpen(false);
      setLatestLogVisible(true);
      if (logPreviewTimerRef.current !== null) {
        window.clearTimeout(logPreviewTimerRef.current);
      }
      logPreviewTimerRef.current = window.setTimeout(() => {
        setLatestLogVisible(false);
        logPreviewTimerRef.current = null;
      }, 5200);
    }
  }, [latestLog, logsOpen]);

  useEffect(() => {
    if (!voiceToastVisible) return;
    const timer = window.setTimeout(() => setVoiceToastVisible(false), 6000);
    return () => window.clearTimeout(timer);
  }, [voiceToastVisible, latestVoice]);

  const alignTruckPanel = () => {
    const button = truckButtonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const panelWidth = window.innerWidth <= 760
      ? Math.min(300, window.innerWidth - 64)
      : Math.min(370, window.innerWidth - 16);
    setTruckPanelAnchor({
      left: Math.max(8, Math.min(rect.right - panelWidth, window.innerWidth - panelWidth - 8)),
      bottom: Math.max(8, window.innerHeight - rect.top + 8),
    });
  };

  const alignWorkerPanel = () => {
    const button = workerButtonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const panelWidth = window.innerWidth <= 760
      ? Math.min(310, window.innerWidth - 64)
      : Math.min(400, window.innerWidth - 16);
    setWorkerPanelAnchor({
      left: Math.max(8, Math.min(rect.right - panelWidth, window.innerWidth - panelWidth - 8)),
      bottom: Math.max(8, window.innerHeight - rect.top + 8),
    });
  };

  useEffect(() => {
    if (!truckPanelOpen) return;
    const frame = requestAnimationFrame(alignTruckPanel);
    window.addEventListener("resize", alignTruckPanel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", alignTruckPanel);
    };
  }, [truckPanelOpen]);

  useEffect(() => {
    if (!workerPanelOpen) return;
    const frame = requestAnimationFrame(alignWorkerPanel);
    window.addEventListener("resize", alignWorkerPanel);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", alignWorkerPanel);
    };
  }, [workerPanelOpen]);

  useEffect(() => {
    return () => {
      if (voiceCloseTimerRef.current !== null) {
        window.clearTimeout(voiceCloseTimerRef.current);
      }
      if (logPreviewTimerRef.current !== null) {
        window.clearTimeout(logPreviewTimerRef.current);
      }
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
        if (exitConfirmOpen) setExitConfirmOpen(false);
        else if (settingsOpen) closeSettings();
        else if (debugOpen) setDebugOpen(false);
        else if (logsOpen) setLogsOpen(false);
        else if (latestLogVisible) setLatestLogVisible(false);
        else if (voiceOpen) closeVoices();
        else if (voiceToastVisible) setVoiceToastVisible(false);
        else if (tutorialOpen) setTutorialOpen(false);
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
    dispatchMode,
    showTutorial,
  ]);

  const notify = (text: string, tone: "info" | "error" | "success" = "info") => {
    setToast({ text, tone });
    audioManager.playSfx(tone === "error" ? "error" : tone === "success" ? "task" : "select");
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
    setSelectedStationId(null);
    setTruckPanelOpen(false);
    setWorkerPanelOpen(false);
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
    }, 180);
  };

  const dismissPanels = () => {
    setMissionOpen(false);
    setTutorialOpen(false);
    setLogsOpen(false);
    setTruckPanelOpen(false);
    setWorkerPanelOpen(false);
    setLatestLogVisible(false);
    setSelectedStationId(null);
    setVoiceToastVisible(false);
    if (voiceOpen) closeVoices();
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
    setTruckPanelOpen(true);
    setWorkerPanelOpen(false);
    setDispatchMode("moveTarget");
    setDispatchSourceId(selectedUnit.stationId);
    notify("空车前往：请选择目标站点");
  };

  const beginTransferFromTruck = () => {
    if (!selectedUnit) return;
    if (selectedUnit.status !== "idle") {
      notify("该拖车正在执行任务", "error");
      return;
    }
    setSelectedStationId(null);
    setTruckPanelOpen(true);
    setWorkerPanelOpen(false);
    setDispatchSourceId(selectedUnit.stationId);
    setDispatchMode("pickTarget");
    notify("装车起点已选，请选择目标站");
  };

  const beginWorkerMaintenance = () => {
    if (!selectedWorker || state.status !== "playing") return;
    if (selectedWorker.status !== "idle") {
      notify("维修工人正在执行其他任务", "error");
      return;
    }
    setSelectedStationId(null);
    setWorkerPanelOpen(true);
    setTruckPanelOpen(false);
    setMaintenanceTarget(true);
    notify("请选择工人需要前往的维修站点");
  };

  const beginEmptyMoveToStation = () => {
    if (!selectedStationId || !selectedUnit) return;
    if (selectedUnit.stationId === selectedStationId) {
      notify("货车已经在该站点", "error");
      return;
    }
    const result = engine.issueEmptyMove(selectedStationId, selectedUnit.id);
    notify(result.message, result.ok ? "success" : "error");
    resetSelection();
    setSelectedStationId(null);
    setTruckPanelOpen(true);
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
        const result = engine.issueWorkerTask(
          selectedWorker.id,
          stationId,
        );
        notify(result.message, result.ok ? "success" : "error");
        if (result.ok) {
          resetSelection();
          setSelectedStationId(null);
          setWorkerPanelOpen(true);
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
        setTruckPanelOpen(true);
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
        setTruckPanelOpen(true);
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
    }, 200);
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
        ? "正在装车"
        : task.phase === "moving"
          ? "载车前往"
          : "正在卸车"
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
  const currentWindow = engine.getCurrentWindow();
  const demandWeights = engine.getDemandWeights();
  const stationIntel = state.level.stations
    .filter((station) => !station.isIntersection)
    .map((config) => {
      const station = state.stations.find((item) => item.id === config.id);
      return {
        config,
        waiting: station?.waitingStudents ?? 0,
        available: station?.availableBikes ?? 0,
        demand: demandWeights.destinationWeights[config.id] ?? 0,
        origin: demandWeights.originWeights[config.id] ?? 0,
      };
    })
    .sort((a, b) => b.demand + b.waiting * 0.03 - (a.demand + a.waiting * 0.03));
  const selectedSupply = selectedStation && selectedConfig
    ? supplyColor(
        selectedStation.availableBikes,
        stationBikeLimit(state.level, selectedConfig.id),
      )
    : null;
  const tutorialSteps: TutorialTourStep[] = [
    {
      title: "校园地图",
      description: "点击站点查看库存；拖动平移，滚轮或双指缩放。",
      detail: "站点外圈表示车辆供应压力，红色表示需要尽快补充或疏导。",
      placement: "center",
      target: () => mapStageRef.current?.querySelector("canvas") ?? null,
    },
    {
      title: "关卡任务",
      description: "点击顶部任务查看目标。第一关 08:30 结算。",
      detail: "结算分数由资金 40%、投诉 35% 和合规 25% 组成，最高五星。",
      placement: "bottom",
      target: () => objectiveButtonRef.current,
    },
    {
      title: "消息与反馈",
      description: "点击顶部消息，查看学生反馈与还车告警。",
      detail: "学生等待满 8 分钟会取消等待；投诉值随当前拥堵动态升降。",
      placement: "bottom",
      target: () => voiceDockRef.current,
    },
    {
      title: "运营状态",
      description: "底部显示当前时段、时间、资金、投诉和合规值。投诉持续超限 20 分钟才会结束运营。",
      detail: "资金、库存和投诉数字会随客流与调运实时变化。",
      placement: "top",
      target: () => statusDockRef.current,
    },
    {
      title: "拖车调度",
      description: "选择拖车，执行调运或空车移动；驻站可自动维修。",
      detail: "托运滑杆可选择 0–20 辆；装得越多，装卸和行驶耗时越长。",
      placement: "top",
      target: () => truckButtonRef.current,
    },
    {
      title: "维修工人",
      description: "选择工人和目标站点，自动补电或疏通还车。",
      detail: "工人驻站占 1 个车位；站点满位时无法处理还车，必须先由拖车移走车辆。",
      placement: "top",
      target: () => workerButtonRef.current,
    },
    {
      title: "时间控制",
      description: "使用暂停和倍速按钮控制运营节奏。空格键也可以暂停或继续游戏。",
      detail: "建议提前观察需求，在客流高峰前完成车辆调配。",
      placement: "bottom",
      target: () => topControlsRef.current,
    },
    {
      title: "准备开始",
      placement: "center",
    },
  ];

  const finishTutorial = () => {
    setShowTutorial(false);
    engine.setPaused(false);
    audioManager.playSfx("task");
    refresh((value) => value + 1);
  };

  return (
    <div
      className={`${styles.screen} ${state.paused && !showTutorial ? styles.isPaused : ""}`}
    >
      <main className={styles.mapStage} ref={mapStageRef}>
        <MapCanvas
          engine={engine}
          selectedStationId={selectedStationId}
          selectedUnitId={selectedUnitId}
          dispatchSourceId={dispatchMode === "pickTarget" ? dispatchSourceId : null}
          previewPath={null}
          showGrid={showGrid}
          showRoutes={showRoutes}
          theme={theme}
          onSelectStation={handleSelectStation}
          onRendererReady={handleRendererReady}
          onBackgroundClick={dismissPanels}
        />

        <header className={styles.topHud}>
          <div className={styles.topLeft}>
            <button
              type="button"
              data-sfx="none"
              className={styles.roundButton}
              onClick={openExitConfirm}
              aria-label="退出关卡"
              title="退出"
            >
              <Icon name="exit" size={19} />
            </button>
            <button
              ref={objectiveButtonRef}
              type="button"
              data-sfx="task"
              className={`${styles.objectiveButton} ${missionComplete ? styles.objectiveDone : ""}`}
              onClick={() => setMissionOpen((value) => !value)}
            >
              <Icon name={missionComplete ? "check" : "flag"} size={15} />
              <span>{missionComplete ? "关卡完成" : levelNumber > 0 ? `第 ${levelNumber} 关 · ${level.name}` : level.name}</span>
            </button>
          </div>

          <div
            ref={voiceDockRef}
            className={`${styles.voiceDock} ${voiceToastVisible && latestVoice ? styles.voiceDockExpanded : ""} ${voiceOpen ? styles.voiceDockFeed : ""}`}
          >
            {voiceOpen ? (
              <section className={`${styles.voicePanel} ${voiceClosing ? styles.voicePanelClosing : ""}`}>
                <header>
                  <div><span>STUDENT VOICES</span><strong>同学们说</strong></div>
                </header>
                <div className={styles.voiceList}>
                  {state.voices.length === 0 ? (
                    <p className={styles.emptyVoices}>还没有新的评价</p>
                  ) : (
                    state.voices.map((voice) => (
                      <article key={voice.id} className={styles[voice.mood]}>
                        <span className={styles.voiceEmoji}>{voice.emoji}</span>
                        <div>
                          <p>{voice.text}</p>
                          <small>
                            {state.level.stations.find((station) => station.id === voice.stationId)?.shortName}
                            <time>{formatGameTime(voice.minute)}</time>
                          </small>
                        </div>
                      </article>
                    ))
                  )}
                </div>
              </section>
            ) : (
              <button
                type="button"
                data-sfx="notification"
                className={`${styles.voiceTrigger} ${voiceToastVisible && latestVoice ? styles.voiceTriggerExpanded : ""}`}
                onClick={openVoices}
                aria-label="查看同学评价"
                title="同学评价"
              >
                {voiceToastVisible && latestVoice ? (
                  <>
                    <span className={styles.voiceEmoji}>{latestVoice.emoji}</span>
                    <span className={styles.voicePreviewText}>
                      <small>
                        {state.level.stations.find((station) => station.id === latestVoice.stationId)?.shortName}
                      </small>
                      <strong>{latestVoice.text}</strong>
                    </span>
                  </>
                ) : (
                  <>
                    <Icon name="message" size={19} />
                    {unreadVoices > 0 && (
                      <i className={styles.badge}>{Math.min(9, unreadVoices)}</i>
                    )}
                  </>
                )}
              </button>
            )}
          </div>

          <div className={styles.topControls} ref={topControlsRef}>
            <button
              type="button"
              data-sfx="none"
              className={styles.controlButton}
              onClick={() => {
                engine.togglePause();
                audioManager.playSfx(engine.getState().paused ? "toggleOff" : "toggleOn");
                refresh((value) => value + 1);
              }}
              aria-label={state.paused ? "继续游戏" : "暂停游戏"}
              title={state.paused ? "继续游戏" : "暂停游戏"}
            >
              <Icon name={state.paused ? "play" : "pause"} size={18} />
            </button>
            <button
              type="button"
              data-sfx="none"
              className={`${styles.controlButton} ${styles.speedButton} ${state.speed === 4 ? styles.speedOverdrive : state.speed === 2 ? styles.speedFast : ""}`}
              onClick={cycleSpeed}
              aria-label={`当前速度 ${state.speed} 倍，点击切换`}
              title="点击循环切换 1×、2×、4×"
            >
              {state.speed}×
            </button>
            <button
              type="button"
              className={styles.controlButton}
              onClick={() => {
                setLogsOpen(false);
                setLatestLogVisible(false);
                setTutorialOpen((value) => !value);
              }}
              aria-label="打开地图情报"
              title="地图情报"
            >
              <Icon name="map" size={19} />
            </button>
            <button
              type="button"
              className={styles.controlButton}
              onClick={() => {
                setTutorialOpen(false);
                setLatestLogVisible(false);
                setLogsOpen((value) => !value);
              }}
              aria-label="打开调度记录"
              title="调度记录"
            >
              <Icon name="route" size={18} />
              {state.logs.length > 0 && <i className={styles.badge}>{Math.min(9, state.logs.length)}</i>}
            </button>
            {debugEnabled && (
              <button
                type="button"
                className={`${styles.controlButton} ${styles.mobileOptional}`}
                onClick={() => setDebugOpen(true)}
                aria-label="打开调试工具"
                title="调试工具"
              >
                <Icon name="debug" size={18} />
              </button>
            )}
            <button
              type="button"
              data-sfx="none"
              className={styles.controlButton}
              onClick={openSettings}
              aria-label="打开设置"
              title="设置"
            >
              <Icon name="settings" size={18} />
            </button>
          </div>
        </header>

        {latestLogVisible && latestLog && !logsOpen ? (
          <button
            type="button"
            className={styles.logPreview}
            onClick={() => {
              setTutorialOpen(false);
              setLatestLogVisible(false);
              setLogsOpen(true);
            }}
          >
            <i className={styles[latestLog.tone]} />
            <div>
              <span>
                <strong>{latestLog.title}</strong>
                <time>{formatGameTime(latestLog.minute)}</time>
              </span>
              <p>{latestLog.detail}</p>
            </div>
            <Icon name="chevron" size={19} />
          </button>
        ) : null}

        {missionOpen && (
          <section className={styles.missionPopover}>
            <header>
              <div><span>{levelNumber > 0 ? `LEVEL ${String(levelNumber).padStart(2, "0")}` : "CUSTOM MAP"}</span><strong>{level.tutorial.title}</strong></div>
            </header>
            <p>{level.tutorial.goal}</p>
            <div className={styles.missionSteps}>
              {missionSteps.map((step, index) => (
                <div className={step.done ? styles.missionStepDone : ""} key={step.label}>
                  <span>{step.done ? <Icon name="check" size={12} /> : index + 1}</span>
                  <strong>{step.label}</strong>
                  {step.detail && <small>{step.detail}</small>}
                </div>
              ))}
            </div>
          </section>
        )}

        <section
          className={`${styles.tutorialPopover} ${tutorialOpen ? styles.panelOpen : ""}`}
          aria-hidden={!tutorialOpen}
        >
            <header>
              <div><Icon name="map" size={17} /><strong>地图情报</strong></div>
            </header>
            <div className={styles.demandSummary}>
              <span>{currentWindow?.label ?? "平峰"}</span>
              <strong>客流强度 {currentWindow?.baseRate.toFixed(1) ?? "0.0"}</strong>
            </div>
            <div className={styles.intelList}>
              {stationIntel.map((item) => (
                <div key={item.config.id}>
                  <span className={styles[item.config.kind]} />
                  <div>
                    <strong>{item.config.name}</strong>
                    <small>
                      {item.config.kind === "academy" ? "学院楼" : item.config.kind === "teaching" ? "教学区" : item.config.kind === "dormitory" ? "宿舍区" : item.config.kind === "study" ? "自习区" : "生活区"}
                    </small>
                  </div>
                  <dl>
                    <dt>出发需求</dt><dd>{Math.round(item.origin * 100)}%</dd>
                    <dt>到达需求</dt><dd>{Math.round(item.demand * 100)}%</dd>
                    <dt>当前等待</dt><dd>{item.waiting}</dd>
                  </dl>
                </div>
              ))}
            </div>
            <p className={styles.intelHint}>等待超过 8 分钟的学生会取消等待；投诉值随当前站点压力升降。</p>
            <div className={styles.tutorialLegend}>
              <span><i className={styles.supplyGreen} />车辆充足</span>
              <span><i className={styles.supplyYellow} />供应偏紧</span>
              <span><i className={styles.supplyRed} />需要调运</span>
            </div>
        </section>

        {selectedStation && selectedConfig && (
          <section
            className={styles.stationPopover}
            style={{
              width: stationCardWidth,
              left: stationCardLeft,
              top: stationPoint?.y ?? 90,
              transform: stationCardBelow
                ? "translate(-50%, 42px)"
                : "translate(-50%, calc(-100% - 42px))",
            }}
          >
            <header>
              <span
                className={styles.stationKind}
                style={{ background: selectedSupply?.fill }}
              >
                <Icon name={stationGlyphIcons[stationGlyph(selectedConfig)]} size={21} />
              </span>
              <div><small>
                {selectedConfig.kind === "dormitory"
                  ? "宿舍区"
                  : selectedConfig.kind === "teaching"
                    ? "教学区"
                    : selectedConfig.kind === "academy"
                      ? "学院楼"
                    : selectedConfig.kind === "study"
                      ? "自习区"
                      : "生活区"}
              </small><strong>{selectedConfig.name}</strong></div>
            </header>

            <div className={styles.stationHero}>
              <strong>{selectedStation.availableBikes}</strong>
              <span>可用车辆<small>站点上限 {stationBikeLimit(state.level, selectedConfig.id)}</small></span>
            </div>
            <div className={styles.stationMetrics}>
              <div><small>等待</small><strong>{selectedStation.waitingStudents}</strong></div>
              <div><small>低电量</small><strong>{selectedStation.lowBatteryBikes}</strong></div>
              <div><small>还车受阻</small><strong>{Math.round(selectedStation.blockedReturning)}</strong></div>
            </div>
            <div className={styles.stationState}>
              <i style={{ background: selectedSupply?.fill }} />
              车辆{selectedSupply?.state} · 驻站工人 {selectedStation.assignedWorkers} · 最长等待 {selectedStation.waitPressureMinutes.toFixed(1)} 分钟
            </div>

            {!state.units.some((unit) => unit.stationId === selectedConfig.id) ? (
              <div className={styles.stationActions}>
                <button type="button" className={styles.panelSecondary} onClick={beginEmptyMoveToStation}>
                  <Icon name="truck" size={16} />
                  空车来此
                </button>
              </div>
            ) : (
              <button type="button" className={styles.truckHere} onClick={() => setTruckPanelOpen(true)}>
                <Icon name="truck" size={16} />
                {state.units.filter((unit) => unit.stationId === selectedConfig.id).length} 辆拖车在此
              </button>
            )}
          </section>
        )}

        <aside
          className={`${styles.logDrawer} ${logsOpen ? styles.panelOpen : ""}`}
          aria-hidden={!logsOpen}
        >
            <header>
              <div><span>OPERATIONS</span><strong>调度记录</strong></div>
            </header>
            <div>
              {state.logs.slice(0, 12).map((log) => (
                <article key={log.id}>
                  <i className={styles[log.tone]} />
                  <div>
                    <span><strong>{log.title}</strong><time>{formatGameTime(log.minute)}</time></span>
                    <p>{log.detail}</p>
                  </div>
                </article>
              ))}
            </div>
        </aside>

        {(dispatchMode !== "idle" || maintenanceTarget) && (
          <div className={styles.selectionBanner}>
            <span />
            <div>
              <strong>
                {maintenanceTarget
                  ? "选择维修站点"
                  : dispatchMode === "pickSource"
                  ? "选择装车起点"
                  : dispatchMode === "pickTarget"
                    ? "选择调运终点"
                    : "选择空车目的地"}
              </strong>
              <small>
                {maintenanceTarget
                  ? "目标站将占用 1 个工人车位"
                  : dispatchMode === "pickSource"
                  ? `点击 ${truckStation?.shortName ?? "货车所在站"}`
                  : "点击地图上的目标站点"}
              </small>
            </div>
            <button type="button" onClick={cancelDispatch}>取消</button>
          </div>
        )}

        {toast && (
          <div className={`${styles.toast} ${styles[`toast${toast.tone}`]}`}>
            <Icon name={toast.tone === "error" ? "alert" : toast.tone === "success" ? "check" : "spark"} size={16} />
            {toast.text}
          </div>
        )}
      </main>

      <footer
        className={`${styles.statusDock} ${complaintTone === "danger" ? styles.statusDockDanger : ""}`}
        ref={statusDockRef}
      >
        <div className={styles.shiftProgressBar} aria-hidden="true">
          <i style={{ width: `${shiftProgress.toFixed(1)}%` }} />
        </div>
        <div className={styles.phaseBlock}>
          <small>当前阶段</small>
          <strong>{engine.getCurrentWindow()?.label ?? "收尾"}</strong>
        </div>
        <div className={styles.timeBlock}>
          <small>时间</small>
          <strong>{formatGameTime(state.gameMinute)}</strong>
        </div>
        <div className={styles.statusStats}>
          <span title="运营资金"><Icon name="coin" size={22} />{Math.round(animatedFunds).toLocaleString("zh-CN")}</span>
          <span
            title={`万能圈吐槽（上限 ${complaintLimit}%）`}
            className={
              complaintTone === "danger"
                ? styles.statDanger
                : complaintTone === "warning"
                  ? styles.statWarning
                  : undefined
            }
          >
            <Icon name="alert" size={22} />
            {Math.round(animatedComplaint)}%
            {state.complaintDangerMinutes > 0 && (
              <em className={styles.dangerCountdown}>{complaintRemainingMinutes}m</em>
            )}
          </span>
          <span title="校方合规"><Icon name="shield" size={22} />{Math.round(animatedCompliance)}</span>
        </div>
        <button
          ref={truckButtonRef}
          type="button"
          className={`${styles.statusTruck} ${truckPanelOpen ? styles.statusTruckActive : ""}`}
          onClick={() => {
            if (!truckPanelOpen) alignTruckPanel();
            setWorkerPanelOpen(false);
            setTruckPanelOpen((value) => !value);
          }}
          aria-label="打开拖车面板"
          aria-pressed={truckPanelOpen}
          title="拖车"
        >
          <Icon name="truck" size={24} />
          <i className={state.units.every((unit) => unit.status === "idle") ? styles.launcherIdle : styles.launcherBusy} />
          <b className={styles.fleetCount}>{state.units.length}</b>
        </button>
        <button
          ref={workerButtonRef}
          type="button"
          className={`${styles.statusWorker} ${workerPanelOpen ? styles.statusWorkerActive : ""}`}
          onClick={() => {
            if (!workerPanelOpen) alignWorkerPanel();
            setTruckPanelOpen(false);
            setWorkerPanelOpen((value) => !value);
          }}
          aria-label="打开维修工人面板"
          aria-pressed={workerPanelOpen}
          title="维修工人"
          disabled={state.workers.length === 0}
        >
          <Icon name="users" size={24} />
          <i className={state.workers.every((worker) => worker.status === "idle") ? styles.launcherIdle : styles.launcherBusy} />
          <b className={styles.fleetCount}>{state.workers.length}</b>
        </button>
      </footer>

      {truckPanelOpen && (
        <section
          className={styles.truckPanel}
          style={{ left: truckPanelAnchor.left, bottom: truckPanelAnchor.bottom }}
        >
          <header>
            <span className={styles.truckPanelIcon}><Icon name="truck" size={24} /></span>
            <div>
              <strong>{selectedUnit?.name ?? "车队"}</strong>
              <small>{truckStation?.shortName ?? "在途"} · {task ? taskPhaseLabel : "空闲待命"}</small>
            </div>
          </header>

          <div className={styles.fleetTabs} aria-label="拖车列表">
            {state.units.map((unit, index) => (
              <button
                type="button"
                key={unit.id}
                className={unit.id === selectedUnitId ? styles.fleetTabActive : ""}
                onClick={() => setSelectedUnitId(unit.id)}
              >
                <span>{String(index + 1).padStart(2, "0")}</span>
                <strong>{state.level.stations.find((station) => station.id === unit.stationId)?.shortName ?? "在途"}</strong>
                <i className={unit.status === "idle" ? styles.launcherIdle : styles.launcherBusy} />
              </button>
            ))}
          </div>

          {!task ? (
            <div className={styles.transferQuantity}>
              <div>
                <span>托运数量</span>
                <strong>{transferQuantity} 辆</strong>
              </div>
              <input
                type="range"
                min="0"
                max={MAX_TRANSFER_QUANTITY}
                step="1"
                value={transferQuantity}
                aria-label="拖车托运数量"
                style={
                  {
                    "--load-percent": `${(transferQuantity / MAX_TRANSFER_QUANTITY) * 100}%`,
                  } as CSSProperties
                }
                onChange={(event) => {
                  if (!selectedUnit) return;
                  const quantity = Math.max(
                    0,
                    Math.min(MAX_TRANSFER_QUANTITY, Number(event.target.value)),
                  );
                  setTransferQuantities((current) => ({
                    ...current,
                    [selectedUnit.id]: quantity,
                  }));
                }}
              />
              <div className={styles.quantityScale}>
                <span>0 · 空车</span>
                <span>{MAX_TRANSFER_QUANTITY} · 满载</span>
              </div>
            </div>
          ) : null}

          {task ? (
            <div className={styles.truckTask}>
              <div>
                <strong>
                  {state.level.stations.find((station) => station.id === task.sourceId)?.shortName}
                  <Icon name="arrow" size={14} />
                  {state.level.stations.find((station) => station.id === task.targetId)?.shortName}
                </strong>
                {task.kind === "transfer" && <span>{task.loadedCount || task.requestedCount} 辆</span>}
              </div>
              <div className={styles.taskTrack}><i style={{ width: `${taskProgress}%` }} /></div>
              {task.phase === "loading" && (
                <button
                  type="button"
                  className={styles.textAction}
                  onClick={() => {
                    const result = engine.cancelTruckTask(selectedUnit?.id);
                    notify(result.message, result.ok ? "info" : "error");
                    refresh((value) => value + 1);
                  }}
                >
                  取消装车
                </button>
              )}
            </div>
          ) : (
            <div className={styles.truckPanelActions}>
              <button
                type="button"
                className={styles.panelSecondary}
                onClick={beginEmptyMove}
                disabled={selectedUnit?.status !== "idle"}
              >
                <Icon name="route" size={16} />
                空车前往
              </button>
              <button
                type="button"
                className={styles.panelPrimary}
                onClick={beginTransferFromTruck}
                disabled={selectedUnit?.status !== "idle" || transferQuantity <= 0}
              >
                <Icon name="truck" size={17} />
                装车调运
              </button>
            </div>
          )}
        </section>
      )}

      {workerPanelOpen && (
        <section
          className={`${styles.truckPanel} ${styles.workerPanel}`}
          style={{ left: workerPanelAnchor.left, bottom: workerPanelAnchor.bottom }}
        >
          <header>
            <span className={`${styles.truckPanelIcon} ${styles.workerPanelIcon}`}>
              <Icon name="users" size={24} />
            </span>
            <div>
              <strong>{selectedWorker?.name ?? "维修组"}</strong>
              <small>
                {workerTask ? "维护任务中" : workerStation?.shortName ?? "待命"}
              </small>
            </div>
          </header>

          <div className={styles.fleetTabs} aria-label="维修工人列表">
            {state.workers.map((worker, index) => (
              <button
                type="button"
                key={worker.id}
                className={worker.id === selectedWorkerId ? styles.fleetTabActive : ""}
                onClick={() => setSelectedWorkerId(worker.id)}
              >
                <span>{String(index + 1).padStart(2, "0")}</span>
                <strong>
                  {worker.task
                    ? "在途"
                    : state.level.stations.find((station) => station.id === worker.stationId)?.shortName ?? "待命"}
                </strong>
                <i className={worker.status === "idle" ? styles.launcherIdle : styles.launcherBusy} />
              </button>
            ))}
          </div>

          {workerTask ? (
            <div className={styles.truckTask}>
              <div>
                <strong>
                  {state.level.stations.find((station) => station.id === workerTask.sourceId)?.shortName}
                  <Icon name="arrow" size={14} />
                  {state.level.stations.find((station) => station.id === workerTask.targetId)?.shortName}
                </strong>
                <span>自动维修</span>
              </div>
              <div className={styles.taskTrack}><i style={{ width: `${workerTaskProgress}%` }} /></div>
              <p className={styles.workerTaskPhase}>
                {workerTask.phase === "moving" ? "正在前往目标站点" : "正在执行现场维护"}
              </p>
            </div>
          ) : (
            <>
              <div className={styles.truckPanelActions}>
                <button
                  type="button"
                  className={styles.panelSecondary}
                  onClick={beginWorkerMaintenance}
                  disabled={selectedWorker?.status !== "idle"}
                >
                  <Icon name="route" size={16} />
                  选择维修站点
                </button>
              </div>
            </>
          )}
        </section>
      )}

      <SettingsModal
        open={settingsOpen}
        theme={theme}
        musicEnabled={musicEnabled}
        soundEnabled={soundEnabled}
        debugEnabled={debugEnabled}
        onThemeChange={onThemeChange}
        onMusicChange={onMusicChange}
        onSoundChange={onSoundChange}
        onDebugChange={onDebugChange}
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
            <h2>退出本局？</h2>
            <p>当前进度已自动保存，可稍后继续</p>
            <div>
              <button type="button" data-sfx="none" onClick={closeExitConfirm}>继续游戏</button>
              <button type="button" data-sfx="modalClose" onClick={exitRun}>退出</button>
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
