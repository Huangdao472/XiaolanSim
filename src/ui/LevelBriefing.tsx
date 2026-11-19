import type { LoadedCampaignLevel } from "../content/campaign";
import { formatGameTime } from "../lib/format";
import { Icon } from "./Icons";
import styles from "./LevelBriefing.module.css";

interface LevelBriefingProps {
  campaignLevel: LoadedCampaignLevel;
  bestStars: number;
  savedGameMinute: number | null;
  onBack: () => void;
  onStart: () => void;
  onStartFresh: () => void;
}

/** A dispatch plan: collect spare bikes, then deliver them to the demand station. */
function DispatchScene() {
  return (
    <svg className={styles.routeGraphic} viewBox="0 0 400 300" role="img" aria-label="调度路线示意：拖车从车辆富余站收车，沿规划路线补给缺车站">
      <g className={styles.cityBlocks}>
        <rect x="22" y="32" width="64" height="96" rx="2" />
        <rect x="164" y="30" width="78" height="36" rx="2" />
        <rect x="166" y="142" width="72" height="100" rx="2" />
        <rect x="316" y="40" width="62" height="96" rx="2" />
        <path d="M18 264H382M18 156H94M310 156H382" />
      </g>
      <path className={styles.road} d="M52 204H128V96H280V204H348" />
      <path className={styles.route} d="M52 204H128V96H280V204H348" />
      <g className={styles.routeArrows}><path d="m188 90 7 6-7 6M274 148l6 7 6-7M310 198l7 6-7 6" /></g>
      <g className={styles.station}>
        <circle cx="52" cy="204" r="13" /><circle cx="128" cy="96" r="13" />
        <circle cx="280" cy="96" r="13" /><circle cx="348" cy="204" r="13" />
      </g>
      <g className={styles.stationCenters}>
        <circle cx="52" cy="204" r="4" /><circle cx="128" cy="96" r="4" />
        <circle cx="280" cy="96" r="4" /><circle cx="348" cy="204" r="4" />
      </g>
      <g className={styles.stationLabels}>
        <text x="52" y="245" textAnchor="middle">出发车场</text>
        <text x="128" y="61" textAnchor="middle">富余 · 收车</text>
        <text x="280" y="61" textAnchor="middle">中转站</text>
        <text x="348" y="245" textAnchor="middle">缺车 · 补给</text>
      </g>
      <g className={styles.bikeSupply}>
        <path d="M108 30v9m8-9v9m8-9v9m8-9v9m8-9v9m8-9v9" />
      </g>
      <g className={styles.deliveryPulse}><circle cx="348" cy="204" r="21" /></g>
      <g className={styles.movingTruck}>
        <rect x="-21" y="-26" width="29" height="23" rx="2" />
        <path d="M8-20H19L27-11V-3H8Z" />
        <path className={styles.truckWindow} d="M12-17h5l5 6H12Z" />
        <path className={styles.truckCargo} d="M-15-20v10m7-10v10m7-10v10" />
        <circle cx="-12" cy="-2" r="5" /><circle cx="17" cy="-2" r="5" />
      </g>
    </svg>
  );
}

export function LevelBriefing({
  campaignLevel,
  bestStars,
  savedGameMinute,
  onBack,
  onStart,
  onStartFresh,
}: LevelBriefingProps) {
  const { level, index, difficulty } = campaignLevel;
  const earnedStars = Math.max(0, Math.min(5, bestStars));
  return (
    <div className={styles.backdrop}>
      <article className={styles.card}>
        <div className={styles.visual}>
          <button type="button" className={styles.back} onClick={onBack} aria-label="返回关卡菜单">
            <Icon name="arrow" size={22} />
          </button>
          <DispatchScene />
          <div className={styles.visualFooter}>
            <div className={styles.metaRow}>
              <span>{difficulty}</span>
              <span>{level.unit.truckCount} 辆拖车</span>
              <span>{level.unit.workerCount} 名维修工</span>
            </div>
            <div className={styles.stars} role="img" aria-label={`最佳成绩：${earnedStars} / 5 星`}>
              {Array.from({ length: 5 }, (_, star) => (
                <svg key={star} className={star < earnedStars ? styles.earned : undefined} viewBox="0 0 24 24" aria-hidden="true">
                  <path d="m12 2.8 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3L2.9 9.4l6.3-.9Z" />
                </svg>
              ))}
            </div>
          </div>
        </div>

        <div className={styles.content}>
          <header>
            <small>{String(index).padStart(2, "0")}</small>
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
              <span className={styles.factIcon}><Icon name="clock" size={21} /><span className={styles.srOnly}>运营时间</span></span>
              <strong>{formatGameTime(level.startMinute)} — {formatGameTime(level.endMinute)}</strong>
            </div>
            <div>
              <span className={styles.factIcon}><Icon name="coin" size={21} /><span className={styles.srOnly}>初始资金</span></span>
              <strong>¥{level.startingFunds.toLocaleString("zh-CN")}</strong>
            </div>
          </div>

          <section className={styles.tips}>
            <h2>运营要点</h2>
            <ol className={styles.tipList}>
              {level.tutorial.steps.map((tip) => <li key={tip}>{tip}</li>)}
            </ol>
          </section>

          {savedGameMinute !== null && (
            <div className={styles.saveNotice}>
              <span><Icon name="save" size={17} /></span>
              <div>
                <strong>上次进度</strong>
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
