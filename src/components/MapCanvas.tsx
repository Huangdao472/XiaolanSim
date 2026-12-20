import { useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { MapRenderer } from "../render/MapRenderer";
import type { MapFitMode, MapTheme } from "../render/MapRenderer";
import type { GameEngine } from "../sim/GameEngine";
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
  });
  const dragRef = useRef({
    active: false,
    moved: false,
    x: 0,
    y: 0,
  });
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

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const position = pointerPosition(event);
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
      }
    }
    dragRef.current = {
      active: true,
      moved: false,
      x: position.x,
      y: position.y,
    };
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
      const dx = position.x - dragRef.current.x;
      const dy = position.y - dragRef.current.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) dragRef.current.moved = true;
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
    pointersRef.current.delete(event.pointerId);
    if (renderer && !dragRef.current.moved && !suppressClickRef.current) {
      const station = renderer.hitTest(position.x, position.y, engine.getState());
      if (station) onSelectStation(station.id);
      else onBackgroundClick?.();
    }
    if (pointersRef.current.size === 1) {
      const remaining = [...pointersRef.current.values()][0];
      if (remaining) {
        dragRef.current = {
          active: true,
          moved: false,
          x: remaining.x,
          y: remaining.y,
        };
      }
      pinchRef.current = null;
    } else {
      dragRef.current.active = false;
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
          pointersRef.current.clear();
          pinchRef.current = null;
          suppressClickRef.current = false;
          dragRef.current.active = false;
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
