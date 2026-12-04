import type { LevelConfig } from "../types/game";
import styles from "./WorkshopMapPreview.module.css";

export function WorkshopMapPreview({
  level,
  className,
  fitContent = true,
}: {
  level: LevelConfig;
  className?: string;
  fitContent?: boolean;
}) {
  const { width, height } = level.coordinateSystem;
  const contentPoints = [
    ...level.stations.map((station) => station.position),
    ...level.edges.flatMap((edge) => edge.points),
    ...(level.decorations ?? []).flatMap((item) => {
      const angle = item.rotation ?? 0;
      const centered = item.type === "water" || item.rotationOrigin === "center";
      const pivot = centered
        ? { x: item.x + item.width / 2, y: item.y + item.height / 2 }
        : { x: item.x, y: item.y };
      return [
        { x: item.x, y: item.y },
        { x: item.x + item.width, y: item.y },
        { x: item.x, y: item.y + item.height },
        { x: item.x + item.width, y: item.y + item.height },
      ].map((point) => ({
        x: pivot.x + (point.x - pivot.x) * Math.cos(angle) - (point.y - pivot.y) * Math.sin(angle),
        y: pivot.y + (point.x - pivot.x) * Math.sin(angle) + (point.y - pivot.y) * Math.cos(angle),
      }));
    }),
  ];
  const contentBounds = contentPoints.length > 0
    ? {
        left: Math.min(...contentPoints.map((point) => point.x)),
        top: Math.min(...contentPoints.map((point) => point.y)),
        right: Math.max(...contentPoints.map((point) => point.x)),
        bottom: Math.max(...contentPoints.map((point) => point.y)),
      }
    : { left: 0, top: 0, right: width, bottom: height };
  const contentWidth = Math.max(1, contentBounds.right - contentBounds.left);
  const contentHeight = Math.max(1, contentBounds.bottom - contentBounds.top);
  const padding = fitContent ? Math.max(30, Math.max(contentWidth, contentHeight) * 0.06) : 30;
  const detailScale = Math.max(0.65, Math.min(2.6, Math.max(contentWidth, contentHeight) / 1200));
  const viewBox = fitContent
    ? `${contentBounds.left - padding} ${contentBounds.top - padding} ${contentWidth + padding * 2} ${contentHeight + padding * 2}`
    : `-30 -30 ${width + 60} ${height + 60}`;
  const backgroundBounds = fitContent
    ? {
        x: contentBounds.left - padding,
        y: contentBounds.top - padding,
        width: contentWidth + padding * 2,
        height: contentHeight + padding * 2,
      }
    : { x: -30, y: -30, width: width + 60, height: height + 60 };
  return (
    <svg
      className={`${styles.preview}${className ? ` ${className}` : ""}`}
      viewBox={viewBox}
      role="img"
      aria-label={`${level.name}地图示意图`}
    >
      <rect {...backgroundBounds} fill="var(--panel-soft)" />
      {level.decorations?.map((item) => {
        const shape = item.shape ?? (item.type === "water" ? "ellipse" : "rectangle");
        const fill =
          item.type === "water"
            ? "var(--mint-pale)"
            : item.type === "park"
              ? "var(--line)"
              : "var(--line-strong)";
        const rotation = ((item.rotation ?? 0) * 180) / Math.PI;
        const cx = item.x + item.width / 2;
        const cy = item.y + item.height / 2;
        const centered = item.type === "water" || item.rotationOrigin === "center";
        const pivotX = centered ? cx : item.x;
        const pivotY = centered ? cy : item.y;
        const transform = `rotate(${rotation} ${pivotX} ${pivotY})`;
        return shape === "ellipse" ? (
          <ellipse
            key={item.id}
            cx={cx}
            cy={cy}
            rx={item.width / 2}
            ry={item.height / 2}
            transform={transform}
            fill={fill}
          />
        ) : shape === "triangle" ? (
          <polygon
            key={item.id}
            points={`${cx},${item.y} ${item.x + item.width},${item.y + item.height} ${item.x},${item.y + item.height}`}
            transform={transform}
            fill={fill}
          />
        ) : (
          <rect
            key={item.id}
            x={item.x}
            y={item.y}
            width={item.width}
            height={item.height}
            transform={transform}
            fill={fill}
          />
        );
      })}
      {level.edges.map((edge) => (
        <polyline
          key={edge.id}
          points={edge.points.map((point) => `${point.x},${point.y}`).join(" ")}
          fill="none"
          stroke="var(--ink-muted)"
          strokeWidth={(edge.arterial ? 7 : 4) * detailScale}
          strokeLinejoin="round"
        />
      ))}
      {level.stations.map((station) => (
        <g key={station.id}>
          <circle
            cx={station.position.x}
            cy={station.position.y}
            r={(station.isIntersection ? 6 : 11) * detailScale}
            fill={station.isIntersection ? "var(--panel-soft)" : "var(--surface)"}
            stroke="var(--teal)"
            strokeWidth={(station.isIntersection ? 3 : 4) * detailScale}
          />
          <title>{station.name}</title>
        </g>
      ))}
    </svg>
  );
}
