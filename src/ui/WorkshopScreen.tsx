import { useEffect, useRef, useState } from "react";
import { loadWorkshopActivity, officialWorkshopMaps, recordWorkshopDownload, toggleWorkshopFavorite, WORKSHOP_STORAGE_KEY, type WorkshopActivity, type WorkshopMap } from "../content/workshop";
import { formatGameTime } from "../lib/format";
import type { LevelConfig } from "../types/game";
import { Icon } from "./Icons";
import styles from "./WorkshopScreen.module.css";

function FavoriteIcon({ filled = false }: { filled?: boolean }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1 6.2-5.6-3-5.6 3 1-6.2-4.5-4.4 6.3-.9Z" /></svg>;
}

export function WorkshopMapPreview({ level, className, fitContent = false }: { level: LevelConfig; className?: string; fitContent?: boolean }) {
  const { width, height } = level.coordinateSystem;
  const contentPoints = [
    ...level.stations.map((station) => station.position),
    ...level.edges.flatMap((edge) => edge.points),
    ...(level.decorations ?? []).flatMap((item) => {
      const angle = item.rotation ?? 0;
      const pivot = item.type === "water"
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
  const viewBox = fitContent
    ? `${contentBounds.left - padding} ${contentBounds.top - padding} ${contentWidth + padding * 2} ${contentHeight + padding * 2}`
    : `-30 -30 ${width + 60} ${height + 60}`;
  const backgroundBounds = fitContent
    ? { x: contentBounds.left - padding, y: contentBounds.top - padding, width: contentWidth + padding * 2, height: contentHeight + padding * 2 }
    : { x: -30, y: -30, width: width + 60, height: height + 60 };
  return <svg className={`${styles.preview}${className ? ` ${className}` : ""}`} viewBox={viewBox} role="img" aria-label={`${level.name}地图示意图`}>
    <rect {...backgroundBounds} fill="var(--panel-soft)" />
    {level.decorations?.map((item) => {
      const shape = item.shape ?? (item.type === "water" ? "ellipse" : "rectangle");
      const fill = item.type === "water" ? "var(--mint-pale)" : item.type === "park" ? "var(--line)" : "var(--line-strong)";
      const rotation = (item.rotation ?? 0) * 180 / Math.PI;
      const cx = item.x + item.width / 2;
      const cy = item.y + item.height / 2;
      return shape === "ellipse"
        ? <ellipse key={item.id} cx={cx} cy={cy} rx={item.width / 2} ry={item.height / 2} transform={`rotate(${rotation} ${cx} ${cy})`} fill={fill} />
        : shape === "triangle"
          ? <polygon key={item.id} points={`${cx},${item.y} ${item.x + item.width},${item.y + item.height} ${item.x},${item.y + item.height}`} transform={`rotate(${rotation} ${cx} ${cy})`} fill={fill} />
          : <rect key={item.id} x={item.x} y={item.y} width={item.width} height={item.height} transform={`rotate(${rotation} ${item.x} ${item.y})`} fill={fill} />;
    })}
    {level.edges.map((edge) => <polyline key={edge.id} points={edge.points.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke="var(--ink-muted)" strokeWidth={edge.arterial ? 7 : 4} strokeLinejoin="round" />)}
    {level.stations.map((station) => <g key={station.id}><circle cx={station.position.x} cy={station.position.y} r={station.isIntersection ? 6 : 11} fill={station.isIntersection ? "var(--panel-soft)" : "var(--surface)"} stroke="var(--teal)" strokeWidth={station.isIntersection ? 3 : 4} /><title>{station.name}</title></g>)}
  </svg>;
}

export function WorkshopScreen({ onBack, onOpenEditor, onPlaytest }: {
  onBack: () => void;
  onOpenEditor: (level?: LevelConfig) => void;
  onPlaytest: (level: LevelConfig) => void;
}) {
  const [selected, setSelected] = useState<WorkshopMap | null>(null);
  const [activity, setActivity] = useState(loadWorkshopActivity);
  const [notice, setNotice] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const previousSelection = useRef<string | null>(null);
  useEffect(() => {
    if (selected) {
      previousSelection.current = selected.id;
      headingRef.current?.focus();
    } else if (previousSelection.current) {
      cardRefs.current[previousSelection.current]?.focus();
    }
  }, [selected]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && selected) setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]);

  const commit = (next: WorkshopActivity) => {
    setActivity(next);
    try { localStorage.setItem(WORKSHOP_STORAGE_KEY, JSON.stringify(next)); }
    catch { setNotice("本机存储不可用，收藏与下载次数暂存于本次浏览。"); }
  };
  const download = (map: WorkshopMap) => {
    let url: string | undefined;
    try {
      url = URL.createObjectURL(new Blob([JSON.stringify(map.level, null, 2) + "\n"], { type: "application/json" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${map.level.name}.json`;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      setNotice("已发起 JSON 下载，下载次数仅记录本机操作。");
      commit(recordWorkshopDownload(activity, map.id));
    } catch { setNotice("无法发起下载，请稍后重试。"); }
    finally { if (url) setTimeout(() => URL.revokeObjectURL(url!), 1000); }
  };
  const stats = (map: WorkshopMap) => <div className={styles.stats}>
    <span title={`创建者：${map.creator.name}`} aria-label={`创建者：${map.creator.name}`}><Icon name="users" size={16} />{map.creator.name}</span>
    <span title="本机下载次数" aria-label={`本机下载次数：${activity.downloads[map.id] ?? 0}`}><Icon name="download" size={16} />{activity.downloads[map.id] ?? 0}</span>
    <span title="本机收藏数" aria-label={`本机收藏数：${activity.favorites.includes(map.id) ? 1 : 0}`}><FavoriteIcon filled={activity.favorites.includes(map.id)} />{activity.favorites.includes(map.id) ? 1 : 0}</span>
  </div>;

  return <main className={`${styles.screen} ${selected ? styles.detailScreen : ""}`}>
    <header className={styles.header}>
      <button className={styles.back} type="button" aria-label={selected ? "返回创意工坊" : "返回主菜单"} onClick={() => selected ? setSelected(null) : onBack()}><Icon name="arrow" size={22} /></button>
      <div><small>校园地图</small><h1>创意工坊</h1></div>
    </header>
    {selected ? <article className={styles.detail}>
      <WorkshopMapPreview level={selected.level} />
      <div className={styles.detailBody}>
        <span className={styles.badge}>官方示例</span>
        <h2 tabIndex={-1} ref={headingRef}>{selected.level.name}</h2>
        {stats(selected)}
        <p>{selected.level.description}</p>
        <div className={styles.facts}>
          <span aria-label={`运营时间：${formatGameTime(selected.level.startMinute)}至${formatGameTime(selected.level.endMinute)}`}><Icon name="clock" />{formatGameTime(selected.level.startMinute)} — {formatGameTime(selected.level.endMinute)}</span>
          <span aria-label={`初始资金：${selected.level.startingFunds}`}><Icon name="coin" />{selected.level.startingFunds.toLocaleString("zh-CN")}</span>
          <span aria-label={`站点数量：${selected.level.stations.length}`}><Icon name="map" />{selected.level.stations.length}</span>
        </div>
        <p className={styles.note}>示例来源：{selected.sampleSource}。只读精选地图；下载 JSON 后可在编辑器导入修改。统计仅反映本机操作。</p>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => onPlaytest(selected.level)}><Icon name="play" />一键试玩</button>
          <button type="button" onClick={() => onOpenEditor(selected.level)}><Icon name="build" />在编辑器中打开</button>
          <button type="button" onClick={() => download(selected)}><Icon name="download" />下载 JSON</button>
          <button type="button" aria-pressed={activity.favorites.includes(selected.id)} onClick={() => commit(toggleWorkshopFavorite(activity, selected.id))}><FavoriteIcon filled={activity.favorites.includes(selected.id)} />{activity.favorites.includes(selected.id) ? "已收藏" : "收藏"}</button>
        </div>
      </div>
    </article> : <>
      <button type="button" className={styles.editor} onClick={() => onOpenEditor()}><span className={styles.editorIcon}><Icon name="build" size={38} /></span><span><strong>自定义地图编辑器</strong><small>绘制道路、布置站点，创建自己的校园</small></span><Icon name="chevron" size={26} /></button>
      <div className={styles.collectionHeading}><h2>官方地图</h2><p>西海岸校区示例集 · 下载与收藏统计仅限本机</p></div>
      <section className={styles.grid} aria-label="官方地图"><div className={styles.cardGrid}>
        {officialWorkshopMaps.map((map) => <button ref={(element) => { cardRefs.current[map.id] = element; }} key={map.id} type="button" className={styles.mapCard} onClick={() => { setNotice(""); setSelected(map); }} aria-label={`查看${map.level.name}详情`}>
          <WorkshopMapPreview level={map.level} />
          <div className={styles.cardBody}><div className={styles.cardTitle}><h3>{map.level.name}</h3><span className={styles.badge}>示例</span></div>{stats(map)}</div>
        </button>)}
        </div>
      </section>
    </>}
    <p className={styles.notice} role="status">{notice}</p>
  </main>;
}
