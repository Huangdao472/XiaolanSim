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
  { threshold: 0, label: "连接调度中心" },
  { threshold: 28, label: "载入校园路网" },
  { threshold: 58, label: "同步站点与车队" },
  { threshold: 84, label: "准备运营" },
];
export function LoadingScreen({
  levelName,
  levelNumber,
  durationMs = 3000,
  onExitStart,
  onComplete,
}: LoadingScreenProps) {
  const [progress, setProgress] = useState(0);
  const [leaving, setLeaving] = useState(false);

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
      setProgress(Math.min(100, Math.round(eased * 100)));
      if (elapsed < 1) {
        frame = requestAnimationFrame(update);
      } else {
        setProgress(100);
        leaveTimer = window.setTimeout(() => {
          setLeaving(true);
          onExitStart?.();
        }, 160);
      }
    };

    frame = requestAnimationFrame(update);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(leaveTimer);
    };
  }, [durationMs, onExitStart]);

  const currentStep =
    [...loadingSteps].reverse().find((step) => progress >= step.threshold) ??
    loadingSteps[0]!;
  const levelLabel =
    levelNumber > 0 ? `第 ${String(levelNumber).padStart(2, "0")} 关` : "自定义调度";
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
      <div className={styles.routeMap} aria-hidden="true">
        <i /><i /><i /><i /><i />
      </div>

      <section className={styles.card}>
        <header>
          <span className={styles.mark}><Icon name="bike" size={24} /></span>
          <div>
            <small>{levelLabel}</small>
            <h1>{levelName}</h1>
          </div>
        </header>

        <div className={styles.statusRow}>
          <span>{currentStep.label}</span>
          <strong>{progress}%</strong>
        </div>
        <div className={styles.track}>
          <i style={{ width: `${progress}%` }} />
          <span
            className={styles.blueBike}
            style={{ "--load-progress": `${progress}%` } as CSSProperties}
            aria-hidden="true"
          >
            <Icon name="bike" size={24} />
          </span>
        </div>
        <footer>
          <span>请稍候</span>
        </footer>
      </section>
    </main>
  );
}
