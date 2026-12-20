import { useEffect, useState } from "react";
import type { AnimationEvent as ReactAnimationEvent, CSSProperties } from "react";
import { Icon } from "./Icons";
import styles from "./LoadingScreen.module.css";

interface LoadingScreenProps {
  levelName: string;
  levelNumber: number;
  durationMs?: number;
  onExitStart?: () => void;
  onComplete: () => void;
}

const loadingSteps = [
  { threshold: 0, label: "准备校园地图" },
  { threshold: 28, label: "铺设校园单车动脉" },
  { threshold: 58, label: "唤醒小蓝拖车与维修组" },
  { threshold: 84, label: "即将发车值班" },
];

const dispatchTips = [
  "小贴士：高峰前 10 分钟预调车辆，比堵车后救火更省资金！",
  "小贴士：站点满位时维修工人无法疏通还车，记得先派拖车清走几辆。",
  "小贴士：点击右侧「全景 / 近景」按钮，竖屏也能一键俯瞰全校。",
  "小贴士：拖车装车数量越多耗时越长，灵活选用 5 / 10 / 15 辆更高效。",
  "小贴士：同学等车超过 8 分钟会取消等待，留意地图上的红色紧缺站！",
];

export function LoadingScreen({
  levelName,
  levelNumber,
  durationMs = 2100,
  onExitStart,
  onComplete,
}: LoadingScreenProps) {
  const [progressRatio, setProgressRatio] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [tip] = useState(
    () => dispatchTips[Math.abs(levelNumber) % dispatchTips.length] ?? dispatchTips[0]!,
  );

  useEffect(() => {
    const startedAt = performance.now();
    let frame = 0;
    let leaveTimer = 0;

    const update = (now: number) => {
      const elapsed = Math.min(1, (now - startedAt) / durationMs);
      const eased =
        elapsed < 0.5
          ? 2 * elapsed * elapsed
          : 1 - (-2 * elapsed + 2) ** 2 / 2;
      setProgressRatio(Math.min(1, Math.max(0, eased)));
      if (elapsed < 1) {
        frame = requestAnimationFrame(update);
      } else {
        setProgressRatio(1);
        leaveTimer = window.setTimeout(() => {
          setLeaving(true);
          onExitStart?.();
        }, 140);
      }
    };

    frame = requestAnimationFrame(update);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(leaveTimer);
    };
  }, [durationMs, onExitStart]);

  const progress = Math.min(100, Math.round(progressRatio * 100));

  const currentStep =
    [...loadingSteps].reverse().find((step) => progress >= step.threshold) ??
    loadingSteps[0]!;
  const levelLabel =
    levelNumber > 0 ? `STAGE ${String(levelNumber).padStart(2, "0")}` : "CUSTOM MAP";
  const handleExitEnd = (event: ReactAnimationEvent<HTMLElement>) => {
    if (!leaving || event.target !== event.currentTarget) return;
    onComplete();
  };

  return (
    <main
      className={`${styles.screen} ${leaving ? styles.screenLeaving : ""}`}
      aria-label="正在加载关卡"
      aria-live="polite"
      onAnimationEnd={handleExitEnd}
    >
      <div className={styles.skyDecor} aria-hidden="true">
        <span className={styles.cloudA} />
        <span className={styles.cloudB} />
        <span className={styles.cloudC} />
      </div>

      <section className={styles.card}>
        <div className={styles.emblem}>
          <span className={styles.emblemRing} aria-hidden="true" />
          <span className={styles.emblemCore}>
            <Icon name="bike" size={34} />
          </span>
        </div>

        <span className={styles.stageChip}>{levelLabel}</span>
        <h1>{levelName}</h1>

        <div className={styles.statusRow}>
          <span>{currentStep.label}</span>
          <strong>{progress}%</strong>
        </div>

        <div
          className={styles.trackWrap}
          style={{ "--load-ratio": progressRatio.toFixed(4) } as CSSProperties}
        >
          <div className={styles.track}>
            <i />
          </div>
          <span className={styles.blueBike} aria-hidden="true">
            <Icon name="bike" size={20} />
          </span>
        </div>

        <p className={styles.tipBox}>
          <Icon name="lightbulb" size={15} />
          <span>{tip}</span>
        </p>
      </section>
    </main>
  );
}
