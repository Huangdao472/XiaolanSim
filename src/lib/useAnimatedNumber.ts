import { useEffect, useRef, useState } from "react";

/** Smoothly eases numeric HUD counters without external animation libraries. */
export function useAnimatedNumber(target: number, durationMs = 260, initialValue?: number) {
  const [displayed, setDisplayed] = useState(initialValue ?? target);
  const currentRef = useRef(initialValue ?? target);

  useEffect(() => {
    if (typeof window === "undefined" || typeof requestAnimationFrame === "undefined") {
      currentRef.current = target;
      setDisplayed(target);
      return;
    }
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (reduced || durationMs <= 0 || Math.abs(target - currentRef.current) < 0.05) {
      currentRef.current = target;
      setDisplayed(target);
      return;
    }

    const from = currentRef.current;
    const delta = target - from;
    const startedAt = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      const next = from + delta * eased;
      currentRef.current = next;
      setDisplayed(next);
      if (progress < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplayed(target);
      }
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, durationMs]);

  return displayed;
}
