import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { audioManager } from "../audio/audioManager";
import { Icon } from "./Icons";
import styles from "./TutorialOverlay.module.css";

export type TutorialDemoKind = "tide" | "colors" | "truck" | "worker" | "drag" | "loop";
export type TutorialScrimMode = "cutout" | "veil" | "none";

export interface TutorialTourStep {
  eyebrow?: string;
  title: string;
  description?: string;
  highlights?: Array<{ label: string; text: string }>;
  detail?: string;
  demo?: TutorialDemoKind;
  interactive?: boolean;
  keepPanelsOnEnter?: boolean;
  scrimMode?: TutorialScrimMode;
  pointerLabel?: string;
  pointerSide?: "auto" | "top" | "bottom" | "left";
  actionPrompt?: string;
  completed?: boolean;
  completedHint?: string;
  placement?: "auto" | "top" | "bottom" | "center" | "top-card" | "bottom-card" | "dock-corner";
  target?: () => HTMLElement | null;
  avoidPoints?: () => Array<{ x: number; y: number }>;
}

interface TutorialOverlayProps {
  steps: TutorialTourStep[];
  currentStep: number;
  layoutKey?: string;
  topSafeOffset?: number;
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
            <strong>绿色 平稳</strong>
            <small>供需充足</small>
          </div>
          <div className={styles.demoColorChip}>
            <i className={styles.cAmber} />
            <strong>黄色 偏紧</strong>
            <small>准备预调</small>
          </div>
          <div className={styles.demoColorChip}>
            <i className={styles.cRed} />
            <strong>红色 告急</strong>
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

  if (kind === "drag") {
    return (
      <div className={styles.demoStage} aria-hidden="true">
        <div className={styles.demoTruckFlow}>
          <span className={`${styles.demoMiniTag} ${styles.tagGreen}`}>按住余车站</span>
          <div className={styles.demoTruckTrack}>
            <span className={styles.demoTruckRunner}>
              <Icon name="route" size={13} />
              <em>拖线</em>
            </span>
          </div>
          <span className={`${styles.demoMiniTag} ${styles.tagRedPulse}`}>松手发车</span>
        </div>
      </div>
    );
  }

  if (kind === "loop") {
    return (
      <div className={styles.demoStage} aria-hidden="true">
        <div className={styles.demoTruckFlow}>
          <span className={`${styles.demoMiniTag} ${styles.tagGreen}`}>满载发车</span>
          <div className={styles.demoTruckTrack}>
            <span className={styles.demoTruckRunner}>
              <Icon name="restart" size={13} />
              <em>循环</em>
            </span>
          </div>
          <span className={`${styles.demoMiniTag} ${styles.tagRedPulse}`}>空车回接</span>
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
          <span className={styles.demoFaultBadge}>低电或受阻</span>
          <span className={styles.demoFixedBadge}>恢复可用</span>
        </div>
      </div>
    </div>
  );
}

interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

function overlapArea(a: RectBox, b: RectBox): number {
  const x = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
  const y = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  return x * y;
}

export function TutorialOverlay({
  steps,
  currentStep,
  layoutKey = "",
  topSafeOffset = 64,
  onStepChange,
  onFinish,
  onSkip,
}: TutorialOverlayProps) {
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [avoidPoints, setAvoidPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [avoidBoxes, setAvoidBoxes] = useState<RectBox[]>([]);
  const [popoverHeight, setPopoverHeight] = useState(208);
  const [viewport, setViewport] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? window.innerHeight : 720,
  }));
  const popoverRef = useRef<HTMLElement | null>(null);
  const step = steps[currentStep];

  useLayoutEffect(() => {
    const update = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      const target = step?.target?.();
      if (!target) {
        setTargetRect(null);
      } else {
        const rect = target.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setTargetRect({
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          });
        } else {
          setTargetRect(null);
        }
      }
      setAvoidPoints(step?.avoidPoints?.() ?? []);
      const panelNodes = document.querySelectorAll<HTMLElement>('[data-tutorial-avoid="true"]');
      const boxes: RectBox[] = [];
      panelNodes.forEach((node) => {
        const r = node.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          boxes.push({ left: r.left - 8, top: r.top - 8, width: r.width + 16, height: r.height + 16 });
        }
      });
      setAvoidBoxes(boxes);
      if (popoverRef.current) {
        const h = popoverRef.current.offsetHeight;
        if (h > 40) setPopoverHeight(h);
      }
    };
    update();
    const raf = window.requestAnimationFrame(update);
    const timer = window.setTimeout(update, 190);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    const ro =
      typeof ResizeObserver !== "undefined" && popoverRef.current
        ? new ResizeObserver(update)
        : null;
    if (ro && popoverRef.current) ro.observe(popoverRef.current);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
      ro?.disconnect();
    };
  }, [step, currentStep, layoutKey]);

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

  const viewportWidth = viewport.width;
  const viewportHeight = viewport.height;
  const isInteractive = Boolean(step.interactive);
  const isCompleted = Boolean(step.completed);
  const isDesktop = viewportWidth >= 760;

  // 若目标本身几乎覆盖整个屏幕（如全屏画布），不画巨型边框或四向黑幕，避免视觉遮挡
  const targetIsFullViewport = Boolean(
    targetRect &&
      targetRect.width > viewportWidth * 0.72 &&
      targetRect.height > viewportHeight * 0.68,
  );
  const effectiveTarget = targetIsFullViewport ? null : targetRect;
  const effectiveScrimMode: TutorialScrimMode = isInteractive
    ? step.scrimMode ?? (effectiveTarget ? "cutout" : "none")
    : "cutout";

  const popoverWidth = isInteractive
    ? isDesktop
      ? Math.min(viewportWidth < 1080 ? 276 : 300, viewportWidth - 28)
      : Math.min(340, viewportWidth - 18)
    : Math.min(356, viewportWidth - 24);
  const cardH = Math.min(popoverHeight, viewportHeight - topSafeOffset - 24);
  const safeTop = Math.max(58, topSafeOffset + 4);
  const safeBottom = 66;

  // 计算防遮挡障碍区（已展开的界面面板、高亮按钮与地图引导站点及其上方气泡）
  const hardObstacles: RectBox[] = [...avoidBoxes];
  if (effectiveTarget) {
    hardObstacles.push({
      left: effectiveTarget.left - 12,
      top: effectiveTarget.top - 12,
      width: effectiveTarget.width + 24,
      height: effectiveTarget.height + 24,
    });
  }
  const softObstacles: RectBox[] = avoidPoints.map((pt) => ({
    left: pt.x - 66,
    top: pt.y - 92,
    width: 132,
    height: 152,
  }));
  const scoreBox = (box: RectBox) =>
    hardObstacles.reduce((sum, ob) => sum + overlapArea(box, ob) * 5, 0) +
    softObstacles.reduce((sum, ob) => sum + overlapArea(box, ob), 0);

  let centered = false;
  let showArrow = false;
  let arrowSide: "top" | "bottom" = "top";
  let popoverLeft = (viewportWidth - popoverWidth) / 2;
  let popoverTop: number | undefined;
  let popoverBottom: number | undefined;
  let effectivePopoverWidth = popoverWidth;

  const placement = step.placement ?? "auto";
  if (placement === "center" || (!effectiveTarget && placement === "auto")) {
    centered = true;
  } else if (placement === "dock-corner") {
    if (isDesktop) {
      // 桌面端优先停靠在完全空白的边角，彻底避开居中地图、站点上方气泡与底部操作条
      const candidates: Array<{ left: number; top?: number; bottom?: number; box: RectBox }> = [
        {
          left: 16,
          bottom: 16,
          box: { left: 16, top: viewportHeight - 16 - cardH, width: popoverWidth, height: cardH },
        },
        {
          left: Math.max(16, viewportWidth - popoverWidth - 66),
          bottom: 16,
          box: {
            left: Math.max(16, viewportWidth - popoverWidth - 66),
            top: viewportHeight - 16 - cardH,
            width: popoverWidth,
            height: cardH,
          },
        },
        {
          left: 16,
          top: safeTop + 6,
          box: { left: 16, top: safeTop + 6, width: popoverWidth, height: cardH },
        },
      ];
      let best = candidates[0]!;
      let bestScore = Number.POSITIVE_INFINITY;
      for (const candidate of candidates) {
        const score = scoreBox(candidate.box);
        if (score < bestScore) {
          bestScore = score;
          best = candidate;
        }
      }
      popoverLeft = best.left;
      popoverTop = best.top;
      popoverBottom = best.bottom;
    } else {
      // 手机竖屏：无底部面板阻挡时优先放底部（完全避开顶部 HUD、右侧工具条与上半区站点）；
      // 有底部面板展开时停靠顶部并自动左让，给右侧工具条留出完整通道
      const topWidth = Math.min(318, viewportWidth - 62);
      const topSlot: RectBox = {
        left: 10,
        top: safeTop,
        width: topWidth,
        height: cardH,
      };
      const bottomSlot: RectBox = {
        left: (viewportWidth - popoverWidth) / 2,
        top: Math.max(safeTop, viewportHeight - safeBottom - cardH),
        width: popoverWidth,
        height: cardH,
      };
      const topOverlap = scoreBox(topSlot);
      const bottomOverlap = scoreBox(bottomSlot);
      if (bottomOverlap <= topOverlap) {
        popoverBottom = safeBottom;
      } else {
        popoverTop = safeTop;
        popoverLeft = 10;
        effectivePopoverWidth = topWidth;
      }
    }
  } else if (placement === "top-card") {
    popoverTop = safeTop;
    if (!isDesktop) {
      effectivePopoverWidth = Math.min(318, viewportWidth - 62);
      popoverLeft = 10;
    }
  } else if (placement === "bottom-card") {
    popoverBottom = safeBottom;
  } else if (effectiveTarget) {
    const spaceBelow = viewportHeight - (effectiveTarget.top + effectiveTarget.height + 16);
    const spaceAbove = effectiveTarget.top - 16;
    const placeBelow =
      placement === "bottom"
        ? true
        : placement === "top"
          ? false
          : spaceBelow >= cardH + 12 || spaceBelow >= spaceAbove;
    popoverLeft = Math.max(
      12,
      Math.min(
        viewportWidth - popoverWidth - 12,
        effectiveTarget.left + effectiveTarget.width / 2 - popoverWidth / 2,
      ),
    );
    showArrow = true;
    if (placeBelow) {
      arrowSide = "top";
      popoverTop = Math.max(
        safeTop,
        Math.min(viewportHeight - cardH - 14, effectiveTarget.top + effectiveTarget.height + 16),
      );
    } else {
      arrowSide = "bottom";
      popoverBottom = Math.max(
        16,
        Math.min(viewportHeight - safeTop - cardH, viewportHeight - effectiveTarget.top + 16),
      );
    }
  } else {
    centered = true;
  }

  const arrowLeft = effectiveTarget
    ? Math.max(20, Math.min(popoverWidth - 20, effectiveTarget.left + effectiveTarget.width / 2 - popoverLeft))
    : popoverWidth / 2;

  // 聚光洞边界：交互步骤精准裁切目标控件，外围按 scrimMode 区分留空或轻透纱
  const holeLeft = effectiveTarget ? Math.max(0, effectiveTarget.left - 6) : 0;
  const holeTop = effectiveTarget ? Math.max(0, effectiveTarget.top - 6) : 0;
  const holeRight = effectiveTarget ? Math.min(viewportWidth, effectiveTarget.left + effectiveTarget.width + 6) : 0;
  const holeBottom = effectiveTarget ? Math.min(viewportHeight, effectiveTarget.top + effectiveTarget.height + 6) : 0;
  const holeWidth = Math.max(0, holeRight - holeLeft);
  const holeHeight = Math.max(0, holeBottom - holeTop);

  // 动态点击引导指示标签方位（绝不裁切出屏幕，且支持按按钮位置指定侧向避开内部控件）
  const pointerSide: "top" | "bottom" | "left" =
    step.pointerSide && step.pointerSide !== "auto"
      ? step.pointerSide === "left" && holeLeft < 70
        ? "bottom"
        : step.pointerSide
      : effectiveTarget && holeRight > viewportWidth - 64 && holeTop > 52
        ? "left"
        : holeTop > 54
          ? "top"
          : "bottom";
  const pointerText = step.pointerLabel ?? "点这里";
  const hideDemoForCompactMobile = !isDesktop && isInteractive && (isCompleted || avoidBoxes.length > 0);

  return (
    <div
      className={`${styles.overlay} ${isInteractive ? styles.overlayInteractive : ""}`}
      role="dialog"
      aria-modal={!isInteractive}
      aria-label="新手教学"
    >
      {isInteractive ? (
        isCompleted ? null : effectiveScrimMode === "none" ? null : effectiveScrimMode === "veil" ? (
          effectiveTarget ? (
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
              <span
                className={`${styles.pointerTag} ${styles[`pointer_${pointerSide}`]}`}
                aria-hidden="true"
              >
                <Icon name="hand" size={12} />
                {pointerText}
              </span>
            </div>
          ) : null
        ) : effectiveTarget ? (
          <>
            {/* 四向聚焦遮罩：目标洞口完全留空可点击，外围拦截误触避免点偏 */}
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
              <span
                className={`${styles.pointerTag} ${styles[`pointer_${pointerSide}`]}`}
                aria-hidden="true"
              >
                <Icon name="hand" size={12} />
                {pointerText}
              </span>
            </div>
          </>
        ) : null
      ) : effectiveTarget ? (
        <div
          className={styles.spotlight}
          style={{
            left: Math.max(4, effectiveTarget.left - 7),
            top: Math.max(4, effectiveTarget.top - 7),
            width: Math.max(20, effectiveTarget.width + 14),
            height: Math.max(20, effectiveTarget.height + 14),
          }}
        />
      ) : (
        <div className={styles.plainBackdrop} />
      )}

      <section
        ref={popoverRef}
        key={currentStep}
        className={`${styles.popover} ${isInteractive ? styles.popoverCompact : ""} ${centered ? styles.center : showArrow ? (arrowSide === "top" ? styles.below : styles.above) : ""}`}
        style={
          centered
            ? { width: effectivePopoverWidth }
            : {
                left: popoverLeft,
                top: popoverTop,
                bottom: popoverBottom,
                width: effectivePopoverWidth,
              }
        }
      >
        {showArrow ? (
          <span className={styles.arrow} style={{ left: arrowLeft - 7 }} />
        ) : null}

        <div className={styles.coachHead}>
          <span className={styles.coachOrb}><Icon name="bike" size={18} /></span>
          <div className={styles.coachTitleWrap}>
            <small>{step.eyebrow ?? "新手引导"} {currentStep + 1}/{steps.length}</small>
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

        {step.demo && !hideDemoForCompactMobile ? <TutorialDemo kind={step.demo} /> : null}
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
