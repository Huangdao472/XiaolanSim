import { formatCurrency } from "../lib/format";
import { useAnimatedNumber } from "../lib/useAnimatedNumber";
import type { GameState } from "../types/game";
import { Icon } from "./Icons";
import styles from "./ReportModal.module.css";

interface ReportModalProps {
  state: GameState;
  levelNumber: number;
  missionComplete: boolean;
  onRestart: () => void;
  onExit: () => void;
  onNext: () => void;
  hasNext: boolean;
}

export function ReportModal({
  state,
  levelNumber,
  missionComplete,
  onRestart,
  onExit,
  onNext,
  hasNext,
}: ReportModalProps) {
  const passed = missionComplete && state.funds > state.level.bankruptcyLine;
  const animatedScore = useAnimatedNumber(state.score, 760, 0);
  const topIssues = [...state.issues]
    .sort(
      (left, right) =>
        right.complaintAdded + right.affectedMinutes * 0.01 -
        (left.complaintAdded + left.affectedMinutes * 0.01),
    )
    .slice(0, 3);
  return (
    <div className={styles.backdrop} role="dialog" aria-modal="true" aria-label="关卡结算">
      <div className={styles.modal}>
        <section className={`${styles.resultPanel} ${passed ? styles.resultPassed : styles.resultFailed}`}>
          {passed && (
            <div className={styles.confetti} aria-hidden="true">
              {Array.from({ length: 10 }, (_, idx) => (
                <i key={idx} />
              ))}
            </div>
          )}
          <span className={styles.eyebrow}>{levelNumber > 0 ? `第 ${levelNumber} 关 · 结算` : "自定义地图 · 结算"}</span>
          <div className={styles.stars} aria-label={`${state.stars} 颗星`}>
            {Array.from({ length: 5 }, (_, index) => (
              <span key={index} className={index < state.stars ? styles.starEarned : styles.starEmpty}>★</span>
            ))}
          </div>
          <div className={styles.ratingRow}>
            {state.grade && (
              <span className={styles.gradeStamp} aria-label={`评级 ${state.grade}`}>
                {state.grade}
              </span>
            )}
            <span className={styles.scoreBadge}>
              <b>{Math.round(animatedScore).toLocaleString("zh-CN")}</b>
            </span>
          </div>
          <h2>{passed ? "任务完成" : "本次运营中止"}</h2>
          <p>
            {passed
              ? state.stars >= 5
                ? "资金与投诉控制都达到最高评价。"
                : state.stars >= 3
                  ? "运营已经稳定，继续压缩空驶与等待时间可冲击五星。"
                  : "任务已经完成，但资金损耗或投诉仍有改进空间。"
              : state.endReason === "complaint"
                ? "投诉持续超过限制。请优先清理缺车积压和还车阻塞站点。"
                : "资金跌破安全线。请减少无效出勤并提高每次调运效率。"}
          </p>
        </section>

        <section className={styles.reportContent}>
          <div className={styles.scoreBreakdown}>
            <div title="剩余资金">
              <Icon name="coin" size={18} />
              <strong>{formatCurrency(state.funds)}</strong>
            </div>
            <div title="投诉压力">
              <Icon name="alert" size={18} />
              <strong>{Math.round(state.complaint)}%</strong>
            </div>
            <div title="校方合规">
              <Icon name="shield" size={18} />
              <strong>{Math.round(state.compliance)}</strong>
            </div>
            <div title="完成骑行">
              <Icon name="bike" size={18} />
              <strong>{state.ridesCompleted}</strong>
            </div>
          </div>

          <div className={styles.issueList}>
            <header>
              <strong>主要问题</strong>
              <small>实际投诉 {state.complainedStudents} 人</small>
            </header>
            {topIssues.length > 0 ? topIssues.map((issue) => {
              const station = state.level.stations.find((item) => item.id === issue.stationId);
              return (
                <p key={`${issue.stationId}-${issue.kind}`}>
                  <span className={styles.issueText}>
                    <b>{station?.shortName ?? issue.stationId}</b>
                    <i>{issue.kind === "wait_cancel" ? "缺车积压" : "还车阻塞"}</i>
                  </span>
                  <small>
                    {issue.kind === "wait_cancel"
                      ? `取消等待 ${issue.affectedStudents} 人`
                      : `最长 ${issue.affectedStudents} 人受阻`}
                  </small>
                </p>
              );
            }) : (
              <p className={styles.noIssues}>未记录到集中投诉问题</p>
            )}
          </div>

          <div className={styles.actions}>
            <button type="button" className={styles.secondary} onClick={onExit}>关卡菜单</button>
            <button type="button" className={styles.secondary} onClick={onRestart}>
              <Icon name="restart" size={17} />重试
            </button>
            {passed && hasNext ? (
              <button type="button" className={styles.primary} onClick={onNext}>
                下一关<Icon name="arrow" size={17} />
              </button>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
