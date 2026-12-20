import { useEffect, useRef } from "react";
import { MapRenderer, type MapTheme } from "../render/MapRenderer";
import { GameEngine } from "../sim/GameEngine";
import type { LevelConfig } from "../types/game";
import styles from "./LiveMenuBackdrop.module.css";

interface LiveMenuBackdropProps {
  level: LevelConfig;
  theme: MapTheme;
  blurred?: boolean;
}

function createShowcaseLevel(level: LevelConfig): LevelConfig {
  const clone = structuredClone(level);
  clone.complaintFailure = 1_000_000;
  clone.startingFunds = 1_000_000;
  clone.bankruptcyLine = -1_000_000;
  clone.endMinute = Math.max(clone.endMinute, 1440);
  if (clone.demandWindows.length === 0) {
    clone.demandWindows = [
      {
        id: "showcase",
        label: "校园巡游",
        startMinute: clone.startMinute,
        endMinute: clone.endMinute,
        baseRate: 3.4,
      },
    ];
  } else {
    clone.demandWindows = clone.demandWindows.map((window) => ({
      ...window,
      baseRate: Math.max(2.6, Math.min(4.4, window.baseRate * 1.2)),
    }));
  }
  return clone;
}

export function LiveMenuBackdrop({ level, theme, blurred = false }: LiveMenuBackdropProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerOffsetRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || typeof canvas.getContext !== "function") return;

    let renderer: MapRenderer;
    try {
      renderer = new MapRenderer(canvas);
    } catch {
      return;
    }

    const showcaseLevel = createShowcaseLevel(level);
    const engine = new GameEngine(showcaseLevel, 2026);
    engine.setSpeed(1);
    engine.setPaused(false);

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const operationalIds = showcaseLevel.stations
      .filter((station) => !station.isIntersection)
      .map((station) => station.id);

    let patrolIndex = 2;
    const dispatchScenicPatrol = () => {
      if (operationalIds.length < 2) return;
      const idleTruck = engine.getState().units.find((unit) => unit.status === "idle");
      if (!idleTruck) return;
      for (let attempt = 0; attempt < operationalIds.length; attempt += 1) {
        patrolIndex = (patrolIndex + 3) % operationalIds.length;
        const targetId = operationalIds[patrolIndex];
        if (!targetId || targetId === idleTruck.stationId) continue;
        const source = engine.getStation(idleTruck.stationId);
        const result =
          source && source.availableBikes >= 8
            ? engine.issueTruckDispatch(idleTruck.stationId, targetId, 6, idleTruck.id)
            : engine.issueEmptyMove(targetId, idleTruck.id);
        if (result.ok) break;
      }
    };

    // Pre-warm campus traffic & launch autonomous truck patrols so frame 1 is immediately lively.
    engine.advanceGameMinutes(6);
    dispatchScenicPatrol();
    engine.advanceGameMinutes(1.5);
    dispatchScenicPatrol();

    let lastCameraX = 0;
    let lastCameraY = 0;
    let isPortraitView = false;

    const drawShowcaseFrame = (timeSeconds: number) => {
      renderer.draw(
        engine.getState(),
        {
          selectedStationId: null,
          selectedUnitId: null,
          hoveredStationId: null,
          previewPath: null,
          dispatchSourceId: null,
          showGrid: false,
          showRoutes: false,
          timeSeconds,
          staticAtmosphere: true,
        },
        engine.getRenderMinute(),
        theme,
      );
    };

    const applyShowcaseCamera = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(1, rect.width);
      const height = Math.max(1, rect.height);
      renderer.resize(width, height, Math.min(window.devicePixelRatio || 1, 2));
      isPortraitView = height > width * 1.05;

      // Ensure view bounds are computed for this level before setting zoom & downward stagger.
      drawShowcaseFrame(0);

      renderer.setFitMode("contain");
      renderer.resetView();
      renderer.snapView();

      if (isPortraitView) {
        // Miniature diorama scale on portrait: smaller than gameplay zoom so it feels like a lively backdrop.
        renderer.zoomAt(width * 0.5, height * 0.5, 1.48);
      } else {
        // Pull back slightly on desktop so the entire campus sits gracefully as a subtle miniature backdrop.
        renderer.zoomAt(width * 0.5, height * 0.5, 0.94);
      }
      renderer.snapView();

      // Stagger the live automated campus downward so it shines cleanly below the elevated title
      // in the open middle-lower window above the bottom dock.
      const verticalStagger = isPortraitView ? height * 0.08 : height * 0.075;
      renderer.panBy(0, verticalStagger);
      lastCameraX = 0;
      lastCameraY = 0;
    };

    applyShowcaseCamera();

    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(applyShowcaseCamera);
    resizeObserver?.observe(container);
    window.addEventListener("resize", applyShowcaseCamera);

    const handlePointerMove = (event: PointerEvent) => {
      const nx = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      pointerOffsetRef.current = { x: -nx * 16, y: -ny * 10 };
    };
    if (!reducedMotion) {
      window.addEventListener("pointermove", handlePointerMove, { passive: true });
    }

    let frame = 0;
    let lastTime = performance.now();
    let lastPatrolMinute = engine.getState().gameMinute;

    const drawFrame = (now: number) => {
      const elapsed = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (!reducedMotion) {
        engine.advanceReal(elapsed * 0.92);
        const state = engine.getState();

        // Loop showcase cleanly if it ever approaches closing time.
        if (state.gameMinute >= state.level.endMinute - 10) {
          state.gameMinute = state.level.startMinute + 30;
          lastPatrolMinute = state.gameMinute;
        }

        // Keep flatbed trucks autonomously patrolling the live campus background.
        if (
          operationalIds.length >= 2 &&
          state.gameMinute - lastPatrolMinute >= 7
        ) {
          lastPatrolMinute = state.gameMinute;
          dispatchScenicPatrol();
        }

        const t = now / 1000;
        const panRangeX = isPortraitView ? 46 : 20;
        const panRangeY = isPortraitView ? 10 : 8;
        const desiredX = Math.sin(t * 0.13) * panRangeX + pointerOffsetRef.current.x;
        const desiredY = Math.cos(t * 0.11) * panRangeY + pointerOffsetRef.current.y;
        const dx = (desiredX - lastCameraX) * 0.05;
        const dy = (desiredY - lastCameraY) * 0.05;
        lastCameraX += dx;
        lastCameraY += dy;
        renderer.panBy(dx, dy);
      }

      drawShowcaseFrame(now / 1000);

      if (!reducedMotion) {
        frame = requestAnimationFrame(drawFrame);
      }
    };

    frame = requestAnimationFrame(drawFrame);

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", applyShowcaseCamera);
      window.removeEventListener("pointermove", handlePointerMove);
    };
  }, [level, theme]);

  return (
    <div
      ref={containerRef}
      className={`${styles.backdrop} ${blurred ? styles.blurred : ""}`}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className={styles.canvas} />
      <div className={styles.gridOverlay} />
      <div className={styles.vignette} />
    </div>
  );
}
