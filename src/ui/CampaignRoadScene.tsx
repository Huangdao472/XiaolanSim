import { useEffect, useRef, useState } from "react";
import {
  buildCampaignRouteSegments,
  CAMPAIGN_WAYPOINTS,
  combineRoutePath,
  DESKTOP_ROUTE_VIEWBOX,
  MOBILE_ROUTE_VIEWBOX,
  type RouteWaypoint,
} from "./campaignRouteLayout";
import styles from "./CampaignRoadScene.module.css";

interface CampaignRoadSceneProps {
  activeIndex: number;
  unlockedCount: number;
  totalLevels: number;
  waypointsOverride?: RouteWaypoint[];
}

const AMBIENT_BIKE_COUNT = 4;
const PORTRAIT_MEDIA = "(max-width: 760px), (orientation: portrait)";

export function CampaignRoadScene({
  activeIndex,
  unlockedCount,
  totalLevels,
  waypointsOverride,
}: CampaignRoadSceneProps) {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(PORTRAIT_MEDIA).matches
      : false,
  );
  const masterPathRef = useRef<SVGPathElement>(null);
  const segmentRefs = useRef<Array<SVGPathElement | null>>([]);
  const vehicleRef = useRef<SVGGElement>(null);
  const vehicleFlipRef = useRef<SVGGElement>(null);
  const ambientRefs = useRef<Array<SVGGElement | null>>([]);

  const animStateRef = useRef({
    initialized: false,
    mode: "" as string,
    currentLen: 0,
    targetLen: 0,
    facingLeft: false,
    stationLengths: [] as number[],
    totalLen: 1,
    unlockedLen: 0,
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(PORTRAIT_MEDIA);
    const sync = () => setIsMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  const mode = isMobile ? "mobile" : "desktop";
  const viewBox = isMobile ? MOBILE_ROUTE_VIEWBOX : DESKTOP_ROUTE_VIEWBOX;
  const waypoints = waypointsOverride ?? CAMPAIGN_WAYPOINTS.slice(0, Math.max(1, totalLevels));
  const segments = buildCampaignRouteSegments(waypoints, mode);
  const masterD = combineRoutePath(segments);
  const activePos = Math.max(1, waypoints.findIndex((wp) => wp.index === activeIndex) + 1);
  const clampedActive = Math.max(1, Math.min(waypoints.length, waypointsOverride ? activePos : activeIndex));
  const clampedUnlocked = Math.max(0, Math.min(waypoints.length, unlockedCount));

  useEffect(() => {
    const path = masterPathRef.current;
    if (!path || typeof path.getTotalLength !== "function") return;

    const lengths: number[] = [0];
    let running = 0;
    for (let i = 0; i < segments.length; i += 1) {
      const segEl = segmentRefs.current[i];
      const segLen = segEl && typeof segEl.getTotalLength === "function" ? segEl.getTotalLength() : 100;
      running += segLen;
      lengths.push(running);
    }
    const totalLen = Math.max(1, path.getTotalLength());
    const scale = running > 0 ? totalLen / running : 1;
    const stationLengths = lengths.map((value) => Math.min(totalLen, value * scale));

    const targetLen = stationLengths[clampedActive - 1] ?? 0;
    const unlockedLen = stationLengths[clampedUnlocked - 1] ?? 0;
    const state = animStateRef.current;
    state.stationLengths = stationLengths;
    state.totalLen = totalLen;
    state.unlockedLen = unlockedLen;
    state.targetLen = targetLen;

    if (!state.initialized || state.mode !== mode || state.stationLengths.length !== stationLengths.length) {
      state.currentLen = targetLen;
      state.initialized = true;
      state.mode = mode;
      const initAhead = path.getPointAtLength(Math.min(totalLen, targetLen + 2));
      const initBehind = path.getPointAtLength(Math.max(0, targetLen - 2));
      state.facingLeft = initAhead.x - initBehind.x < -0.05;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

    const placeVehicle = (length: number, bobOffset = 0, parkBlend = 0, travelSign = 0) => {
      const group = vehicleRef.current;
      const flip = vehicleFlipRef.current;
      if (!group) return;
      const clamped = Math.max(0, Math.min(totalLen, length));
      const p = path.getPointAtLength(clamped);
      const ahead = path.getPointAtLength(Math.min(totalLen, clamped + 2));
      const behind = path.getPointAtLength(Math.max(0, clamped - 2));
      const sign = travelSign === 0 ? 1 : travelSign;
      const vx = (ahead.x - behind.x) * sign;
      const vy = (ahead.y - behind.y) * sign;
      if (travelSign !== 0 && Math.abs(vx) > 0.12) {
        state.facingLeft = vx < 0;
      }
      const facingLeft = state.facingLeft;
      const roadDeg = facingLeft
        ? (Math.atan2(-vy, Math.max(0.001, -vx)) * 180) / Math.PI
        : (Math.atan2(vy, Math.max(0.001, vx)) * 180) / Math.PI;
      const clampedRoadDeg = Math.max(-78, Math.min(78, roadDeg));
      const displayDeg = clampedRoadDeg * (1 - parkBlend);
      const liftY = -6 - parkBlend * 48 + bobOffset;
      group.setAttribute(
        "transform",
        `translate(${p.x.toFixed(1)}, ${(p.y + liftY).toFixed(1)}) rotate(${displayDeg.toFixed(1)})`,
      );
      if (flip) {
        flip.setAttribute("transform", facingLeft ? "scale(-1, 1)" : "scale(1, 1)");
      }
    };

    if (reducedMotion) {
      state.currentLen = targetLen;
      const ahead = path.getPointAtLength(Math.min(totalLen, targetLen + 2));
      const behind = path.getPointAtLength(Math.max(0, targetLen - 2));
      if (Math.abs(ahead.x - behind.x) > 0.12) {
        state.facingLeft = ahead.x - behind.x < 0;
      }
      placeVehicle(targetLen, 0, 1, 0);
      return;
    }

    let frame = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const diff = state.targetLen - state.currentLen;
      const travelSign = Math.abs(diff) > 0.6 ? Math.sign(diff) : 0;
      if (Math.abs(diff) > 0.6) {
        const step = travelSign * Math.min(Math.abs(diff), Math.max(130, Math.abs(diff) * 6.5) * dt);
        state.currentLen += step;
      } else {
        state.currentLen = state.targetLen;
      }

      const distToTarget = Math.abs(state.targetLen - state.currentLen);
      const moving = distToTarget > 1.5;
      const parkBlend = Math.max(0, Math.min(1, 1 - distToTarget / 42));
      const smoothPark = parkBlend * parkBlend * (3 - 2 * parkBlend);
      const bob = moving ? Math.sin(now * 0.028) * 1.4 : Math.sin(now * 0.0045) * 1.1;
      placeVehicle(state.currentLen, bob, smoothPark, travelSign);

      const activeSpan = state.unlockedLen;
      for (let i = 0; i < AMBIENT_BIKE_COUNT; i += 1) {
        const dot = ambientRefs.current[i];
        if (!dot) continue;
        if (activeSpan < 40) {
          dot.setAttribute("opacity", "0");
          continue;
        }
        const phase = (now * 0.000085 + i / AMBIENT_BIKE_COUNT) % 1;
        const dist = phase * activeSpan;
        const pt = path.getPointAtLength(dist);
        const pt2 = path.getPointAtLength(Math.min(activeSpan, dist + 2));
        const len = Math.hypot(pt2.x - pt.x, pt2.y - pt.y) || 1;
        const ox = -((pt2.y - pt.y) / len) * 3.8;
        const oy = ((pt2.x - pt.x) / len) * 3.8;
        dot.setAttribute("opacity", "1");
        dot.setAttribute("transform", `translate(${(pt.x + ox).toFixed(1)}, ${(pt.y + oy).toFixed(1)})`);
      }

      frame = requestAnimationFrame(tick);
    };

    const initialDiff = state.targetLen - state.currentLen;
    const initialDist = Math.abs(initialDiff);
    const initialTravelSign = initialDist > 0.6 ? Math.sign(initialDiff) : 0;
    const initialPark = Math.max(0, Math.min(1, 1 - initialDist / 42));
    placeVehicle(state.currentLen, 0, initialPark, initialTravelSign);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [clampedActive, clampedUnlocked, mode, segments.length]);

  const unlockedSegments = segments.filter((_, index) => index + 1 < clampedUnlocked);
  const lockedSegments = segments.filter((_, index) => index + 1 >= clampedUnlocked);
  const unlockedD = combineRoutePath(unlockedSegments);
  const lockedD = combineRoutePath(lockedSegments);
  const bridgeSegment = mode === "desktop" && segments.length > 7 ? segments[7] : null;

  return (
    <>
      <svg
        className={styles.scene}
        viewBox={`0 0 ${viewBox.width} ${viewBox.height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <rect x="0" y="0" width={viewBox.width} height={viewBox.height} className={styles.terrainLand} />

        {mode === "desktop" ? (
          <>
            <path
              d="M 0 560 L 0 492 Q 160 470, 290 500 Q 430 534, 575 496 Q 740 456, 885 480 L 1000 462 L 1000 560 Z"
              className={styles.seaWater}
            />
            <path
              d="M 410 518 Q 520 502, 635 516 T 870 508 M 90 532 Q 210 518, 330 534"
              className={styles.seaFoam}
            />

            <rect x="34" y="42" width="198" height="142" rx="34" className={styles.parkPatch} />
            <rect x="435" y="168" width="235" height="94" rx="28" className={styles.parkPatchAlt} />
            <rect x="786" y="218" width="166" height="136" rx="32" className={styles.parkPatch} />
            <rect x="52" y="340" width="170" height="106" rx="28" className={styles.parkPatchAlt} />

            <g transform="translate(88, 376)">
              <rect x="0" y="0" width="94" height="48" rx="24" className={styles.trackOval} />
              <rect x="11" y="10" width="72" height="28" rx="14" className={styles.trackInner} />
            </g>

            {[
              { x: 48, y: 60, w: 54, h: 28, accent: false },
              { x: 224, y: 42, w: 66, h: 30, accent: true },
              { x: 480, y: 38, w: 72, h: 34, accent: false },
              { x: 752, y: 46, w: 64, h: 32, accent: true },
              { x: 274, y: 186, w: 76, h: 34, accent: false },
              { x: 562, y: 182, w: 68, h: 32, accent: true },
              { x: 874, y: 244, w: 64, h: 36, accent: false },
              { x: 590, y: 356, w: 78, h: 32, accent: true },
              { x: 838, y: 374, w: 62, h: 30, accent: false },
            ].map((b, idx) => (
              <g key={idx}>
                <rect x={b.x + 6} y={b.y + 11} width={b.w} height={b.h} rx="7" className={styles.buildingShadow} />
                <rect x={b.x} y={b.y + 6} width={b.w} height={b.h} rx="7" className={styles.buildingSide} />
                <rect
                  x={b.x}
                  y={b.y}
                  width={b.w}
                  height={b.h}
                  rx="7"
                  className={b.accent ? styles.buildingAccentRoof : styles.buildingRoof}
                />
              </g>
            ))}

            {[
              [208, 174], [456, 232], [656, 206], [806, 332], [244, 412], [516, 404], [912, 114],
            ].map(([tx, ty], idx) => (
              <g key={idx}>
                <circle cx={tx! + 3} cy={ty! + 4} r="10" className={styles.treeShadow} />
                <circle cx={tx} cy={ty} r="10" className={styles.treeCrown} />
              </g>
            ))}
          </>
        ) : (
          <>
            {/* 竖屏校园风景：草坪分区 + 操场 + 2.5D 建筑 + 海岸线 */}
            <path
              d="M 0 1060 L 0 946 Q 105 908, 210 942 T 400 918 L 400 1060 Z"
              className={styles.seaWater}
            />
            <path d="M 36 1006 Q 170 986, 356 1008 M 96 1032 Q 210 1020, 326 1034" className={styles.seaFoam} />

            <rect x="20" y="34" width="152" height="114" rx="28" className={styles.parkPatch} />
            <rect x="228" y="214" width="150" height="118" rx="28" className={styles.parkPatchAlt} />
            <rect x="18" y="446" width="156" height="122" rx="28" className={styles.parkPatch} />
            <rect x="226" y="672" width="152" height="120" rx="28" className={styles.parkPatchAlt} />

            {/* 迷你校园操场 */}
            <g transform="translate(248, 248)">
              <rect x="0" y="0" width="96" height="48" rx="24" className={styles.trackOval} />
              <rect x="12" y="10" width="72" height="28" rx="14" className={styles.trackInner} />
            </g>

            {/* 竖屏 2.5D 校园地标 */}
            {[
              { x: 266, y: 84, w: 68, h: 30, accent: true },
              { x: 34, y: 238, w: 62, h: 28, accent: false },
              { x: 274, y: 492, w: 72, h: 32, accent: true },
              { x: 274, y: 742, w: 66, h: 30, accent: false },
              { x: 36, y: 836, w: 74, h: 32, accent: true },
            ].map((b, idx) => (
              <g key={idx}>
                <rect x={b.x + 5} y={b.y + 9} width={b.w} height={b.h} rx="7" className={styles.buildingShadow} />
                <rect x={b.x} y={b.y + 5} width={b.w} height={b.h} rx="7" className={styles.buildingSide} />
                <rect
                  x={b.x}
                  y={b.y}
                  width={b.w}
                  height={b.h}
                  rx="7"
                  className={b.accent ? styles.buildingAccentRoof : styles.buildingRoof}
                />
              </g>
            ))}

            {[
              [48, 168], [354, 152], [354, 352], [354, 466], [352, 578], [56, 706], [344, 818],
            ].map(([tx, ty], idx) => (
              <g key={idx}>
                <circle cx={tx! + 3} cy={ty! + 4} r="10" className={styles.treeShadow} />
                <circle cx={tx} cy={ty} r="10" className={styles.treeCrown} />
              </g>
            ))}

            {/* 章节区域轻标签（放置在 S 弯对侧留白处且位于景物之上，绝不遮挡节点） */}
            <g className={styles.zoneBanner}>
              <rect x="248" y="34" width="126" height="26" rx="13" className={styles.zonePill} />
              <text x="311" y="51" textAnchor="middle" className={styles.zoneText}>校园启航区</text>

              <rect x="20" y="420" width="128" height="26" rx="13" className={styles.zonePill} />
              <text x="84" y="437" textAnchor="middle" className={styles.zoneText}>教学主干道</text>

              <rect x="20" y="640" width="128" height="26" rx="13" className={styles.zonePill} />
              <text x="84" y="657" textAnchor="middle" className={styles.zoneText}>海滨环校线</text>
            </g>
          </>
        )}

        {bridgeSegment && (
          <g>
            <path d={bridgeSegment.d} className={styles.bridgeDeck} />
          </g>
        )}

        <path ref={masterPathRef} d={masterD} fill="none" stroke="none" />
        {segments.map((segment, index) => (
          <path
            key={`measure-${segment.fromIndex}-${segment.toIndex}`}
            ref={(el) => {
              segmentRefs.current[index] = el;
            }}
            d={segment.d}
            fill="none"
            stroke="none"
          />
        ))}

        <path d={masterD} transform="translate(0, 6)" className={styles.roadShadow} />

        {lockedD && (
          <g>
            <path d={lockedD} className={styles.roadLockedBase} />
            <path d={lockedD} className={styles.roadLockedDash} />
          </g>
        )}

        {unlockedD && (
          <g>
            <path d={unlockedD} className={styles.roadUnlockedEdge} />
            <path d={unlockedD} className={styles.roadUnlockedFill} />
            <path d={unlockedD} className={styles.roadUnlockedFlow} />
          </g>
        )}

        {lockedSegments[0] && waypoints[clampedUnlocked - 1] && waypoints[clampedUnlocked] && (
          <g
            transform={`translate(${
              mode === "desktop"
                ? (waypoints[clampedUnlocked - 1]!.x + waypoints[clampedUnlocked]!.x) / 2
                : (waypoints[clampedUnlocked - 1]!.mx + waypoints[clampedUnlocked]!.mx) / 2
            }, ${
              mode === "desktop"
                ? (waypoints[clampedUnlocked - 1]!.y + waypoints[clampedUnlocked]!.y) / 2 - 4
                : (waypoints[clampedUnlocked - 1]!.my + waypoints[clampedUnlocked]!.my) / 2 - 4
            })`}
          >
            <polygon points="0,-10 7,5 -7,5" className={styles.coneBody} />
          </g>
        )}

        {Array.from({ length: AMBIENT_BIKE_COUNT }, (_, idx) => (
          <g
            key={idx}
            ref={(el) => {
              ambientRefs.current[idx] = el;
            }}
            opacity="0"
          >
            <circle r="8" className={styles.ambientBikeGlow} />
            <circle r="4" className={styles.ambientBikeDot} />
          </g>
        ))}
      </svg>

      <svg
        className={styles.vehicleOverlay}
        viewBox={`0 0 ${viewBox.width} ${viewBox.height}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <g ref={vehicleRef} className={styles.vehicleGroup}>
          <g ref={vehicleFlipRef}>
            <ellipse cx="0" cy="7.5" rx="20" ry="6.8" className={styles.vehicleShadow} />
            <rect x="-21" y="-11.5" width="25" height="15.5" rx="4" className={styles.truckBed} />
            <path d="M -15.5 -7.5 V -1 M -10.5 -7.5 V -1 M -5.5 -7.5 V -1 M -0.5 -7.5 V -1" className={styles.truckCargo} />
            <path d="M 4 -8.5 H 14.5 L 21 -1 V 4 H 4 Z" className={styles.truckCab} />
            <path d="M 7 -6.5 H 13.5 L 17.5 -1 H 7 Z" className={styles.truckWindshield} />
            <circle cx="9.5" cy="-10" r="2.6" className={styles.truckBeacon} />
            <circle cx="-11.5" cy="4.5" r="4.2" className={styles.truckWheel} />
            <circle cx="12.5" cy="4.5" r="4.2" className={styles.truckWheel} />
          </g>
        </g>
      </svg>
    </>
  );
}
