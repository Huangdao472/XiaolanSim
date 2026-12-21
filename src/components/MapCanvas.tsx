import { useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { MapRenderer } from "../render/MapRenderer";
import type { DragDispatchPreview, MapFitMode, MapTheme, TutorialCanvasGuide } from "../render/MapRenderer";
import { recommendTransferCount, stationBikeLimit, stationOccupancy, type GameEngine } from "../sim/GameEngine";
import type { Point } from "../types/game";
import styles from "./MapCanvas.module.css";

interface MapCanvasProps {
  engine: GameEngine;
  selectedStationId: string | null;
  selectedUnitId?: string | null;
  dispatchSourceId: string | null;
  previewPath: Point[] | null;
  showGrid: boolean;
  showRoutes: boolean;
  theme: MapTheme;
  onSelectStation: (stationId: string) => void;
  onRendererReady?: (renderer: MapRenderer) => void;
  onBackgroundClick?: () => void;
  onZoomChange?: (zoom: number) => void;
  fitMode?: MapFitMode;
  dragDispatchEnabled?: boolean;
  onDragDispatch?: (sourceId: string, targetId: string) => void;
  tutorialGuide?: TutorialCanvasGuide | null;
}

export function MapCanvas({
  engine,
  selectedStationId,
  selectedUnitId = null,
  dispatchSourceId,
  previewPath,
  showGrid,
  showRoutes,
  theme,
  onSelectStation,
  onRendererReady,
  onBackgroundClick,
  onZoomChange,
  fitMode = "contain",
  dragDispatchEnabled = false,
  onDragDispatch,
  tutorialGuide = null,
}: MapCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<MapRenderer | null>(null);
  const optionsRef = useRef({
    selectedStationId,
    selectedUnitId,
    dispatchSourceId,
    previewPath,
    showGrid,
    showRoutes,
    tutorialGuide,
  });
  const dragRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    x: 0,
    y: 0,
    pointerType: "mouse",
    downStationId: null as string | null,
    dispatchArmed: false,
    dispatchActive: false,
  });
  const dragDispatchRef = useRef<DragDispatchPreview | null>(null);
  const holdTimerRef = useRef<number | null>(null);
  const dragEnabledRef = useRef(dragDispatchEnabled);
  dragEnabledRef.current = dragDispatchEnabled;
  const onDragDispatchRef = useRef(onDragDispatch);
  onDragDispatchRef.current = onDragDispatch;
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{
    distance: number;
    centerX: number;
    centerY: number;
  } | null>(null);
  const suppressClickRef = useRef(false);
  const hoveredRef = useRef<string | null>(null);
  const fitModeRef = useRef<MapFitMode>(fitMode);
  fitModeRef.current = fitMode;

  optionsRef.current = {
    selectedStationId,
    selectedUnitId,
    dispatchSourceId,
    previewPath,
    showGrid,
    showRoutes,
    tutorialGuide,
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const renderer = new MapRenderer(canvas);
    renderer.setFitMode(fitModeRef.current);
    rendererRef.current = renderer;
    onRendererReady?.(renderer);

    const resize = () => {
      const rect = container.getBoundingClientRect();
      renderer.resize(rect.width, rect.height, Math.min(window.devicePixelRatio || 1, 2));
    };
    resize();
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    resizeObserver?.observe(container);
    window.addEventListener("resize", resize);

    let frame = 0;
    let lastTime = performance.now();
    const render = (now: number) => {
      const elapsed = Math.min(0.1, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;
      engine.advanceReal(elapsed);
      renderer.draw(
        engine.getState(),
        {
          ...optionsRef.current,
          hoveredStationId: hoveredRef.current,
          dragDispatch: dragDispatchRef.current,
          timeSeconds: now / 1000,
        },
        engine.getRenderMinute(),
        theme,
      );
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      renderer.zoomAt(
        event.clientX - rect.left,
        event.clientY - rect.top,
        event.deltaY > 0 ? 0.92 : 1.08,
      );
      onZoomChange?.(renderer.getZoom());
    };
    canvas.addEventListener("wheel", handleWheel, { passive: false });

    return () => {
      clearHoldTimer();
      cancelAnimationFrame(frame);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("wheel", handleWheel);
      rendererRef.current = null;
    };
  }, [engine, onZoomChange, onRendererReady, theme]);

  useEffect(() => {
    rendererRef.current?.setFitMode(fitMode);
  }, [fitMode]);

  const pointerPosition = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  };

  const buildDragPreview = (sourceId: string, screen: Point, targetId: string | null): DragDispatchPreview => {
    const state = engine.getState();
    const srcCfg = engine.getConfig(sourceId);
    const tgtCfg = targetId ? engine.getConfig(targetId) : null;
    const srcStation = engine.getStation(sourceId);
    const tgtStation = targetId ? engine.getStation(targetId) : null;
    const hasIdleTruck = state.units.some((u) => u.status === "idle" && !u.task);

    if (!targetId || targetId === sourceId || !tgtCfg || !tgtStation) {
      return {
        sourceId,
        currentScreen: screen,
        targetId: null,
        count: 0,
        statusText: "拖向目标站发车",
        valid: false,
      };
    }
    if (!hasIdleTruck) {
      return {
        sourceId,
        currentScreen: screen,
        targetId,
        count: 0,
        statusText: "暂无空闲拖车",
        valid: false,
      };
    }
    if (!srcStation || srcStation.availableBikes <= 0) {
      return {
        sourceId,
        currentScreen: screen,
        targetId,
        count: 0,
        statusText: `${srcCfg?.shortName ?? "起点"}暂无可用车`,
        valid: false,
      };
    }
    const freeSlots = Math.max(0, stationBikeLimit(state.level, targetId) - stationOccupancy(tgtStation));
    if (freeSlots <= 0) {
      return {
        sourceId,
        currentScreen: screen,
        targetId,
        count: 0,
        statusText: `${tgtCfg.shortName}车位已满`,
        valid: false,
      };
    }
    const count = recommendTransferCount(engine, sourceId, targetId);
    return {
      sourceId,
      currentScreen: screen,
      targetId,
      count,
      statusText: `${srcCfg?.shortName ?? "起点"} → ${tgtCfg.shortName} ${count} 辆`,
      valid: count > 0,
    };
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const position = pointerPosition(event);
    clearHoldTimer();
    dragDispatchRef.current = null;
    pointersRef.current.set(event.pointerId, position);
    if (pointersRef.current.size === 2) {
      const [first, second] = [...pointersRef.current.values()];
      if (first && second) {
        pinchRef.current = {
          distance: Math.hypot(second.x - first.x, second.y - first.y),
          centerX: (first.x + second.x) / 2,
          centerY: (first.y + second.y) / 2,
        };
        suppressClickRef.current = true;
        dragRef.current.active = false;
        dragRef.current.dispatchActive = false;
        dragRef.current.dispatchArmed = false;
      }
    }
    const renderer = rendererRef.current;
    const hitStation =
      pointersRef.current.size === 1 && dragEnabledRef.current && renderer
        ? renderer.hitTest(position.x, position.y, engine.getState())
        : null;
    const pType = event.pointerType || "mouse";
    const isDirectPointer = pType === "mouse" || pType === "pen";
    const canDragImmediately = Boolean(hitStation && isDirectPointer);
    dragRef.current = {
      active: true,
      moved: false,
      startX: position.x,
      startY: position.y,
      x: position.x,
      y: position.y,
      pointerType: pType,
      downStationId: hitStation?.id ?? null,
      dispatchArmed: canDragImmediately,
      dispatchActive: false,
    };
    if (hitStation && !isDirectPointer) {
      // 触屏端短按站点 165ms 激活拖拽派车，快速单指滑动依旧顺畅平移地图
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        if (!dragRef.current.active || dragRef.current.moved || dragRef.current.downStationId !== hitStation.id) {
          return;
        }
        dragRef.current.dispatchArmed = true;
        dragRef.current.dispatchActive = true;
        dragDispatchRef.current = buildDragPreview(hitStation.id, { x: dragRef.current.x, y: dragRef.current.y }, null);
      }, 165);
    }
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const position = pointerPosition(event);
    if (pointersRef.current.has(event.pointerId)) {
      pointersRef.current.set(event.pointerId, position);
    }
    const renderer = rendererRef.current;
    if (!renderer) return;

    if (pointersRef.current.size >= 2 && pinchRef.current) {
      clearHoldTimer();
      dragDispatchRef.current = null;
      const [first, second] = [...pointersRef.current.values()];
      if (!first || !second) return;
      const distance = Math.max(1, Math.hypot(second.x - first.x, second.y - first.y));
      const centerX = (first.x + second.x) / 2;
      const centerY = (first.y + second.y) / 2;
      renderer.zoomAt(centerX, centerY, distance / Math.max(1, pinchRef.current.distance));
      renderer.panBy(
        centerX - pinchRef.current.centerX,
        centerY - pinchRef.current.centerY,
      );
      pinchRef.current = { distance, centerX, centerY };
      onZoomChange?.(renderer.getZoom());
      return;
    }

    if (dragRef.current.active) {
      const totalDist = Math.hypot(
        position.x - dragRef.current.startX,
        position.y - dragRef.current.startY,
      );
      if (dragRef.current.dispatchArmed && dragRef.current.downStationId) {
        if (!dragRef.current.dispatchActive) {
          if (totalDist < 6) {
            return;
          }
          dragRef.current.dispatchActive = true;
          dragRef.current.moved = true;
        }
        const hitTarget = renderer.hitTest(position.x, position.y, engine.getState());
        const targetId = hitTarget && hitTarget.id !== dragRef.current.downStationId ? hitTarget.id : null;
        dragDispatchRef.current = buildDragPreview(dragRef.current.downStationId, position, targetId);
        dragRef.current.x = position.x;
        dragRef.current.y = position.y;
        event.currentTarget.style.cursor = targetId ? "pointer" : "crosshair";
        return;
      }

      const dragThreshold = dragRef.current.pointerType === "mouse" ? 6 : 10;
      if (!dragRef.current.moved) {
        if (totalDist < dragThreshold) {
          return;
        }
        clearHoldTimer();
        dragRef.current.moved = true;
        dragRef.current.dispatchArmed = false;
        renderer.panBy(
          position.x - dragRef.current.startX,
          position.y - dragRef.current.startY,
        );
        dragRef.current.x = position.x;
        dragRef.current.y = position.y;
        event.currentTarget.style.cursor = "grabbing";
        return;
      }
      const dx = position.x - dragRef.current.x;
      const dy = position.y - dragRef.current.y;
      renderer.panBy(dx, dy);
      dragRef.current.x = position.x;
      dragRef.current.y = position.y;
      event.currentTarget.style.cursor = "grabbing";
      return;
    }
    const station = renderer.hitTest(position.x, position.y, engine.getState());
    hoveredRef.current = station?.id ?? null;
    event.currentTarget.style.cursor = station ? "pointer" : "grab";
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const position = pointerPosition(event);
    const renderer = rendererRef.current;
    clearHoldTimer();
    pointersRef.current.delete(event.pointerId);

    if (dragRef.current.dispatchActive && dragRef.current.downStationId) {
      const preview = dragDispatchRef.current;
      dragDispatchRef.current = null;
      const sourceId = dragRef.current.downStationId;
      dragRef.current.dispatchActive = false;
      dragRef.current.dispatchArmed = false;
      dragRef.current.active = false;
      if (preview?.targetId && preview.targetId !== sourceId) {
        onDragDispatchRef.current?.(sourceId, preview.targetId);
      }
      event.currentTarget.style.cursor = "grab";
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
      return;
    }
    dragDispatchRef.current = null;

    if (renderer && !dragRef.current.moved && !suppressClickRef.current) {
      const state = engine.getState();
      const station =
        renderer.hitTest(position.x, position.y, state) ??
        renderer.hitTest(dragRef.current.startX, dragRef.current.startY, state);
      if (station) onSelectStation(station.id);
      else onBackgroundClick?.();
    }
    if (pointersRef.current.size === 1) {
      const remaining = [...pointersRef.current.values()][0];
      if (remaining) {
        dragRef.current = {
          active: true,
          moved: false,
          startX: remaining.x,
          startY: remaining.y,
          x: remaining.x,
          y: remaining.y,
          pointerType: event.pointerType || "touch",
          downStationId: null,
          dispatchArmed: false,
          dispatchActive: false,
        };
      }
      pinchRef.current = null;
    } else {
      dragRef.current.active = false;
      dragRef.current.dispatchActive = false;
      dragRef.current.dispatchArmed = false;
      pinchRef.current = null;
      suppressClickRef.current = false;
    }
    event.currentTarget.style.cursor = "grab";
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const resetView = () => {
    rendererRef.current?.resetView();
    onZoomChange?.(1);
  };

  const zoom = (factor: number) => {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !renderer) return;
    renderer.zoomAt(canvas.clientWidth / 2, canvas.clientHeight / 2, factor);
    onZoomChange?.(renderer.getZoom());
  };

  return (
    <div className={styles.container} ref={containerRef}>
      <canvas
        ref={canvasRef}
        className={styles.canvas}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          clearHoldTimer();
          dragDispatchRef.current = null;
          pointersRef.current.clear();
          pinchRef.current = null;
          suppressClickRef.current = false;
          dragRef.current.active = false;
          dragRef.current.dispatchActive = false;
          dragRef.current.dispatchArmed = false;
        }}
        onPointerLeave={() => {
          hoveredRef.current = null;
        }}
        onDoubleClick={resetView}
        aria-label="校园调度地图。可拖动平移，滚轮缩放，点击站点查看详情。"
      />

      <div className={styles.mapControls}>
        <button type="button" onClick={() => zoom(1.15)} aria-label="放大地图">
          +
        </button>
        <button type="button" onClick={() => zoom(0.87)} aria-label="缩小地图">
          −
        </button>
        <button type="button" onClick={resetView} aria-label="重置地图视图" className={styles.reset}>
          ⌂
        </button>
      </div>

    </div>
  );
}
