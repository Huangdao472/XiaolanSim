import { useEffect, useRef, useState } from "react";
import { audioManager } from "../audio/audioManager";
import { loadWorkshopActivity, officialWorkshopMaps, recordWorkshopDownload, toggleWorkshopFavorite, WORKSHOP_STORAGE_KEY, type WorkshopActivity, type WorkshopMap } from "../content/workshop";
import { formatGameTime } from "../lib/format";
import {
  exportJsonFileNative,
  exportJsonFileWeb,
  isNativeApp,
  registerBackHandler,
} from "../lib/nativeBridge";
import type { LevelConfig } from "../types/game";
import { Icon } from "./Icons";
import { WorkshopMapPreview } from "./WorkshopMapPreview";
import styles from "./WorkshopScreen.module.css";

export { WorkshopMapPreview };

function FavoriteIcon({ filled = false }: { filled?: boolean }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1 6.2-5.6-3-5.6 3 1-6.2-4.5-4.4 6.3-.9Z" /></svg>;
}

export function WorkshopScreen({ onBack, onOpenEditor, onPlaytest }: {
  onBack: () => void;
  onOpenEditor: (level?: LevelConfig) => void;
  onPlaytest: (level: LevelConfig) => void;
}) {
  const [selected, setSelected] = useState<WorkshopMap | null>(null);
  const [detailClosing, setDetailClosing] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [activity, setActivity] = useState(loadWorkshopActivity);
  const [notice, setNotice] = useState("");
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const previousSelection = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const backHandlerRef = useRef<() => boolean>(() => false);

  const hasAnimationClock = () =>
    typeof window !== "undefined" && typeof window.requestAnimationFrame === "function";

  const closeDetail = () => {
    if (!selected || detailClosing) return;
    audioManager.playSfx("modalClose");
    if (hasAnimationClock()) {
      setDetailClosing(true);
      timerRef.current = window.setTimeout(() => {
        setSelected(null);
        setDetailClosing(false);
      }, 210);
      return;
    }
    setSelected(null);
    setDetailClosing(false);
  };

  const exitWorkshop = () => {
    if (exiting) return;
    audioManager.playSfx("modalClose");
    if (hasAnimationClock()) {
      setExiting(true);
      timerRef.current = window.setTimeout(() => {
        onBack();
      }, 200);
      return;
    }
    onBack();
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  backHandlerRef.current = () => {
    if (selected) {
      closeDetail();
      return true;
    }
    exitWorkshop();
    return true;
  };

  useEffect(() => registerBackHandler(() => backHandlerRef.current(), 50), []);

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
      if (event.key === "Escape" && selected) closeDetail();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, detailClosing]);

  const commit = (next: WorkshopActivity) => {
    setActivity(next);
    try { localStorage.setItem(WORKSHOP_STORAGE_KEY, JSON.stringify(next)); }
    catch { setNotice("本机存储不可用，收藏与下载次数暂存于本次浏览。"); }
  };

  const download = (map: WorkshopMap) => {
    const json = JSON.stringify(map.level, null, 2) + "\n";
    const filename = `${map.level.name}.json`;
    if (!isNativeApp()) {
      try {
        exportJsonFileWeb(filename, json);
        audioManager.playSfx("arrive");
        setNotice("已发起 JSON 下载，下载次数仅记录本机操作。");
        commit(recordWorkshopDownload(activity, map.id));
      } catch {
        setNotice("无法发起下载，请稍后重试。");
      }
      return;
    }
    void exportJsonFileNative(filename, json)
      .then((result) => {
        if (result.mode === "cancelled") {
          setNotice("已取消导出。");
          return;
        }
        audioManager.playSfx("arrive");
        setNotice(
          result.mode === "saved" && result.path
            ? `已保存至 ${result.path}，下载次数仅记录本机操作。`
            : "已调起系统分享/保存 JSON，下载次数仅记录本机操作。",
        );
        commit(recordWorkshopDownload(activity, map.id));
      })
      .catch(() => setNotice("无法导出 JSON，请检查存储权限后重试。"));
  };

  const stats = (map: WorkshopMap) => <div className={styles.stats}>
    <span title={`创建者：${map.creator.name}`} aria-label={`创建者：${map.creator.name}`}><Icon name="users" size={16} />{map.creator.name}</span>
    <span title="本机下载次数" aria-label={`本机下载次数：${activity.downloads[map.id] ?? 0}`}><Icon name="download" size={16} />{activity.downloads[map.id] ?? 0}</span>
    <span title="本机收藏数" aria-label={`本机收藏数：${activity.favorites.includes(map.id) ? 1 : 0}`}><FavoriteIcon filled={activity.favorites.includes(map.id)} />{activity.favorites.includes(map.id) ? 1 : 0}</span>
  </div>;

  return <main className={`${styles.screen} ${selected ? styles.detailScreen : ""} ${exiting ? styles.screenExiting : ""}`}>
    <header className={styles.header}>
      <button
        className={styles.back}
        type="button"
        data-sfx="none"
        aria-label={selected ? "返回创意工坊" : "返回主菜单"}
        onClick={() => selected ? closeDetail() : exitWorkshop()}
      >
        <Icon name="arrow" size={22} />
      </button>
      <div><small>校园地图</small><h1>创意工坊</h1></div>
    </header>
    {selected ? <article className={`${styles.detail} ${detailClosing ? styles.detailClosing : ""}`}>
      <WorkshopMapPreview level={selected.level} className={styles.detailPreview} />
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
          <button type="button" data-sfx="task" className={styles.primary} onClick={() => onPlaytest(selected.level)}><Icon name="play" />一键试玩</button>
          <button type="button" data-sfx="select" onClick={() => onOpenEditor(selected.level)}><Icon name="build" />在编辑器中打开</button>
          <button type="button" data-sfx="none" onClick={() => download(selected)}><Icon name="download" />下载 JSON</button>
          <button
            type="button"
            data-sfx="none"
            aria-pressed={activity.favorites.includes(selected.id)}
            onClick={() => {
              const wasFavorited = activity.favorites.includes(selected.id);
              audioManager.playSfx(wasFavorited ? "toggleOff" : "toggleOn");
              commit(toggleWorkshopFavorite(activity, selected.id));
            }}
          >
            <FavoriteIcon filled={activity.favorites.includes(selected.id)} />
            {activity.favorites.includes(selected.id) ? "已收藏" : "收藏"}
          </button>
        </div>
      </div>
    </article> : <div className={styles.browseWrap}>
      <button type="button" data-sfx="select" className={styles.editor} onClick={() => onOpenEditor()}><span className={styles.editorIcon}><Icon name="build" size={38} /></span><span><strong>自定义地图编辑器</strong><small>绘制道路、布置站点，创建自己的校园</small></span><Icon name="chevron" size={26} /></button>
      <div className={styles.collectionHeading}><h2>官方地图</h2><p>西海岸校区示例集 · 下载与收藏统计仅限本机</p></div>
      <section className={styles.grid} aria-label="官方地图"><div className={styles.cardGrid}>
        {officialWorkshopMaps.map((map) => <button ref={(element) => { cardRefs.current[map.id] = element; }} key={map.id} type="button" data-sfx="none" className={styles.mapCard} onClick={() => { setNotice(""); setDetailClosing(false); audioManager.playSfx("modalOpen"); setSelected(map); }} aria-label={`查看${map.level.name}详情`}>
          <WorkshopMapPreview level={map.level} />
          <div className={styles.cardBody}><div className={styles.cardTitle}><h3>{map.level.name}</h3><span className={styles.badge}>示例</span></div>{stats(map)}</div>
        </button>)}
        </div>
      </section>
    </div>}
    <p className={styles.notice} role="status">{notice}</p>
  </main>;
}
