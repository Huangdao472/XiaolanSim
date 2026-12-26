export interface RouteWaypoint {
  index: number;
  x: number;
  y: number;
  mx: number;
  my: number;
  chapter: string;
}

export const DESKTOP_ROUTE_VIEWBOX = { width: 1000, height: 560 };
export const MOBILE_ROUTE_VIEWBOX = { width: 400, height: 1060 };

/**
 * Scenic S-curve waypoints across the campus route (01-09).
 * Desktop uses a wide 1000x560 panorama; mobile uses a vertical 400x1060 winding trail.
 */
export const CAMPAIGN_WAYPOINTS: RouteWaypoint[] = [
  { index: 1, x: 118, y: 146, mx: 112, my: 88, chapter: "启航区" },
  { index: 2, x: 360, y: 98, mx: 288, my: 196, chapter: "启航区" },
  { index: 3, x: 632, y: 112, mx: 112, my: 306, chapter: "启航区" },
  { index: 4, x: 874, y: 162, mx: 288, my: 418, chapter: "核心动脉" },
  { index: 5, x: 742, y: 312, mx: 112, my: 530, chapter: "核心动脉" },
  { index: 6, x: 468, y: 288, mx: 288, my: 642, chapter: "核心动脉" },
  { index: 7, x: 166, y: 312, mx: 112, my: 754, chapter: "进阶海岸" },
  { index: 8, x: 376, y: 454, mx: 288, my: 866, chapter: "进阶海岸" },
  { index: 9, x: 736, y: 448, mx: 200, my: 974, chapter: "进阶海岸" },
];

export const CHAPTER_ONE_WAYPOINTS: RouteWaypoint[] = [
  { index: 1, x: 100, y: 344, mx: 112, my: 98, chapter: "第一章" },
  { index: 2, x: 260, y: 174, mx: 288, my: 220, chapter: "第一章" },
  { index: 3, x: 420, y: 348, mx: 112, my: 342, chapter: "第一章" },
  { index: 4, x: 580, y: 174, mx: 288, my: 464, chapter: "第一章" },
  { index: 5, x: 740, y: 348, mx: 112, my: 586, chapter: "第一章" },
  { index: 6, x: 900, y: 186, mx: 288, my: 708, chapter: "第一章" },
];

export const CHAPTER_TWO_WAYPOINTS: RouteWaypoint[] = [
  { index: 7, x: 100, y: 186, mx: 112, my: 98, chapter: "第二章" },
  { index: 8, x: 260, y: 348, mx: 288, my: 220, chapter: "第二章" },
  { index: 9, x: 420, y: 174, mx: 112, my: 342, chapter: "第二章" },
  { index: 10, x: 580, y: 348, mx: 288, my: 464, chapter: "第二章" },
  { index: 11, x: 740, y: 174, mx: 112, my: 586, chapter: "第二章" },
  { index: 12, x: 900, y: 344, mx: 288, my: 708, chapter: "第二章" },
];

export function waypointsForChapter(chapter: 1 | 2): RouteWaypoint[] {
  return chapter === 1 ? CHAPTER_ONE_WAYPOINTS : CHAPTER_TWO_WAYPOINTS;
}

export function waypointForLevel(levelIndex: number, chapter?: 1 | 2): RouteWaypoint {
  const pool = chapter ? waypointsForChapter(chapter) : CAMPAIGN_WAYPOINTS;
  return (
    pool.find((point) => point.index === levelIndex) ??
    pool[Math.max(0, Math.min(pool.length - 1, levelIndex - 1))]!
  );
}

export interface RouteSegmentPath {
  fromIndex: number;
  toIndex: number;
  d: string;
}

/**
 * Unit tangent & incoming/outgoing handle lengths at each desktop waypoint so
 * consecutive cubic Beziers join with exact C1 tangent continuity (zero kinks).
 */
const DESKTOP_TANGENTS: Array<{ tx: number; ty: number; inLen: number; outLen: number }> = [
  { tx: 0.96, ty: -0.28, inLen: 0, outLen: 98 },
  { tx: 1, ty: 0, inLen: 102, outLen: 112 },
  { tx: 0.98, ty: 0.2, inLen: 106, outLen: 96 },
  { tx: 0.82, ty: 0.57, inLen: 84, outLen: 96 },
  { tx: -0.99, ty: -0.14, inLen: 146, outLen: 108 },
  { tx: -1, ty: 0, inLen: 110, outLen: 118 },
  { tx: -0.92, ty: 0.39, inLen: 86, outLen: 114 },
  { tx: 0.99, ty: -0.14, inLen: 152, outLen: 132 },
  { tx: 0.99, ty: 0.14, inLen: 132, outLen: 0 },
];

function fmt(value: number) {
  return Math.round(value * 10) / 10;
}

/**
 * Builds C1-continuous cubic Bezier road segments connecting consecutive waypoints,
 * with wide scenic hairpin turns on row reversals for desktop and gentle S-bends on mobile.
 */
export function buildCampaignRouteSegments(
  waypoints: RouteWaypoint[],
  mode: "desktop" | "mobile",
): RouteSegmentPath[] {
  const segments: RouteSegmentPath[] = [];
  const pts = waypoints.map((item) => ({
    index: item.index,
    x: mode === "desktop" ? item.x : item.mx,
    y: mode === "desktop" ? item.y : item.my,
  }));

  const isDesktopWave =
    mode === "desktop" &&
    pts.length >= 2 &&
    pts.every((pt, idx) => idx === 0 || pt.x > pts[idx - 1]!.x + 40);

  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    let d: string;

    if (mode === "desktop") {
      if (isDesktopWave) {
        // 水平切线三次贝塞尔拟合正弦函数波浪（峰谷平滑无折角）
        const dx = (b.x - a.x) * 0.44;
        d = `M ${a.x} ${a.y} C ${fmt(a.x + dx)} ${a.y}, ${fmt(b.x - dx)} ${b.y}, ${b.x} ${b.y}`;
      } else {
        const ta = DESKTOP_TANGENTS[i];
        const tb = DESKTOP_TANGENTS[i + 1];
        if (ta && tb) {
          const c1x = a.x + ta.tx * ta.outLen;
          const c1y = a.y + ta.ty * ta.outLen;
          const c2x = b.x - tb.tx * tb.inLen;
          const c2y = b.y - tb.ty * tb.inLen;
          d = `M ${a.x} ${a.y} C ${fmt(c1x)} ${fmt(c1y)}, ${fmt(c2x)} ${fmt(c2y)}, ${b.x} ${b.y}`;
        } else {
          const dx = (b.x - a.x) * 0.44;
          d = `M ${a.x} ${a.y} C ${fmt(a.x + dx)} ${a.y}, ${fmt(b.x - dx)} ${b.y}, ${b.x} ${b.y}`;
        }
      }
    } else {
      const dy = (b.y - a.y) * 0.55;
      d = `M ${a.x} ${a.y} C ${a.x} ${fmt(a.y + dy)}, ${b.x} ${fmt(b.y - dy)}, ${b.x} ${b.y}`;
    }

    segments.push({ fromIndex: a.index, toIndex: b.index, d });
  }

  return segments;
}

export function combineRoutePath(segments: RouteSegmentPath[]): string {
  if (segments.length === 0) return "";
  return segments
    .map((segment, index) => (index === 0 ? segment.d : segment.d.replace(/^M\s+[\d.-]+\s+[\d.-]+\s*/, "")))
    .join(" ");
}
