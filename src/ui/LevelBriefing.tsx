import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { audioManager } from "../audio/audioManager";
import type { LoadedCampaignLevel } from "../content/campaign";
import { formatDayTime, formatGameTime, formatShiftRange } from "../lib/format";
import type { LevelConfig } from "../types/game";
import { Icon } from "./Icons";
import styles from "./LevelBriefing.module.css";

interface LevelBriefingProps {
  campaignLevel: LoadedCampaignLevel;
  bestStars: number;
  savedGameMinute: number | null;
  backLabel?: string;
  onBack: () => void;
  onStart: () => void;
  onStartFresh: () => void;
}

const BRIEFING_ROUTE_D =
  "M 56 154 C 108 154, 118 72, 184 72 C 244 72, 256 154, 314 154 C 346 154, 360 110, 384 96";

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Animated 2.5D campus dispatch diorama reusing the CampaignRoadScene truck art
 * and smooth forward-facing curved-path driving physics.
 */
function BriefingRouteScene() {
  const pathRef = useRef<SVGPathElement>(null);
  const truckGroupRef = useRef<SVGGElement>(null);
  const truckFlipRef = useRef<SVGGElement>(null);
  const cargoRef = useRef<SVGPathElement>(null);
  const deliverPulseRef = useRef<SVGCircleElement>(null);
  const supplyBarsRef = useRef<SVGGElement>(null);
  const ambientRefs = useRef<Array<SVGGElement | null>>([]);

  useEffect(() => {
    const path = pathRef.current;
    if (!path || typeof path.getTotalLength !== "function") return;
    const totalLen = Math.max(1, path.getTotalLength());
    const reducedMotion =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

    let facingLeft = false;

    const placeTruck = (
      ratio: number,
      travelSign: number,
      parkBlend: number,
      bobOffset: number,
      hasCargo: boolean,
    ) => {
      const group = truckGroupRef.current;
      const flip = truckFlipRef.current;
      if (!group) return;
      const dist = Math.max(0, Math.min(totalLen, ratio * totalLen));
      const p = path.getPointAtLength(dist);
      const ahead = path.getPointAtLength(Math.min(totalLen, dist + 2));
      const behind = path.getPointAtLength(Math.max(0, dist - 2));
      const sign = travelSign === 0 ? 1 : travelSign;
      const vx = (ahead.x - behind.x) * sign;
      const vy = (ahead.y - behind.y) * sign;

      if (travelSign !== 0 && Math.abs(vx) > 0.12) {
        facingLeft = vx < 0;
      }

      const roadDeg = facingLeft
        ? (Math.atan2(-vy, Math.max(0.001, -vx)) * 180) / Math.PI
        : (Math.atan2(vy, Math.max(0.001, vx)) * 180) / Math.PI;
      const clampedDeg = Math.max(-72, Math.min(72, roadDeg));
      const displayDeg = clampedDeg * (1 - parkBlend);
      const liftY = -4 - parkBlend * 22 + bobOffset;

      group.setAttribute(
        "transform",
        `translate(${p.x.toFixed(1)}, ${(p.y + liftY).toFixed(1)}) rotate(${displayDeg.toFixed(1)})`,
      );
      if (flip) {
        flip.setAttribute("transform", facingLeft ? "scale(-1, 1)" : "scale(1, 1)");
      }
      if (cargoRef.current) {
        cargoRef.current.setAttribute("opacity", hasCargo ? "1" : "0.18");
      }
    };

    if (reducedMotion) {
      facingLeft = false;
      placeTruck(0.46, 1, 0, 0, true);
      return;
    }

    let frame = 0;
    const cycleMs = 9600;
    const startTime = performance.now();

    const tick = (now: number) => {
      const phase = ((now - startTime) % cycleMs) / cycleMs;
      let ratio = 0;
      let travelSign = 0;
      let parkBlend = 1;
      let hasCargo = true;
      let deliveryPulse = 0;

      if (phase < 0.12) {
        // Loading spare bikes at surplus station
        ratio = 0;
        travelSign = 0;
        parkBlend = 1;
        hasCargo = phase > 0.05;
      } else if (phase < 0.54) {
        // Driving loaded along curved campus road to deficit station
        const u = smoothstep(0.12, 0.54, phase);
        ratio = u;
        travelSign = 1;
        const nearStart = 1 - smoothstep(0, 0.09, u);
        const nearEnd = smoothstep(0.91, 1, u);
        parkBlend = Math.max(nearStart, nearEnd);
        hasCargo = true;
      } else if (phase < 0.66) {
        // Unloading at deficit station with celebratory pulse
        ratio = 1;
        travelSign = 0;
        parkBlend = 1;
        hasCargo = phase < 0.59;
        deliveryPulse = (phase - 0.54) / 0.12;
      } else if (phase < 0.94) {
        // Turning cab forward (facing left) and returning empty for next round
        const u = smoothstep(0.66, 0.94, phase);
        ratio = 1 - u;
        travelSign = -1;
        const nearEnd = 1 - smoothstep(0, 0.09, u);
        const nearStart = smoothstep(0.91, 1, u);
        parkBlend = Math.max(nearStart, nearEnd);
        hasCargo = false;
      } else {
        // Resting briefly at surplus depot before reloading
        ratio = 0;
        travelSign = 0;
        parkBlend = 1;
        hasCargo = false;
      }

      const bob =
        travelSign !== 0 ? Math.sin(now * 0.03) * 1.1 : Math.sin(now * 0.005) * 0.9;
      placeTruck(ratio, travelSign, parkBlend, bob, hasCargo);

      if (supplyBarsRef.current) {
        supplyBarsRef.current.setAttribute("opacity", hasCargo ? "0.45" : "1");
      }

      if (deliverPulseRef.current) {
        if (deliveryPulse > 0 && deliveryPulse < 1) {
          deliverPulseRef.current.setAttribute("r", (13 + deliveryPulse * 18).toFixed(1));
          deliverPulseRef.current.setAttribute("opacity", ((1 - deliveryPulse) * 0.85).toFixed(2));
        } else {
          deliverPulseRef.current.setAttribute("opacity", "0");
        }
      }

      // Ambient blue riders along the right lane
      for (let i = 0; i < 2; i += 1) {
        const dot = ambientRefs.current[i];
        if (!dot) continue;
        const bikePhase = ((now * 0.00014 + i * 0.5) % 1);
        const dist = bikePhase * totalLen;
        const pt = path.getPointAtLength(dist);
        const pt2 = path.getPointAtLength(Math.min(totalLen, dist + 2));
        const len = Math.hypot(pt2.x - pt.x, pt2.y - pt.y) || 1;
        const ox = -((pt2.y - pt.y) / len) * 3.4;
        const oy = ((pt2.x - pt.x) / len) * 3.4;
        dot.setAttribute("transform", `translate(${(pt.x + ox).toFixed(1)}, ${(pt.y + oy).toFixed(1)})`);
      }

      frame = requestAnimationFrame(tick);
    };

    placeTruck(0, 1, 1, 0, true);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div className={styles.dioramaFrame}>
      <span className={styles.dioramaTag}>实时调度演示</span>
      <svg
        className={styles.dioramaSvg}
        viewBox="0 0 440 216"
        role="img"
        aria-label="校园调度路线动画：小蓝拖车从富余站收车沿弯道送达缺车站并掉头返程"
      >
        {/* Scenic campus terrain */}
        <rect x="0" y="0" width="440" height="216" className={styles.sceneTerrain} />

        {/* Coastal water bay along bottom-right */}
        <path
          d="M 218 216 Q 272 190, 342 198 T 440 176 L 440 216 Z"
          className={styles.sceneWater}
        />
        <path
          d="M 262 206 Q 326 196, 412 198"
          className={styles.sceneWave}
        />

        {/* Campus parks */}
        <rect x="18" y="18" width="112" height="72" rx="18" className={styles.scenePark} />
        <rect x="196" y="106" width="84" height="62" rx="18" className={styles.sceneParkAlt} />
        <rect x="306" y="16" width="108" height="52" rx="16" className={styles.scenePark} />

        {/* 2.5D Extruded Campus Landmarks */}
        {[
          { x: 32, y: 30, w: 42, h: 20, accent: false },
          { x: 84, y: 42, w: 34, h: 18, accent: true },
          { x: 214, y: 120, w: 46, h: 22, accent: false },
          { x: 322, y: 26, w: 48, h: 20, accent: true },
          { x: 112, y: 164, w: 44, h: 20, accent: false },
        ].map((b, idx) => (
          <g key={idx}>
            <rect x={b.x + 4} y={b.y + 7} width={b.w} height={b.h} rx="4" className={styles.sceneBldShadow} />
            <rect x={b.x} y={b.y + 4} width={b.w} height={b.h} rx="4" className={styles.sceneBldSide} />
            <rect
              x={b.x}
              y={b.y}
              width={b.w}
              height={b.h}
              rx="2"
              className={b.accent ? styles.sceneBldAccent : styles.sceneBldRoof}
            />
          </g>
        ))}

        {/* Decorative trees */}
        {[
          [146, 44], [274, 48], [182, 168], [398, 152],
        ].map(([tx, ty], idx) => (
          <g key={idx}>
            <circle cx={tx! + 2} cy={ty! + 3} r="6.5" className={styles.sceneTreeShadow} />
            <circle cx={tx} cy={ty} r="6.5" className={styles.sceneTree} />
          </g>
        ))}

        {/* Curved campus road */}
        <path ref={pathRef} d={BRIEFING_ROUTE_D} fill="none" stroke="none" />
        <path d={BRIEFING_ROUTE_D} transform="translate(0, 4)" className={styles.sceneRoadShadow} />
        <path d={BRIEFING_ROUTE_D} className={styles.sceneRoadEdge} />
        <path d={BRIEFING_ROUTE_D} className={styles.sceneRoadFill} />
        <path d={BRIEFING_ROUTE_D} className={styles.sceneRoadFlow} />

        {/* Ambient cruising blue bikes */}
        {[0, 1].map((idx) => (
          <g
            key={idx}
            ref={(el) => {
              ambientRefs.current[idx] = el;
            }}
          >
            <circle r="6" className={styles.sceneBikeGlow} />
            <circle r="3" className={styles.sceneBikeDot} />
          </g>
        ))}

        {/* Station 1: Surplus Pickup */}
        <g transform="translate(56, 154)">
          <circle r="13" className={styles.pinSurplus} />
          <circle r="4.5" className={styles.pinCore} />
          <g ref={supplyBarsRef} className={styles.supplyBars}>
            <path d="M -14 23 V 29 M -8 23 V 29 M -2 23 V 29 M 4 23 V 29 M 10 23 V 29" />
          </g>
          <text y="43" textAnchor="middle" className={styles.pinLabel}>富余收车</text>
        </g>

        {/* Station 2: Mid-campus Hub */}
        <g transform="translate(184, 72)">
          <circle r="11" className={styles.pinMid} />
          <circle r="4" className={styles.pinCore} />
          <text y="-20" textAnchor="middle" className={styles.pinLabel}>主干中转</text>
        </g>

        {/* Station 3: Deficit Delivery */}
        <g transform="translate(384, 96)">
          <circle ref={deliverPulseRef} r="13" opacity="0" className={styles.deliverPulse} />
          <circle r="13" className={styles.pinDeficit} />
          <circle r="4.5" className={styles.pinCore} />
          <text y="34" textAnchor="middle" className={styles.pinLabel}>缺车补给</text>
        </g>

        {/* Hero Xiaolan Dispatch Truck (same craft as CampaignRoadScene, above pins) */}
        <g ref={truckGroupRef} className={styles.truckGroup}>
          <g ref={truckFlipRef}>
            <ellipse cx="0" cy="6.5" rx="17" ry="5.5" className={styles.truckShadow} />
            <rect x="-18" y="-10" width="21" height="13.5" rx="3" className={styles.truckBed} />
            <path ref={cargoRef} d="M -13.5 -6.5 V -1 M -9 -6.5 V -1 M -4.5 -6.5 V -1 M 0 -6.5 V -1" className={styles.truckCargo} />
            <path d="M 3 -7 H 12.5 L 18 -0.5 V 3.5 H 3 Z" className={styles.truckCab} />
            <path d="M 6 -5 H 11.5 L 15 -0.5 H 6 Z" className={styles.truckWindshield} />
            <circle cx="8" cy="-8.5" r="2.1" className={styles.truckBeacon} />
            <circle cx="-10" cy="4" r="3.6" className={styles.truckWheel} />
            <circle cx="10.5" cy="4" r="3.6" className={styles.truckWheel} />
          </g>
        </g>
      </svg>
    </div>
  );
}

/** Compact demand telemetry waveform computed from level demandWindows. */
function DemandWaveChart({ level }: { level: LevelConfig }) {
  const windows = level.demandWindows;
  if (windows.length === 0) return null;
  const span = Math.max(1, level.endMinute - level.startMinute);
  const peakRate = Math.max(1, ...windows.map((window) => window.baseRate));
  const width = 320;
  const height = 42;
  const bars = windows.map((window) => {
    const x1 = Math.max(0, ((window.startMinute - level.startMinute) / span) * width);
    const x2 = Math.min(width, ((window.endMinute - level.startMinute) / span) * width);
    const isNightPrep = window.phaseKind === "night_prep";
    const ratio = isNightPrep ? 0.24 : Math.max(0.18, window.baseRate / peakRate);
    return {
      id: window.id,
      label: window.label,
      rate: window.baseRate,
      x: x1,
      w: Math.max(8, x2 - x1 - 3),
      h: Math.round(ratio * (height - 6)),
      isPeak: !isNightPrep && window.baseRate >= peakRate * 0.85,
      isNightPrep,
    };
  });
  return (
    <div className={styles.waveBox} aria-label="客流时段波形预览">
      <div className={styles.waveHeader}>
        <span>{windows.some((w) => w.phaseKind === "night_prep") ? "跨夜潮汐与预置窗口" : "客流潮汐预测"}</span>
        <small>峰值 {peakRate.toFixed(1)} 人/分</small>
      </div>
      <svg className={styles.waveSvg} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        {bars.map((bar) => (
          <rect
            key={bar.id}
            x={bar.x}
            y={height - bar.h}
            width={bar.w}
            height={bar.h}
            rx="2"
            className={
              bar.isNightPrep
                ? styles.waveBarNightPrep
                : bar.isPeak
                  ? styles.waveBarPeak
                  : styles.waveBar
            }
          >
            <title>
              {bar.isNightPrep
                ? `${bar.label}：零客流预置与补电窗口（可随时跳过至天亮）`
                : `${bar.label}：${bar.rate.toFixed(1)} 人/分`}
            </title>
          </rect>
        ))}
      </svg>
      <div className={styles.waveLabels}>
        <span>{formatGameTime(level.startMinute)}</span>
        <span>{windows.find((w) => w.phaseKind === "night_prep")?.label ?? windows[Math.floor(windows.length / 2)]?.label ?? ""}</span>
        <span>{formatDayTime(level.endMinute, level.startMinute)}</span>
      </div>
    </div>
  );
}

export function LevelBriefing({
  campaignLevel,
  bestStars,
  savedGameMinute,
  backLabel = "返回",
  onBack,
  onStart,
  onStartFresh,
}: LevelBriefingProps) {
  const { level, index, difficulty, accent } = campaignLevel;
  const earnedStars = Math.max(0, Math.min(5, bestStars));
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    audioManager.playSfx("modalOpen");
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  const requestClose = () => {
    if (closing) return;
    audioManager.playSfx("modalClose");
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      setClosing(true);
      closeTimerRef.current = window.setTimeout(() => {
        onBack();
      }, 210);
      return;
    }
    onBack();
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div
      className={`${styles.backdrop} ${closing ? styles.backdropClosing : ""}`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <article
        className={`${styles.modal} ${closing ? styles.modalClosing : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={`第 ${index} 关 ${level.name} 关卡介绍`}
      >
        {/* Top StartMenu-matched dark navy game banner */}
        <header className={styles.header}>
          <div className={styles.headerLeft}>
            <span className={styles.stageBadge} style={{ "--accent": accent } as CSSProperties}>
              {campaignLevel.stageCode || `STAGE ${String(index).padStart(2, "0")}`}
            </span>
            <div className={styles.headerTitles}>
              <h1>{level.name}</h1>
              <div className={styles.headerTags}>
                <span>{difficulty}</span>
                <i />
                <span>{formatShiftRange(level.startMinute, level.endMinute)}</span>
              </div>
            </div>
          </div>

          <div className={styles.headerRight}>
            <div className={styles.stars} role="img" aria-label={`最佳成绩：${earnedStars} / 5 星`}>
              {Array.from({ length: 5 }, (_, star) => (
                <span key={star} className={star < earnedStars ? styles.starEarned : ""}>★</span>
              ))}
            </div>
            <button
              type="button"
              data-sfx="none"
              className={styles.closeBtn}
              onClick={requestClose}
              aria-label={backLabel}
              title={backLabel}
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        </header>

        {/* Scrollable 2-column command briefing body */}
        <div className={styles.body}>
          <div className={styles.visualCol}>
            <BriefingRouteScene />
            <DemandWaveChart level={level} />
          </div>

          <div className={styles.intelCol}>
            <p className={styles.description}>{level.description}</p>

            <section className={styles.goalCard}>
              <span className={styles.goalIcon}><Icon name="flag" size={18} /></span>
              <div>
                <small>核心调度目标</small>
                <strong>{level.tutorial.goal}</strong>
              </div>
            </section>

            <div className={styles.statsGrid}>
              <div>
                <span className={styles.statIcon}><Icon name="coin" size={17} /></span>
                <div>
                  <small>起始资金</small>
                  <strong>¥{level.startingFunds.toLocaleString("zh-CN")}</strong>
                </div>
              </div>
              <div>
                <span className={styles.statIcon}><Icon name="clock" size={17} /></span>
                <div>
                  <small>运营时段</small>
                  <strong>{formatShiftRange(level.startMinute, level.endMinute, "–")}</strong>
                </div>
              </div>
              <div>
                <span className={styles.statIcon}><Icon name="truck" size={17} /></span>
                <div>
                  <small>可用拖车</small>
                  <strong>{level.unit.truckCount} 辆</strong>
                </div>
              </div>
              <div>
                <span className={styles.statIcon}><Icon name="users" size={17} /></span>
                <div>
                  <small>维修人员</small>
                  <strong>{level.unit.workerCount} 名</strong>
                </div>
              </div>
            </div>

            <details className={styles.tipsDetails}>
              <summary>
                <span><Icon name="lightbulb" size={15} />调度要点（{level.tutorial.steps.length} 条）</span>
                <Icon name="chevron" size={16} className={styles.summaryChevron} />
              </summary>
              <ol className={styles.tipList}>
                {level.tutorial.steps.map((tip) => <li key={tip}>{tip}</li>)}
              </ol>
            </details>
          </div>
        </div>

        {/* Pinned StartMenu Command-Pod Footer */}
        <footer className={styles.footer}>
          <div className={styles.footerLeft}>
            {savedGameMinute !== null ? (
              <div className={styles.saveChip}>
                <Icon name="save" size={15} />
                <span>进度 {formatDayTime(savedGameMinute, level.startMinute)}</span>
                <button type="button" onClick={onStartFresh}>重开</button>
              </div>
            ) : (
              <span className={styles.footerHint}>值班派工单 #{String(index).padStart(2, "0")}</span>
            )}
          </div>

          <div className={styles.footerActions}>
            <button type="button" data-sfx="none" className={`mg-btn mg-btn--white ${styles.backBtn}`} onClick={requestClose}>
              {backLabel}
            </button>
            <button type="button" className={`mg-btn ${styles.startBtn}`} data-sfx="task" onClick={onStart}>
              <Icon name="play" size={18} />
              <span>{savedGameMinute !== null ? "继续运营" : "开始运营"}</span>
            </button>
          </div>
        </footer>
      </article>
    </div>
  );
}
