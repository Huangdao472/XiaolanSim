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
        baseRate: 2.8,
      },
    ];
  } else {
    clone.demandWindows = clone.demandWindows.map((window) => ({
      ...window,
      baseRate: Math.max(1.8, Math.min(3.6, window.baseRate)),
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
    // Pre-warm a few minutes so campus bikes are already cruising on first frame.
    engine.advanceGameMinutes(4);

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const operationalIds = showcaseLevel.stations
      .filter((station) => !station.isIntersection)
      .map((station) => station.id);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      renderer.resize(
        Math.max(1, rect.width),
        Math.max(1, rect.height),
        Math.min(window.devicePixelRatio || 1, 2),
      );
    };
    resize();

    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    resizeObserver?.observe(container);
    window.addEventListener("resize", resize);

    const handlePointerMove = (event: PointerEvent) => {
      const nx = (event.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      const ny = (event.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
      pointerOffsetRef.current = { x: -nx * 18, y: -ny * 12 };
    };
    if (!reducedMotion) {
      window.addEventListener("pointermove", handlePointerMove, { passive: true });
    }

    let frame = 0;
    let lastTime = performance.now();
    let lastPatrolMinute = engine.getState().gameMinute;
    let lastCameraX = 0;
    let lastCameraY = 0;
    let patrolIndex = 0;

    // Slight scenic zoom-in so the campus fills the background dramatically.
    renderer.zoomAt(container.clientWidth * 0.58, container.clientHeight * 0.5, 1.16);

    const drawFrame = (now: number) => {
      const elapsed = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;

      if (!reducedMotion) {
        engine.advanceReal(elapsed * 0.85);
        const state = engine.getState();

        // Loop showcase cleanly if it ever approaches closing time.
        if (state.gameMinute >= state.level.endMinute - 10) {
          state.gameMinute = state.level.startMinute + 30;
        }

        // Send scenic autonomous truck patrols so flatbed trucks roam the live background.
        if (
          operationalIds.length >= 2 &&
          state.gameMinute - lastPatrolMinute >= 12
        ) {
          lastPatrolMinute = state.gameMinute;
          const idleTruck = state.units.find((unit) => unit.status === "idle");
          if (idleTruck) {
            patrolIndex = (patrolIndex + 1) % operationalIds.length;
            const targetId = operationalIds[patrolIndex];
            if (targetId && targetId !== idleTruck.stationId) {
              const source = engine.getStation(idleTruck.stationId);
              if (source && source.availableBikes >= 8) {
                engine.issueTruckDispatch(idleTruck.stationId, targetId, 6, idleTruck.id);
              } else {
                engine.issueEmptyMove(targetId, idleTruck.id);
              }
            }
          }
        }

        const t = now / 1000;
        const desiredX = Math.sin(t * 0.14) * 22 + pointerOffsetRef.current.x;
        const desiredY = Math.cos(t * 0.11) * 14 + pointerOffsetRef.current.y;
        const dx = (desiredX - lastCameraX) * 0.06;
        const dy = (desiredY - lastCameraY) * 0.06;
        lastCameraX += dx;
        lastCameraY += dy;
        renderer.panBy(dx, dy);
      }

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
          timeSeconds: now / 1000,
          staticAtmosphere: true,
        },
        engine.getRenderMinute(),
        theme,
      );

      if (!reducedMotion) {
        frame = requestAnimationFrame(drawFrame);
      }
    };

    frame = requestAnimationFrame(drawFrame);

    return () => {
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", resize);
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
