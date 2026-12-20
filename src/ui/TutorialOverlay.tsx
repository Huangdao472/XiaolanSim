import { useEffect, useState } from "react";
import { audioManager } from "../audio/audioManager";
import { Icon } from "./Icons";
import styles from "./TutorialOverlay.module.css";

export interface TutorialTourStep {
  eyebrow?: string;
  title: string;
  description?: string;
  highlights?: Array<{ label: string; text: string }>;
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
  const popoverWidth = Math.min(368, viewportWidth - 28);
  const resolvedPlacement =
    !targetRect
      ? "center"
      : step.placement === "auto"
        ? targetRect.height > viewportHeight * 0.5
          ? "center"
          : targetRect.top + targetRect.height + 270 < viewportHeight
            ? "bottom"
            : "top"
        : step.placement ?? "auto";
  const below = resolvedPlacement === "bottom";
  const centered = resolvedPlacement === "center";
  const popoverTop = targetRect && !centered
    ? below
      ? Math.max(60, Math.min(viewportHeight - 270, targetRect.top + targetRect.height + 16))
      : undefined
    : undefined;
  const popoverBottom =
    targetRect && resolvedPlacement === "top"
      ? Math.max(16, Math.min(viewportHeight - 280, viewportHeight - targetRect.top + 16))
      : undefined;
  const popoverLeft = targetRect && !centered
    ? Math.max(14, Math.min(viewportWidth - popoverWidth - 14, targetRect.left + targetRect.width / 2 - popoverWidth / 2))
    : (viewportWidth - popoverWidth) / 2;
  const arrowLeft = targetRect
    ? Math.max(20, Math.min(popoverWidth - 20, targetRect.left + targetRect.width / 2 - popoverLeft))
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
      ) : (
        <div className={styles.plainBackdrop} />
      )}

      <section
        className={`${styles.popover} ${centered ? styles.center : below ? styles.below : styles.above}`}
        style={
          centered
            ? { width: popoverWidth }
            : {
                left: popoverLeft,
                top: popoverTop,
                bottom: popoverBottom,
                width: popoverWidth,
              }
        }
      >
        {!centered ? <span className={styles.arrow} style={{ left: arrowLeft - 9 }} /> : null}

        <div className={styles.coachHead}>
          <span className={styles.coachOrb}><Icon name="bike" size={18} /></span>
          <div className={styles.coachTitleWrap}>
            <small>{step.eyebrow ?? "调度新手指引"} · {currentStep + 1}/{steps.length}</small>
            <h2>{step.title}</h2>
          </div>
          <button
            type="button"
            className={styles.skipBtn}
            onClick={() => {
              audioManager.playSfx("select");
              onSkip();
            }}
          >
            跳过教学
          </button>
        </div>

        {step.description ? <p>{step.description}</p> : null}
        {step.highlights && step.highlights.length > 0 ? (
          <ul className={styles.highlights}>
            {step.highlights.map((item) => (
              <li key={item.label}>
                <span className={styles.highlightBadge}>{item.label}</span>
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {step.detail ? <div className={styles.detail}>{step.detail}</div> : null}

        <div className={styles.dots} aria-hidden="true">
          {steps.map((item, idx) => (
            <i key={item.title} className={idx === currentStep ? styles.dotActive : idx < currentStep ? styles.dotDone : ""} />
          ))}
        </div>

        <footer>
          <button
            type="button"
            className="mg-btn mg-btn--white mg-btn--sm"
            disabled={currentStep === 0}
            onClick={() => onStepChange(Math.max(0, currentStep - 1))}
          >
            上一步
          </button>
          <button
            type="button"
            className="mg-btn mg-btn--sm"
            onClick={() => {
              audioManager.playSfx(currentStep === steps.length - 1 ? "task" : "select");
              if (currentStep === steps.length - 1) onFinish();
              else onStepChange(currentStep + 1);
            }}
          >
            {currentStep === steps.length - 1 ? "开始运营" : "下一步"}
            <Icon name={currentStep === steps.length - 1 ? "play" : "arrow"} size={16} />
          </button>
        </footer>
      </section>
    </div>
  );
}
