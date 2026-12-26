import { useEffect, useRef, useState } from "react";
import { audioManager } from "../audio/audioManager";
import { buildWorkshopEndlessLevel } from "../content/endlessPresets";
import { loadEndlessRecords } from "../content/endlessRecords";
import { loadRunSnapshot } from "../content/runSave";
import {
  blockWorkshopCreator,
  clearWorkshopPrefs,
  hideWorkshopMap,
  loadWorkshopActivity,
  loadWorkshopPrefs,
  officialWorkshopMaps,
  recordWorkshopDownload,
  saveWorkshopPrefs,
  toggleWorkshopFavorite,
  WORKSHOP_STORAGE_KEY,
  type WorkshopActivity,
  type WorkshopMap,
  type WorkshopPrefs,
} from "../content/workshop";
import { formatGameTime } from "../lib/format";
import {
  exportJsonFileNative,
  exportJsonFileWeb,
  isNativeApp,
  registerBackHandler,
} from "../lib/nativeBridge";
import {
  clearWorkshopIdentity,
  deleteWorkshopMap,
  fetchCommunityWorkshopMaps,
  loadWorkshopIdentity,
  recoverWorkshopIdentity,
  reportWorkshopDownload,
  saveWorkshopIdentity,
  type WorkshopIdentity,
} from "../lib/workshopApi";
import { checkEndlessMapReadiness } from "../sim/endless";
import type { LevelConfig } from "../types/game";
import { Icon } from "./Icons";
import { WorkshopMapPreview } from "./WorkshopMapPreview";
import styles from "./WorkshopScreen.module.css";

export { WorkshopMapPreview };

type WorkshopFilter = "all" | "official" | "community" | "favorites" | "mine";

function FavoriteIcon({ filled = false }: { filled?: boolean }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m12 3 2.8 5.7 6.3.9-4.5 4.4 1 6.2-5.6-3-5.6 3 1-6.2-4.5-4.4 6.3-.9Z" /></svg>;
}

function formatPublishedDate(iso?: string): string {
  if (!iso) return "";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("zh-CN", { year: "numeric", month: "2-digit", day: "2-digit" });
}

export function WorkshopScreen({ onBack, onOpenEditor, onPlaytest, onPlayEndless }: {
  onBack: () => void;
  onOpenEditor: (level?: LevelConfig) => void;
  onPlaytest: (level: LevelConfig) => void;
  onPlayEndless?: (level: LevelConfig, fresh: boolean) => void;
}) {
  const [selected, setSelected] = useState<WorkshopMap | null>(null);
  const [detailClosing, setDetailClosing] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [activity, setActivity] = useState(loadWorkshopActivity);
  const [prefs, setPrefs] = useState<WorkshopPrefs>(loadWorkshopPrefs);
  const [identity, setIdentity] = useState<WorkshopIdentity | null>(() => loadWorkshopIdentity());
  const [filter, setFilter] = useState<WorkshopFilter>("all");
  const [communityMaps, setCommunityMaps] = useState<WorkshopMap[]>([]);
  const [syncStatus, setSyncStatus] = useState<"idle" | "loading" | "ready" | "offline">("idle");
  const [refreshTick, setRefreshTick] = useState(0);
  const [notice, setNotice] = useState("");
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authAuthor, setAuthAuthor] = useState("");
  const [authPasscode, setAuthPasscode] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const headingRef = useRef<HTMLHeadingElement>(null);
  const cardRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const previousSelection = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const backHandlerRef = useRef<() => boolean>(() => false);

  const hasAnimationClock = () =>
    typeof window !== "undefined" && typeof window.requestAnimationFrame === "function";

  const closeDetail = () => {
    if (!selected || detailClosing || deleteLoading) return;
    setConfirmDeleteId(null);
    setDeleteError(null);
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
    if (authModalOpen) {
      if (!authLoading) setAuthModalOpen(false);
      return true;
    }
    if (confirmDeleteId) {
      if (!deleteLoading) {
        setConfirmDeleteId(null);
        setDeleteError(null);
      }
      return true;
    }
    if (selected) {
      closeDetail();
      return true;
    }
    exitWorkshop();
    return true;
  };

  useEffect(() => registerBackHandler(() => backHandlerRef.current(), 50), []);

  useEffect(() => {
    if (typeof fetch !== "function") return;
    let cancelled = false;
    setSyncStatus("loading");
    void fetchCommunityWorkshopMaps()
      .then((maps) => {
        if (cancelled) return;
        setCommunityMaps(maps);
        setSyncStatus("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setSyncStatus("offline");
      });
    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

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
      if (event.key !== "Escape") return;
      if (authModalOpen && !authLoading) {
        setAuthModalOpen(false);
      } else if (confirmDeleteId && !deleteLoading) {
        setConfirmDeleteId(null);
        setDeleteError(null);
      } else if (selected) {
        closeDetail();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, detailClosing, authModalOpen, authLoading, confirmDeleteId, deleteLoading]);

  const commit = (next: WorkshopActivity) => {
    setActivity(next);
    try { localStorage.setItem(WORKSHOP_STORAGE_KEY, JSON.stringify(next)); }
    catch { setNotice("本机存储不可用，收藏与下载次数暂存于本次浏览。"); }
  };

  const commitPrefs = (next: WorkshopPrefs) => {
    setPrefs(next);
    saveWorkshopPrefs(next);
  };

  const bumpCommunityDownloadCount = (mapId: string, remoteDownloads: number) => {
    setCommunityMaps((prev) =>
      prev.map((item) => (item.id === mapId ? { ...item, downloads: remoteDownloads } : item)),
    );
    setSelected((prev) =>
      prev && prev.id === mapId ? { ...prev, downloads: remoteDownloads } : prev,
    );
  };

  const download = (map: WorkshopMap) => {
    const json = JSON.stringify(map.level, null, 2) + "\n";
    const filename = `${map.level.name}.json`;
    const syncRemoteCount = () => {
      if (map.source !== "community") return;
      void reportWorkshopDownload(map.id).then((remoteDownloads) => {
        if (remoteDownloads !== null) {
          bumpCommunityDownloadCount(map.id, remoteDownloads);
        }
      });
    };

    if (!isNativeApp()) {
      try {
        exportJsonFileWeb(filename, json);
        audioManager.playSfx("arrive");
        setNotice("已发起 JSON 下载。");
        commit(recordWorkshopDownload(activity, map.id));
        syncRemoteCount();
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
            ? `已保存至 ${result.path}。`
            : "已调起系统分享/保存 JSON。",
        );
        commit(recordWorkshopDownload(activity, map.id));
        syncRemoteCount();
      })
      .catch(() => setNotice("无法导出 JSON，请检查存储权限后重试。"));
  };

  const handleRecoverAuth = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (authLoading) return;
    setAuthLoading(true);
    setAuthError(null);
    try {
      const { identity: recovered, mapCount } = await recoverWorkshopIdentity({
        author: authAuthor,
        passcode: authPasscode,
      });
      saveWorkshopIdentity(recovered);
      setIdentity(recovered);
      setAuthModalOpen(false);
      setAuthPasscode("");
      audioManager.playSfx("complete");
      setNotice(`已恢复创作者身份「${recovered.author}」（名下 ${mapCount} 张社区地图）。`);
    } catch (error) {
      audioManager.playSfx("error");
      setAuthError(error instanceof Error ? error.message : "身份校验失败，请检查昵称与口令");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleConfirmDelete = async (map: WorkshopMap) => {
    if (!identity || deleteLoading) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await deleteWorkshopMap(map.id, { sessionToken: identity.sessionToken });
      setCommunityMaps((prev) => prev.filter((item) => item.id !== map.id));
      setConfirmDeleteId(null);
      setSelected(null);
      setDetailClosing(false);
      audioManager.playSfx("arrive");
      setNotice(`已撤回并删除「${map.level.name}」。`);
    } catch (error) {
      audioManager.playSfx("error");
      setDeleteError(error instanceof Error ? error.message : "撤回失败，请稍后重试");
    } finally {
      setDeleteLoading(false);
    }
  };

  const downloadCountFor = (map: WorkshopMap) =>
    Math.max(map.downloads ?? 0, activity.downloads[map.id] ?? 0);

  const stats = (map: WorkshopMap) => <div className={styles.stats}>
    <span title={`创建者：${map.creator.name}`} aria-label={`创建者：${map.creator.name}`}><Icon name="users" size={16} />{map.creator.name}</span>
    <span title={map.source === "community" ? "下载次数" : "本机下载次数"} aria-label={`本机下载次数：${downloadCountFor(map)}`}><Icon name="download" size={16} />{downloadCountFor(map)}</span>
    <span title="本机收藏数" aria-label={`本机收藏数：${activity.favorites.includes(map.id) ? 1 : 0}`}><FavoriteIcon filled={activity.favorites.includes(map.id)} />{activity.favorites.includes(map.id) ? 1 : 0}</span>
  </div>;

  const visibleMaps = [...officialWorkshopMaps, ...communityMaps].filter((map) => {
    if (map.source === "community") {
      if (prefs.hiddenMapIds.includes(map.id)) return false;
      if (prefs.blockedCreatorIds.includes(map.creator.id)) return false;
    }
    if (filter === "official") return map.source === "official";
    if (filter === "community") return map.source === "community";
    if (filter === "favorites") return activity.favorites.includes(map.id);
    if (filter === "mine") return Boolean(identity && map.source === "community" && map.creator.id === identity.creatorId);
    return true;
  });

  const syncLabel =
    syncStatus === "loading"
      ? "正在同步社区地图…"
      : syncStatus === "offline"
        ? "暂未连接社区服务器，当前显示内置官方地图"
        : communityMaps.length > 0
          ? `已同步 ${communityMaps.length} 张社区地图`
          : "收录官方精选与玩家上传的校园地图";
  const publishedDate = selected ? formatPublishedDate(selected.createdAt) : "";
  const updatedDate = selected ? formatPublishedDate(selected.updatedAt) : "";
  const isOwner = Boolean(
    selected && identity && selected.source === "community" && selected.creator.id === identity.creatorId,
  );
  const mutedCount = prefs.hiddenMapIds.length + prefs.blockedCreatorIds.length;
  const selectedEndlessLevel = selected ? buildWorkshopEndlessLevel(selected) : null;
  const selectedEndlessSave = selectedEndlessLevel ? loadRunSnapshot(selectedEndlessLevel) : null;
  const selectedEndlessSavedDay = selectedEndlessSave?.snapshot.state.endless?.day ?? 1;
  const selectedEndlessBestDays = selectedEndlessLevel
    ? (loadEndlessRecords().byMap[selectedEndlessLevel.id]?.bestDays ?? 0)
    : 0;

  const launchSelectedEndless = (fresh: boolean) => {
    if (!selected || !selectedEndlessLevel || !onPlayEndless) return;
    const readinessError = checkEndlessMapReadiness(selected.level);
    if (readinessError) {
      audioManager.playSfx("error");
      setNotice(readinessError);
      return;
    }
    onPlayEndless(selectedEndlessLevel, fresh);
  };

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
      <div className={styles.headerTitle}><small>校园地图</small><h1>创意工坊</h1></div>
      {!selected && (
        <div className={styles.identityBar}>
          {identity ? (
            <>
              <span className={styles.identityTag} title={`创作者 ID：${identity.creatorId}`}>
                <Icon name="users" size={14} />
                {identity.author}
              </span>
              <button
                type="button"
                className={styles.identityBtn}
                onClick={() => {
                  clearWorkshopIdentity();
                  setIdentity(null);
                  if (filter === "mine") setFilter("all");
                  setNotice("已清除本机创作者登录状态，可随时用昵称和口令重新找回。");
                }}
              >
                退出身份
              </button>
            </>
          ) : (
            <button
              type="button"
              className={styles.identityBtn}
              onClick={() => {
                setAuthError(null);
                setAuthModalOpen(true);
              }}
            >
              找回创作者身份
            </button>
          )}
        </div>
      )}
    </header>
    {selected ? <article className={`${styles.detail} ${detailClosing ? styles.detailClosing : ""}`}>
      <WorkshopMapPreview level={selected.level} className={styles.detailPreview} />
      <div className={styles.detailBody}>
        <span className={`${styles.badge} ${selected.source === "community" ? styles.badgeCommunity : ""}`}>
          {selected.source === "official" ? "官方精选" : "社区投稿"}
        </span>
        <h2 tabIndex={-1} ref={headingRef}>{selected.level.name}</h2>
        {stats(selected)}
        <p>{selected.level.description}</p>
        <div className={styles.facts}>
          <span aria-label={`运营时间：${formatGameTime(selected.level.startMinute)}至${formatGameTime(selected.level.endMinute)}`}><Icon name="clock" />{formatGameTime(selected.level.startMinute)} — {formatGameTime(selected.level.endMinute)}</span>
          <span aria-label={`初始资金：${selected.level.startingFunds}`}><Icon name="coin" />{selected.level.startingFunds.toLocaleString("zh-CN")}</span>
          <span aria-label={`站点数量：${selected.level.stations.length}`}><Icon name="map" />{selected.level.stations.length}</span>
          {selectedEndlessBestDays > 0 && (
            <span className={styles.factEndless} aria-label={`无限模式最高存活：${selectedEndlessBestDays} 天`}>
              <Icon name="infinity" />无限 {selectedEndlessBestDays} 天
            </span>
          )}
        </div>
        <p className={styles.note}>
          {selected.source === "official"
            ? "官方精选校园地图，支持直接试玩、无限模式、下载 JSON 或在编辑器中二次创作。"
            : `社区投稿地图，由 ${selected.creator.name} 发布${publishedDate ? `（${publishedDate}）` : ""}${updatedDate ? `，最近更新于 ${updatedDate}` : ""}；支持直接试玩、无限模式、下载 JSON 或在编辑器中二次创作。`}
        </p>
        <div className={styles.actions}>
          <button
            type="button"
            data-sfx="task"
            className={`${styles.primary} ${onPlayEndless ? styles.primaryHalf : ""}`}
            onClick={() => onPlaytest(selected.level)}
          >
            <Icon name="play" />一键试玩
          </button>
          {onPlayEndless && (
            <button
              type="button"
              data-sfx="task"
              className={styles.endlessPrimary}
              onClick={() => launchSelectedEndless(!selectedEndlessSave)}
            >
              <Icon name="infinity" />
              {selectedEndlessSave ? `继续无限 第${selectedEndlessSavedDay}天` : "无限模式"}
            </button>
          )}
          <button type="button" data-sfx="select" onClick={() => onOpenEditor(selected.level)}><Icon name="build" />{isOwner ? "编辑并更新" : "在编辑器中打开"}</button>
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
          {onPlayEndless && selectedEndlessSave && (
            <button
              type="button"
              data-sfx="task"
              onClick={() => launchSelectedEndless(true)}
            >
              <Icon name="restart" />重开无限
            </button>
          )}
        </div>

        {selected.source === "community" && (
          <div className={styles.manageRow}>
            {isOwner ? (
              confirmDeleteId === selected.id ? (
                <div className={styles.confirmBox}>
                  <span>确定要从服务器永久撤回这张地图吗？</span>
                  <div>
                    <button
                      type="button"
                      className={styles.dangerBtn}
                      disabled={deleteLoading}
                      onClick={() => void handleConfirmDelete(selected)}
                    >
                      {deleteLoading ? "正在撤回…" : "确认撤回"}
                    </button>
                    <button
                      type="button"
                      disabled={deleteLoading}
                      onClick={() => {
                        setConfirmDeleteId(null);
                        setDeleteError(null);
                      }}
                    >
                      取消
                    </button>
                  </div>
                  {deleteError && <p className={styles.inlineError}>{deleteError}</p>}
                </div>
              ) : (
                <button
                  type="button"
                  className={styles.dangerOutlineBtn}
                  onClick={() => {
                    setDeleteError(null);
                    setConfirmDeleteId(selected.id);
                  }}
                >
                  撤回并删除地图
                </button>
              )
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    commitPrefs(hideWorkshopMap(prefs, selected.id));
                    setNotice(`已隐藏「${selected.level.name}」，可在工坊底部随时恢复。`);
                    closeDetail();
                  }}
                >
                  隐藏此图
                </button>
                <button
                  type="button"
                  onClick={() => {
                    commitPrefs(blockWorkshopCreator(prefs, selected.creator.id));
                    setNotice(`已屏蔽作者「${selected.creator.name}」的地图，可在工坊底部随时恢复。`);
                    closeDetail();
                  }}
                >
                  屏蔽该作者
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </article> : <div className={styles.browseWrap}>
      <button type="button" data-sfx="select" className={styles.editor} onClick={() => onOpenEditor()}><span className={styles.editorIcon}><Icon name="build" size={38} /></span><span><strong>自定义地图编辑器</strong><small>绘制道路、布置站点，创作并上传自己的校园地图</small></span><Icon name="chevron" size={26} /></button>
      <div className={styles.collectionHeading}>
        <div>
          <h2>工坊地图</h2>
          <p>{syncLabel}</p>
        </div>
        <button
          type="button"
          className={styles.refreshBtn}
          data-sfx="select"
          disabled={syncStatus === "loading"}
          onClick={() => setRefreshTick((value) => value + 1)}
        >
          <Icon name="restart" size={15} />
          <span>{syncStatus === "loading" ? "刷新中…" : "刷新列表"}</span>
        </button>
      </div>
      <div className={styles.filterBar} role="tablist" aria-label="工坊地图筛选">
        {([
          ["all", "全部"],
          ["official", "官方精选"],
          ["community", "社区投稿"],
          ["favorites", "我的收藏"],
          ...(identity ? [["mine", "我的上传"] as const] : []),
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            className={filter === key ? styles.filterActive : undefined}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>
      <section className={styles.grid} aria-label="工坊地图">
        {visibleMaps.length === 0 ? (
          <div className={styles.emptyState}>
            {filter === "favorites"
              ? "还没有收藏地图，点开任意地图即可收藏。"
              : filter === "mine"
                ? "当前身份还没有上传过地图，快去地图编辑器发布第一张吧。"
                : filter === "community"
                  ? "暂无可见社区地图。"
                  : "当前筛选下暂无地图。"}
          </div>
        ) : (
          <div className={styles.cardGrid}>
            {visibleMaps.map((map) => <button ref={(element) => { cardRefs.current[map.id] = element; }} key={map.id} type="button" data-sfx="none" className={styles.mapCard} onClick={() => { setNotice(""); setDetailClosing(false); setConfirmDeleteId(null); audioManager.playSfx("modalOpen"); setSelected(map); }} aria-label={`查看${map.level.name}详情`}>
              <WorkshopMapPreview level={map.level} />
              <div className={styles.cardBody}><div className={styles.cardTitle}><h3>{map.level.name}</h3><span className={`${styles.badge} ${map.source === "community" ? styles.badgeCommunity : ""}`}>{map.source === "official" ? "官方" : "社区"}</span></div>{stats(map)}</div>
            </button>)}
          </div>
        )}
      </section>
      {mutedCount > 0 && (
        <div className={styles.mutedBar}>
          <span>已隐藏 {prefs.hiddenMapIds.length} 张地图，屏蔽 {prefs.blockedCreatorIds.length} 位作者</span>
          <button
            type="button"
            onClick={() => {
              commitPrefs(clearWorkshopPrefs());
              setNotice("已恢复全部隐藏地图与屏蔽作者。");
            }}
          >
            全部恢复
          </button>
        </div>
      )}
    </div>}
    <p className={styles.notice} role="status">{notice}</p>

    {authModalOpen && (
      <div
        className={styles.modalBackdrop}
        onPointerDown={(event) => {
          if (event.target === event.currentTarget && !authLoading) setAuthModalOpen(false);
        }}
      >
        <section className={styles.modalDialog} role="dialog" aria-modal="true" aria-label="找回创作者身份">
          <header className={styles.modalHeader}>
            <div>
              <span>CREATOR IDENTITY</span>
              <h2>找回创作者身份</h2>
            </div>
            <button
              type="button"
              data-sfx="none"
              className={styles.modalClose}
              disabled={authLoading}
              onClick={() => setAuthModalOpen(false)}
              aria-label="关闭找回身份弹窗"
            >
              <Icon name="close" size={18} />
            </button>
          </header>
          <p className={styles.modalDesc}>
            如果你曾在其他浏览器、电脑或网页版上传过地图，输入当时填写的<strong>昵称</strong>和<strong>管理口令</strong>即可在此设备接管你的作品。
          </p>
          <form className={styles.modalForm} onSubmit={(event) => void handleRecoverAuth(event)}>
            <label>
              <span>创作者昵称</span>
              <input
                type="text"
                maxLength={24}
                required
                value={authAuthor}
                disabled={authLoading}
                onChange={(event) => setAuthAuthor(event.target.value)}
                placeholder="输入你认领过的昵称"
              />
            </label>
            <label>
              <span>管理口令</span>
              <input
                type="password"
                minLength={4}
                maxLength={32}
                required
                value={authPasscode}
                disabled={authLoading}
                onChange={(event) => setAuthPasscode(event.target.value)}
                placeholder="输入对应的 4–32 位口令"
              />
            </label>
            {authError && <p className={styles.inlineError} role="alert">{authError}</p>}
            <div className={styles.modalActions}>
              <button type="button" disabled={authLoading} onClick={() => setAuthModalOpen(false)}>取消</button>
              <button type="submit" data-sfx="task" className={styles.modalPrimary} disabled={authLoading}>
                {authLoading ? "验证中…" : "验证并恢复"}
              </button>
            </div>
          </form>
        </section>
      </div>
    )}
  </main>;
}
