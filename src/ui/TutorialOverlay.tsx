import { useEffect, useState } from "react";
import { audioManager } from "../audio/audioManager";
import { Icon } from "./Icons";
import styles from "./TutorialOverlay.module.css";

export type TutorialDemoKind = "tide" | "colors" | "truck" | "worker";

export interface TutorialTourStep {
  eyebrow?: string;
  title: string;
  description?: string;
  highlights?: Array<{ label: string; text: string }>;
  detail?: string;
  demo?: TutorialDemoKind;
  interactive?: boolean;
  actionPrompt?: string;
  completed?: boolean;
  completedHint?: string;
  placement?: "auto" | "top" | "bottom" | "center" | "top-card" | "bottom-card";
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

/** 教学卡内嵌精巧动态演示：用真实小动画把潮汐、需求色、拖车调运与工人维保一眼讲透 */
function TutorialDemo({ kind }: { kind: TutorialDemoKind }) {
  if (kind === "tide") {
    return (
      <div className={styles.demoStage} aria-hidden="true">
        <div className={styles.demoTide}>
          <div className={styles.demoNode}>
            <span className={`${styles.demoDot} ${styles.demoDotAmber}`}>宿舍</span>
            <small>借车高峰</small>
          </div>
          <div className={styles.demoRoad}>
            <i className={styles.demoRiderA} />
            <i className={styles.demoRiderB} />
            <i className={styles.demoRiderC} />
          </div>
          <div className={styles.demoNode}>
            <span className={`${styles.demoDot} ${styles.demoDotRed}`}>教学</span>
            <small>还车堆积</small>
          </div>
        </div>
      </div>
    );
  }

  if (kind === "colors") {
    return (
      <div className={styles.demoStage} aria-hidden="true">
        <div className={styles.demoColors}>
          <div className={styles.demoColorChip}>
            <i className={styles.cGreen} />
            <strong>绿 · 平稳</strong>
            <small>供需充足</small>
          </div>
          <div className={styles.demoColorChip}>
            <i className={styles.cAmber} />
            <strong>黄 · 偏紧</strong>
            <small>准备预调</small>
          </div>
          <div className={styles.demoColorChip}>
            <i className={styles.cRed} />
            <strong>红 · 告急</strong>
            <small>急缺或满位</small>
          </div>
        </div>
      </div>
    );
  }

  if (kind === "truck") {
    return (
      <div className={styles.demoStage} aria-hidden="true">
        <div className={styles.demoTruckFlow}>
          <span className={`${styles.demoMiniTag} ${styles.tagGreen}`}>盈余站</span>
          <div className={styles.demoTruckTrack}>
            <span className={styles.demoTruckRunner}>
              <Icon name="truck" size={14} />
              <em>+15</em>
            </span>
          </div>
          <span className={`${styles.demoMiniTag} ${styles.tagRedPulse}`}>紧缺站</span>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.demoStage} aria-hidden="true">
      <div className={styles.demoWorkerFlow}>
        <span className={styles.demoWorkerRunner}>
          <Icon name="wrench" size={14} />
          <b>维修工</b>
        </span>
        <span className={styles.demoArrowFlow}>→</span>
        <div className={styles.demoRepairPill}>
          <span className={styles.demoFaultBadge}>低电 / 堵车</span>
          <span className={styles.demoFixedBadge}>✓ 恢复顺畅</span>
        </div>
      </div>
    </div>
  );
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
    const timer = window.setTimeout(update, 180);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [step, currentStep]);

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
  const popoverWidth = Math.min(356, viewportWidth - 24);
  const isInteractive = Boolean(step.interactive);
  const isCompleted = Boolean(step.completed);

  const resolvedPlacement =
    step.placement === "top-card" || step.placement === "bottom-card"
      ? step.placement
      : !targetRect
        ? "center"
        : step.placement === "auto"
          ? targetRect.height > viewportHeight * 0.5
            ? "center"
            : targetRect.top + targetRect.height + 270 < viewportHeight
              ? "bottom"
              : "top"
          : step.placement ?? "auto";

  const centered = resolvedPlacement === "center";
  const topCard = resolvedPlacement === "top-card";
  const bottomCard = resolvedPlacement === "bottom-card";
  const below = resolvedPlacement === "bottom";

  const popoverTop =
    topCard
      ? Math.max(92, Math.min(126, viewportHeight * 0.13))
      : targetRect && below
        ? Math.max(60, Math.min(viewportHeight - 280, targetRect.top + targetRect.height + 16))
        : undefined;
  const popoverBottom =
    bottomCard
      ? Math.max(66, Math.min(92, viewportHeight * 0.1))
      : targetRect && resolvedPlacement === "top"
        ? Math.max(16, Math.min(viewportHeight - 280, viewportHeight - targetRect.top + 16))
        : undefined;
  const popoverLeft =
    centered || topCard || bottomCard
      ? (viewportWidth - popoverWidth) / 2
      : targetRect
        ? Math.max(12, Math.min(viewportWidth - popoverWidth - 12, targetRect.left + targetRect.width / 2 - popoverWidth / 2))
        : (viewportWidth - popoverWidth) / 2;
  const arrowLeft = targetRect
    ? Math.max(20, Math.min(popoverWidth - 20, targetRect.left + targetRect.width / 2 - popoverLeft))
    : popoverWidth / 2;

  // 聚光洞边界：交互步骤使用四块环绕遮罩，确保目标控件可真实点击
  const holeLeft = targetRect ? Math.max(0, targetRect.left - 6) : 0;
  const holeTop = targetRect ? Math.max(0, targetRect.top - 6) : 0;
  const holeRight = targetRect ? Math.min(viewportWidth, targetRect.left + targetRect.width + 6) : 0;
  const holeBottom = targetRect ? Math.min(viewportHeight, targetRect.top + targetRect.height + 6) : 0;
  const holeWidth = Math.max(0, holeRight - holeLeft);
  const holeHeight = Math.max(0, holeBottom - holeTop);

  return (
    <div
      className={`${styles.overlay} ${isInteractive ? styles.overlayInteractive : ""}`}
      role="dialog"
      aria-modal={!isInteractive}
      aria-label="新手教学"
    >
      {isInteractive ? (
        isCompleted ? (
          /* 完成实操后转为极轻透背景，让玩家自由查看刚打开的面板 */
          <div className={styles.softVeil} />
        ) : targetRect ? (
          <>
            {/* 四向遮罩：目标区域完全留空可点击 */}
            <div className={styles.scrimBlock} style={{ top: 0, left: 0, right: 0, height: holeTop }} />
            <div className={styles.scrimBlock} style={{ top: holeBottom, left: 0, right: 0, bottom: 0 }} />
            <div className={styles.scrimBlock} style={{ top: holeTop, left: 0, width: holeLeft, height: holeHeight }} />
            <div className={styles.scrimBlock} style={{ top: holeTop, left: holeRight, right: 0, height: holeHeight }} />
            <div
              className={styles.interactiveRing}
              style={{
                left: holeLeft,
                top: holeTop,
                width: holeWidth,
                height: holeHeight,
              }}
            >
              <span className={styles.tapPulse} aria-hidden="true" />
            </div>
          </>
        ) : (
          <div className={styles.softVeil} />
        )
      ) : targetRect ? (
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
        key={currentStep}
        className={`${styles.popover} ${centered ? styles.center : below ? styles.below : resolvedPlacement === "top" ? styles.above : ""}`}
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
        {!centered && !topCard && !bottomCard ? (
          <span className={styles.arrow} style={{ left: arrowLeft - 9 }} />
        ) : null}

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

        {step.demo ? <TutorialDemo kind={step.demo} /> : null}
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

        {isInteractive && (
          <div className={`${styles.actionCue} ${isCompleted ? styles.actionCueDone : ""}`}>
            <span className={styles.actionCueDot} aria-hidden="true">
              {isCompleted ? <Icon name="check" size={11} /> : null}
            </span>
            <span>
              {isCompleted
                ? (step.completedHint ?? "操作已完成！查看一下效果后点「下一步」继续")
                : (step.actionPrompt ?? "请点击高亮区域亲自体验一下")}
            </span>
          </div>
        )}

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
            className={`mg-btn mg-btn--sm ${isCompleted ? styles.nextReadyBtn : ""}`}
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
