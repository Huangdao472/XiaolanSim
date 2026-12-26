import { useEffect, useRef, useState } from "react";
import { audioManager } from "../audio/audioManager";
import {
  buildWorkshopEndlessLevel,
  endlessMapPresets,
  type EndlessMapPreset,
} from "../content/endlessPresets";
import { loadEndlessRecords } from "../content/endlessRecords";
import { hasSeenEndlessTutorial } from "../content/lastAction";
import { loadRunSnapshot, type SavedRun } from "../content/runSave";
import {
  loadWorkshopActivity,
  loadWorkshopPrefs,
  officialWorkshopMaps,
  type WorkshopMap,
} from "../content/workshop";
import { formatGameTime } from "../lib/format";
import { registerBackHandler } from "../lib/nativeBridge";
import { fetchCommunityWorkshopMaps } from "../lib/workshopApi";
import { checkEndlessMapReadiness } from "../sim/endless";
import type { LevelConfig } from "../types/game";
import { Icon } from "./Icons";
import { WorkshopMapPreview } from "./WorkshopMapPreview";
import styles from "./EndlessLobbyModal.module.css";

interface EndlessLobbyModalProps {
  open: boolean;
  initialMapId?: string;
  onClose: () => void;
  onStartEndless: (level: LevelConfig, fresh: boolean) => void;
  onOpenWorkshop?: () => void;
}

type LobbyTab = "official" | "workshop";

interface LobbyMapItem {
  id: string;
  title: string;
  meta: string;
  badge?: string;
  level: LevelConfig;
  saved: SavedRun | null;
  readinessError: string | null;
  isCommunity?: boolean;
  favorited?: boolean;
  downloads?: number;
}

export function EndlessLobbyModal({
  open,
  initialMapId,
  onClose,
  onStartEndless,
  onOpenWorkshop,
}: EndlessLobbyModalProps) {
  const [tab, setTab] = useState<LobbyTab>(() =>
    initialMapId?.startsWith("endless-ws-") ? "workshop" : "official",
  );
  const [selectedOfficialId, setSelectedOfficialId] = useState(
    () =>
      initialMapId && endlessMapPresets.some((p) => p.id === initialMapId)
        ? initialMapId
        : endlessMapPresets[0]?.id ?? "",
  );
  const [selectedWorkshopId, setSelectedWorkshopId] = useState(
    () => (initialMapId?.startsWith("endless-ws-") ? initialMapId : ""),
  );
  const [communityMaps, setCommunityMaps] = useState<WorkshopMap[]>([]);
  const [workshopSync, setWorkshopSync] = useState<"idle" | "loading" | "ready" | "offline">("idle");
  const [refreshTick, setRefreshTick] = useState(0);
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setClosing(false);
    audioManager.playSfx("modalOpen");
    if (initialMapId) {
      if (endlessMapPresets.some((p) => p.id === initialMapId)) {
        setTab("official");
        setSelectedOfficialId(initialMapId);
      } else if (initialMapId.startsWith("endless-ws-")) {
        setTab("workshop");
        setSelectedWorkshopId(initialMapId);
      }
    }
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [open, initialMapId]);

  useEffect(() => {
    if (!open || typeof fetch !== "function") return;
    let cancelled = false;
    setWorkshopSync("loading");
    void fetchCommunityWorkshopMaps()
      .then((maps) => {
        if (cancelled) return;
        setCommunityMaps(maps);
        setWorkshopSync("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setWorkshopSync("offline");
      });
    return () => {
      cancelled = true;
    };
  }, [open, refreshTick]);

  const requestClose = () => {
    if (closing) return;
    audioManager.playSfx("modalClose");
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      setClosing(true);
      closeTimerRef.current = window.setTimeout(() => {
        setClosing(false);
        onClose();
      }, 190);
      return;
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        requestClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    const unregisterBack = registerBackHandler(() => {
      requestClose();
      return true;
    }, 85);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      unregisterBack();
    };
  });

  if (!open) return null;

  const records = loadEndlessRecords();
  const isFirstVisit = !hasSeenEndlessTutorial();
  const prefs = loadWorkshopPrefs();
  const activity = loadWorkshopActivity();

  const officialItems: LobbyMapItem[] = endlessMapPresets.map((preset: EndlessMapPreset) => ({
    id: preset.id,
    title: preset.title,
    meta: preset.difficulty,
    level: preset.level,
    saved: loadRunSnapshot(preset.level),
    readinessError: null,
  }));

  const workshopItems: LobbyMapItem[] = [...communityMaps, ...officialWorkshopMaps]
    .filter((map) => {
      if (map.source === "community") {
        if (prefs.hiddenMapIds.includes(map.id)) return false;
        if (prefs.blockedCreatorIds.includes(map.creator.id)) return false;
      }
      return true;
    })
    .map((map): LobbyMapItem => {
      const level = buildWorkshopEndlessLevel(map);
      return {
        id: level.id,
        title: map.level.name,
        meta: map.source === "official" ? "官方工坊" : map.creator.name,
        badge: map.source === "community" ? "社区" : "官方",
        level,
        saved: loadRunSnapshot(level),
        readinessError: checkEndlessMapReadiness(map.level),
        isCommunity: map.source === "community",
        favorited: activity.favorites.includes(map.id),
        downloads: map.downloads ?? 0,
      };
    })
    .sort((a, b) => {
      if (Boolean(a.saved) !== Boolean(b.saved)) return a.saved ? -1 : 1;
      if (Boolean(a.isCommunity) !== Boolean(b.isCommunity)) return a.isCommunity ? -1 : 1;
      if (Boolean(a.favorited) !== Boolean(b.favorited)) return a.favorited ? -1 : 1;
      return (b.downloads ?? 0) - (a.downloads ?? 0);
    });

  const activeItems = tab === "official" ? officialItems : workshopItems;
  const activeSelectedId = tab === "official" ? selectedOfficialId : selectedWorkshopId;
  const selectedItem =
    activeItems.find((item) => item.id === activeSelectedId) ?? activeItems[0];
  if (!selectedItem) return null;

  const selectedSave = selectedItem.saved;
  const selectedSavedDay = selectedSave?.snapshot.state.endless?.day ?? 1;
  const selectedSavedMinute = selectedSave?.snapshot.state.gameMinute ?? null;
  const canStart = selectedItem.readinessError === null;

  const selectItem = (id: string) => {
    if (tab === "official") setSelectedOfficialId(id);
    else setSelectedWorkshopId(id);
  };

  const workshopStatusText =
    workshopSync === "loading"
      ? "正在同步社区地图…"
      : workshopSync === "offline"
        ? "未连接社区服务器，当前显示内置工坊地图"
        : communityMaps.length === 0
          ? "暂无社区投稿，可在创意工坊创作并上传"
          : null;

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
        aria-label="无限模式选图大厅"
      >
        {/* 与 LevelBriefing 统一的蓝白轻拟态顶栏 */}
        <header className={styles.header}>
          <div className={styles.headerLeft}>
            <span className={styles.stageBadge}>
              <Icon name="infinity" size={14} />
              <span>无限</span>
            </span>
            <div className={styles.headerTitles}>
              <h1>无限模式</h1>
              <div className={styles.headerTags}>
                <span>跨日运营</span>
                <i />
                <span>夜间预置扩编</span>
              </div>
            </div>
          </div>

          <div className={styles.headerRight}>
            <div className={styles.recordPill} title="历史最高存活天数">
              <span>★</span>
              <strong>{records.bestDaysOverall} 天</strong>
            </div>
            <button
              type="button"
              data-sfx="none"
              className={styles.closeBtn}
              onClick={requestClose}
              aria-label="返回主菜单"
              title="返回主菜单"
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        </header>

        <div className={styles.body}>
          <div className={styles.tabBar}>
            <div className={styles.tabGroup} role="tablist" aria-label="选择地图来源">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "official"}
                data-sfx="select"
                className={`${styles.tabBtn} ${tab === "official" ? styles.tabBtnActive : ""}`}
                onClick={() => setTab("official")}
              >
                <span>官方地图</span>
                <em>{officialItems.length}</em>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "workshop"}
                data-sfx="select"
                className={`${styles.tabBtn} ${tab === "workshop" ? styles.tabBtnActive : ""}`}
                onClick={() => setTab("workshop")}
              >
                <span>工坊地图</span>
                <em>{workshopItems.length}</em>
              </button>
            </div>

            {tab === "workshop" && (
              <div className={styles.tabTools}>
                <button
                  type="button"
                  className={styles.miniToolBtn}
                  disabled={workshopSync === "loading"}
                  onClick={() => setRefreshTick((v) => v + 1)}
                  aria-label="刷新工坊地图"
                >
                  <Icon name="restart" size={13} />
                  <span>{workshopSync === "loading" ? "同步中" : "刷新"}</span>
                </button>
                {onOpenWorkshop && (
                  <button
                    type="button"
                    className={styles.miniToolBtn}
                    onClick={() => {
                      onClose();
                      onOpenWorkshop();
                    }}
                  >
                    <Icon name="build" size={13} />
                    <span>去工坊</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {isFirstVisit && tab === "official" && (
            <div className={styles.firstVisitChip} role="note">
              <Icon name="spark" size={14} />
              <span>首次进入？选好地图开局即享 3 步快速引导</span>
            </div>
          )}

          {tab === "workshop" && workshopStatusText && (
            <div className={styles.syncChip} role="status">
              <Icon name="map" size={13} />
              <span>{workshopStatusText}</span>
            </div>
          )}

          <div
            className={styles.mapGrid}
            role="radiogroup"
            aria-label={tab === "official" ? "选择官方无限运营地图" : "选择工坊无限运营地图"}
          >
            {activeItems.map((item) => {
              const active = item.id === selectedItem.id;
              const stationCount = item.level.stations.filter((s) => !s.isIntersection).length;
              const mapRec = records.byMap[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-sfx="select"
                  className={`${styles.mapCard} ${active ? styles.mapCardActive : ""} ${item.readinessError ? styles.mapCardWarn : ""}`}
                  onClick={() => selectItem(item.id)}
                >
                  <div className={styles.previewWrap}>
                    <WorkshopMapPreview level={item.level} className={styles.previewSvg} />
                    <span className={styles.stationTag}>{stationCount} 站</span>
                    {item.badge && (
                      <span className={`${styles.sourceTag} ${item.isCommunity ? styles.sourceTagCommunity : ""}`}>
                        {item.badge}
                      </span>
                    )}
                    {item.readinessError ? (
                      <span className={styles.warnBadge}>路网未连通</span>
                    ) : item.saved ? (
                      <span className={styles.savedBadge}>
                        第 {item.saved.snapshot.state.endless?.day ?? 1} 天 {formatGameTime(item.saved.snapshot.state.gameMinute)}
                      </span>
                    ) : null}
                  </div>
                  <div className={styles.cardBody}>
                    <div className={styles.cardHead}>
                      <strong>{item.title}</strong>
                      <small>{item.meta}</small>
                    </div>
                    <div className={styles.cardStats}>
                      <span>{item.level.unit.truckCount} 车 {item.level.unit.workerCount} 工</span>
                      <b>{mapRec ? `最佳 ${mapRec.bestDays} 天` : "未挑战"}</b>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 与 LevelBriefing 统一的底部操作栏 */}
        <footer className={styles.footer}>
          <div className={styles.footerLeft}>
            {selectedItem.readinessError ? (
              <span className={styles.footerError}>{selectedItem.readinessError}</span>
            ) : selectedSave && selectedSavedMinute !== null ? (
              <div className={styles.saveChip}>
                <Icon name="save" size={14} />
                <span>第 {selectedSavedDay} 天 {formatGameTime(selectedSavedMinute)}</span>
                <button type="button" onClick={() => onStartEndless(selectedItem.level, true)}>
                  重开
                </button>
              </div>
            ) : (
              <span className={styles.footerHint}>{selectedItem.title}</span>
            )}
          </div>

          <div className={styles.footerActions}>
            <button
              type="button"
              data-sfx="none"
              className={`mg-btn mg-btn--white ${styles.backBtn}`}
              onClick={requestClose}
            >
              返回
            </button>
            <button
              type="button"
              data-sfx="task"
              disabled={!canStart}
              className={`mg-btn ${styles.startBtn}`}
              onClick={() => onStartEndless(selectedItem.level, !selectedSave)}
            >
              <Icon name="play" size={17} />
              <span>{selectedSave ? `继续第 ${selectedSavedDay} 天` : "开始运营"}</span>
            </button>
          </div>
        </footer>
      </article>
    </div>
  );
}
