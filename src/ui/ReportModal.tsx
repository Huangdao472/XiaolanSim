import { formatCurrency, formatGameTime } from "../lib/format";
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
        <section className={styles.resultPanel}>
          <span className={styles.eyebrow}>{levelNumber > 0 ? `第 ${levelNumber} 关 · 结算` : "自定义地图 · 结算"}</span>
          <div className={styles.stars} aria-label={`${state.stars} 颗星`}>
            {Array.from({ length: 5 }, (_, index) => (
              <span key={index} className={index < state.stars ? styles.starEarned : styles.starEmpty}>★</span>
            ))}
          </div>
          <strong className={styles.score}>{state.score}</strong>
          <small>本关得分</small>
          <span className={styles.gradeBadge}>
            <b>{state.grade ?? "C"}</b>
            评级
          </span>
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
          <div className={styles.meta}>
            <span>{formatGameTime(state.gameMinute)}</span>
            <i />
            <span>投诉 {Math.round(state.complaint)}% · 合规 {Math.round(state.compliance)}</span>
          </div>
        </section>

        <section className={styles.reportContent}>
          <div className={styles.scoreBreakdown}>
            <div>
              <span>剩余资金</span>
              <strong>{formatCurrency(state.funds)}</strong>
              <small>权重 40%</small>
            </div>
            <div>
              <span>投诉压力</span>
              <strong>{Math.round(state.complaint)}%</strong>
              <small>权重 35%</small>
            </div>
            <div>
              <span>校方合规</span>
              <strong>{Math.round(state.compliance)}</strong>
              <small>权重 25%</small>
            </div>
            <div>
              <span>完成骑行</span>
              <strong>{state.ridesCompleted}</strong>
              <small>调运 {state.tutorial.bikesRelocated} 辆</small>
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
                  <span>{station?.shortName ?? issue.stationId}</span>
                  <strong>{issue.kind === "wait_cancel" ? "缺车积压" : "还车阻塞"}</strong>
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

          <div className={styles.summaryRow}>
            <span className={passed ? styles.doneIcon : styles.failedIcon}>
              <Icon name={passed ? "check" : "alert"} size={21} />
            </span>
            <div>
              <strong>{passed ? (hasNext ? "下一关已解锁" : "六关全部完成") : "调整策略后重试"}</strong>
              <p>
                {passed
                  ? hasNext
                    ? "进入下一关前可以查看新的运营目标。"
                    : "最终运营报告已生成，可以重试刷新星级。"
                  : "本关的最佳成绩不会受到影响。"}
              </p>
            </div>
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
