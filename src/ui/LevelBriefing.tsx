import type { CampaignLevel } from "../content/campaign";
import { formatGameTime } from "../lib/format";
import { Icon } from "./Icons";
import styles from "./LevelBriefing.module.css";

interface LevelBriefingProps {
  campaignLevel: CampaignLevel;
  bestStars: number;
  savedGameMinute: number | null;
  onBack: () => void;
  onStart: () => void;
  onStartFresh: () => void;
}

export function LevelBriefing({
  campaignLevel,
  bestStars,
  savedGameMinute,
  onBack,
  onStart,
  onStartFresh,
}: LevelBriefingProps) {
  const { level, index, difficulty, mechanic } = campaignLevel;
  return (
    <div className={styles.backdrop}>
      <button type="button" className={styles.back} onClick={onBack}>
        <Icon name="arrow" size={20} />
        返回关卡菜单
      </button>
      <article className={styles.card}>
        <div className={styles.visual}>
          <span className={styles.levelBadge}>第 {String(index).padStart(2, "0")} 关</span>
          <div className={styles.routeGraphic}>
            <i /><i /><i /><i />
            <span><Icon name="truck" size={42} /></span>
          </div>
          <div className={styles.metaRow}>
            <span>{difficulty}</span>
            <span>{mechanic}</span>
            <span>{level.unit.truckCount} 辆拖车</span>
            <span>{level.unit.workerCount} 名维修工</span>
          </div>
        </div>

        <div className={styles.content}>
          <header>
            <small>{level.tutorial.eyebrow}</small>
            <h1>{level.name}</h1>
            <p>{level.description}</p>
          </header>

          <section className={styles.goalCard}>
            <span><Icon name="flag" size={22} /></span>
            <div>
              <small>关卡目标</small>
              <strong>{level.tutorial.goal}</strong>
            </div>
          </section>

          <div className={styles.facts}>
            <div>
              <small>运营时间</small>
              <strong>{formatGameTime(level.startMinute)} — {formatGameTime(level.endMinute)}</strong>
            </div>
            <div>
              <small>初始资金</small>
              <strong>¥{level.startingFunds.toLocaleString("zh-CN")}</strong>
            </div>
            <div>
              <small>站点单车上限</small>
              <strong>{level.unit.bikeLimit} 辆</strong>
            </div>
          </div>

          <details className={styles.tips}>
            <summary>运营要点</summary>
            <div className={styles.tipList}>
              {level.tutorial.steps.map((tip, tipIndex) => (
                <p key={tip}><span>{tipIndex + 1}</span>{tip}</p>
              ))}
            </div>
          </details>

          <div className={styles.starRule}>
            <div>
              <strong>五星评分</strong>
              <p>资金 40%、投诉 35%、合规 25%。完成关卡后自动结算评级。</p>
            </div>
            <div className={styles.stars}>
              {Array.from({ length: 5 }, (_, star) => (
                <i key={star} className={star < bestStars ? styles.earned : ""}>★</i>
              ))}
            </div>
          </div>

          {savedGameMinute !== null && (
            <div className={styles.saveNotice}>
              <span><Icon name="save" size={17} /></span>
              <div>
                <strong>检测到未完成运营</strong>
                <small>已保存至 {formatGameTime(savedGameMinute)}</small>
              </div>
              <button type="button" onClick={onStartFresh}>重新开始</button>
            </div>
          )}

          <button type="button" className={styles.start} data-sfx="task" onClick={onStart}>
            <Icon name="play" size={26} />
            {savedGameMinute !== null ? "继续运营" : "开始运营"}
          </button>
        </div>
      </article>
    </div>
  );
}
