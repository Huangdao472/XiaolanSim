import { useEffect, useState } from "react";
import { audioManager } from "../audio/audioManager";
import { Icon } from "./Icons";
import styles from "./TutorialOverlay.module.css";

export interface TutorialTourStep {
  title: string;
  description?: string;
  detail?: string;
  placement?: "auto" | "top" | "bottom" | "center";
  target?: () => HTMLElement | null;
}

interface TutorialOverlayProps {
  steps: TutorialTourStep[];
  currentStep: number;
  onStepChange: (step: number) => void;
  onFinish: () => void;
  onSkip: () => void;
}

interface TargetRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function TutorialOverlay({
  steps,
  currentStep,
  onStepChange,
  onFinish,
  onSkip,
}: TutorialOverlayProps) {
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const step = steps[currentStep];

  useEffect(() => {
    const update = () => {
      const target = step?.target?.();
      if (!target) {
        setTargetRect(null);
        return;
      }
      const rect = target.getBoundingClientRect();
      setTargetRect({
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [step]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onSkip();
      } else if (event.key === "ArrowRight" || event.key === "Enter") {
        event.preventDefault();
        if (currentStep >= steps.length - 1) onFinish();
        else onStepChange(currentStep + 1);
      } else if (event.key === "ArrowLeft" && currentStep > 0) {
        event.preventDefault();
        onStepChange(currentStep - 1);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [currentStep, onFinish, onSkip, onStepChange, steps.length]);

  if (!step) return null;

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;
  const popoverWidth = Math.min(390, viewportWidth - 28);
  const resolvedPlacement =
    !targetRect
      ? "center"
      : step.placement === "auto"
        ? targetRect.height > viewportHeight * 0.5
          ? "center"
          : targetRect.top + targetRect.height + 290 < viewportHeight
            ? "bottom"
            : "top"
        : step.placement ?? "auto";
  const below = resolvedPlacement === "bottom";
  const centered = resolvedPlacement === "center";
  const popoverTop = targetRect && !centered
    ? below
      ? Math.min(viewportHeight - 250, targetRect.top + targetRect.height + 18)
      : undefined
    : viewportHeight / 2 - 130;
  const popoverBottom =
    targetRect && resolvedPlacement === "top"
      ? Math.max(16, viewportHeight - targetRect.top + 18)
      : undefined;
  const popoverLeft = targetRect
    ? Math.max(14, Math.min(viewportWidth - popoverWidth - 14, targetRect.left + targetRect.width / 2 - popoverWidth / 2))
    : viewportWidth / 2 - popoverWidth / 2;
  const arrowLeft = targetRect
    ? Math.max(18, Math.min(popoverWidth - 18, targetRect.left + targetRect.width / 2 - popoverLeft))
    : popoverWidth / 2;

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="新手教学">
      {targetRect ? (
        <div
          className={styles.spotlight}
          style={{
            left: Math.max(4, targetRect.left - 7),
            top: Math.max(4, targetRect.top - 7),
            width: Math.max(20, targetRect.width + 14),
            height: Math.max(20, targetRect.height + 14),
          }}
        />
      ) : <div className={styles.plainBackdrop} />}

      <header className={styles.topBar}>
        <button
          type="button"
          onClick={() => {
            audioManager.playSfx("select");
            onSkip();
          }}
        >
          跳过教学
        </button>
      </header>

      <section
        className={`${styles.popover} ${centered ? styles.center : below ? styles.below : styles.above}`}
        style={{
          left: popoverLeft,
          top: popoverTop,
          bottom: popoverBottom,
          width: popoverWidth,
        }}
      >
        {!centered ? <span className={styles.arrow} style={{ left: arrowLeft - 9 }} /> : null}
        <small>功能说明 {currentStep + 1}</small>
        <h2>{step.title}</h2>
        {step.description ? <p>{step.description}</p> : null}
        {step.detail ? <div className={styles.detail}>{step.detail}</div> : null}
        <div className={styles.progress}>
          <div><i style={{ width: `${((currentStep + 1) / steps.length) * 100}%` }} /></div>
          <span>{currentStep + 1} / {steps.length}</span>
        </div>
        <footer>
          <button
            type="button"
            className={styles.back}
            disabled={currentStep === 0}
            onClick={() => onStepChange(Math.max(0, currentStep - 1))}
          >
            上一步
          </button>
          <button
            type="button"
            className={styles.next}
            onClick={() => {
              audioManager.playSfx(currentStep === steps.length - 1 ? "task" : "select");
              if (currentStep === steps.length - 1) onFinish();
              else onStepChange(currentStep + 1);
            }}
          >
            {currentStep === steps.length - 1 ? "开始运营" : "下一步"}
            <Icon name={currentStep === steps.length - 1 ? "play" : "arrow"} size={18} />
          </button>
        </footer>
      </section>
    </div>
  );
}
