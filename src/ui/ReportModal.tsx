import type { CSSProperties } from "react";
import { campaignLevelAt } from "../content/campaign";
import { loadEndlessRecords } from "../content/endlessRecords";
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
  exitLabel?: string;
  onNext: () => void;
  hasNext: boolean;
}

export function ReportModal({
  state,
  levelNumber,
  missionComplete,
  onRestart,
  onExit,
  exitLabel,
  onNext,
  hasNext,
}: ReportModalProps) {
  const isEndless = Boolean(state.endless?.enabled);
  const passed = isEndless
    ? state.endReason === "closing" || (state.endless?.day ?? 1) >= 2
    : missionComplete && state.funds > state.level.bankruptcyLine;
  const campaignMeta = levelNumber > 0 ? campaignLevelAt(levelNumber) : null;
  const endlessRec = isEndless ? loadEndlessRecords().byMap[state.level.id] : undefined;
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
              {Array.from({ length: 12 }, (_, idx) => (
                <i key={idx} style={{ "--c": idx } as CSSProperties} />
              ))}
            </div>
          )}

          <span className={styles.eyebrow}>
            {campaignMeta
              ? `${campaignMeta.stageCode} ${campaignMeta.name} 运营结算`
              : state.endless?.enabled
                ? `无限模式 第 ${state.endless.day} 天结算`
                : "自定义地图 运营结算"}
          </span>

          {isEndless ? (
            <>
              <div className={styles.endlessDayHero} aria-label={`存活第 ${state.endless?.day ?? 1} 天`}>
                <strong>第 {state.endless?.day ?? 1} 天</strong>
                {endlessRec && (
                  <span>历史最高 {Math.max(endlessRec.bestDays, state.endless?.day ?? 1)} 天</span>
                )}
              </div>
              <h2>
                {state.endReason === "closing"
                  ? "本次无限运营已收官"
                  : state.endReason === "complaint"
                    ? "投诉持续超限，运营中止"
                    : "资金跌破安全线，运营中止"}
              </h2>
            </>
          ) : (
            <>
              <div className={styles.stars} aria-label={`${state.stars} 颗星`}>
                {Array.from({ length: 5 }, (_, index) => (
                  <span
                    key={index}
                    style={{ "--star-i": index } as CSSProperties}
                    className={index < state.stars ? styles.starEarned : styles.starEmpty}
                  >
                    ★
                  </span>
                ))}
              </div>

              <h2>{passed ? "调度大成功！" : "本次运营中止"}</h2>
            </>
          )}

          <div className={styles.ratingRow}>
            {state.grade && !isEndless && (
              <span className={styles.gradeStamp} aria-label={`评级 ${state.grade}`}>
                {state.grade}
              </span>
            )}
            <span className={styles.scoreBadge}>
              <b>{Math.round(animatedScore).toLocaleString("zh-CN")}</b>
            </span>
          </div>

          <p>
            {isEndless
              ? state.endReason === "closing"
                ? `稳健跨日运营至第 ${state.endless?.day ?? 1} 天，成绩已计入纪录。`
                : state.endReason === "complaint"
                  ? "投诉持续超限，善用夜间预置与扩编即可冲刺更高天数。"
                  : "资金跌破安全线，把控每日日薪与扩编节奏即可走得更远。"
              : passed
                ? state.stars >= 5
                  ? "资金、合规与投诉控制全部拉满，满分校园总调度！"
                  : state.stars >= 3
                    ? "运营表现稳健，继续压缩空驶与等待即可冲击五星！"
                    : "任务顺利通关，优化资金与高峰预调可拿下更高星级。"
                : state.endReason === "complaint"
                  ? "万能圈投诉持续超限，建议优先清理缺车与还车阻塞点。"
                  : "资金跌破安全线，减少无效空驶并提高单次调运收益。"}
          </p>
        </section>

        <section className={styles.reportContent}>
          <div className={styles.scoreBreakdown}>
            <div title="剩余资金">
              <span className={`${styles.kpiOrb} ${styles.kpiCoin}`}><Icon name="coin" size={16} /></span>
              <small>剩余资金</small>
              <strong>{formatCurrency(state.funds)}</strong>
            </div>
            <div title="投诉压力">
              <span className={`${styles.kpiOrb} ${styles.kpiAlert}`}><Icon name="alert" size={16} /></span>
              <small>最终投诉</small>
              <strong>{Math.round(state.complaint)}%</strong>
            </div>
            <div title={isEndless ? "最终车队规模" : "校方合规"}>
              <span className={`${styles.kpiOrb} ${styles.kpiShield}`}>
                <Icon name={isEndless ? "truck" : "shield"} size={16} />
              </span>
              <small>{isEndless ? "最终编队" : "校方合规"}</small>
              <strong>
                {isEndless
                  ? `${state.units.length}车 ${state.workers.length}工`
                  : Math.round(state.compliance)}
              </strong>
            </div>
            <div title="完成骑行">
              <span className={`${styles.kpiOrb} ${styles.kpiBike}`}><Icon name="bike" size={16} /></span>
              <small>完成骑行</small>
              <strong>{state.ridesCompleted}</strong>
            </div>
          </div>

          <div className={styles.issueList}>
            <header>
              <strong>运营复盘</strong>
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
              <p className={styles.noIssues}>零集中投诉热点，调度节奏非常顺滑！</p>
            )}
          </div>

          <div className={styles.actions}>
            <button type="button" className="mg-btn mg-btn--white" onClick={onExit}>
              {exitLabel ?? (isEndless ? "无限大厅" : "选关")}
            </button>
            <button type="button" className="mg-btn mg-btn--white" onClick={onRestart}>
              <Icon name="restart" size={16} />{isEndless ? "再来一局" : "重试"}
            </button>
            {passed && hasNext ? (
              <button type="button" className={`mg-btn ${styles.nextBtn}`} onClick={onNext}>
                下一关<Icon name="arrow" size={16} />
              </button>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
