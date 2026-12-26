import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { audioManager } from "../audio/audioManager";
import { campaignChapters, mainMenuMap, type CampaignLevel } from "../content/campaign";
import type { CampaignProgress } from "../content/campaignProgress";
import type { LastPlayAction } from "../content/lastAction";
import { appVersion } from "../content/siteContent";
import { registerBackHandler } from "../lib/nativeBridge";
import type { MapTheme } from "../render/MapRenderer";
import { CampaignRoadScene } from "./CampaignRoadScene";
import {
  DESKTOP_ROUTE_VIEWBOX,
  MOBILE_ROUTE_VIEWBOX,
  waypointForLevel,
  waypointsForChapter,
} from "./campaignRouteLayout";
import { Icon } from "./Icons";
import { LiveMenuBackdrop } from "./LiveMenuBackdrop";
import { SettingsModal } from "./SettingsModal";
import styles from "./StartMenu.module.css";

interface StartMenuProps {
  levels: CampaignLevel[];
  progress: CampaignProgress;
  selectedIndex: number;
  lastAction?: LastPlayAction | null;
  showTutorialShortcut?: boolean;
  onStartTutorial?: () => void;
  introEnabled?: boolean;
  initialLevelMenuOpen?: boolean;
  keepLevelMenuOnSelect?: boolean;
  briefingOpen?: boolean;
  theme: MapTheme;
  musicEnabled: boolean;
  soundEnabled: boolean;
  musicVolume?: number;
  soundVolume?: number;
  debugEnabled: boolean;
  debugEntryUnlocked?: boolean;
  onEnterLevel: (index: number, source?: "menu" | "levels") => void;
  onThemeChange: (theme: MapTheme) => void;
  onMusicChange: (enabled: boolean) => void;
  onSoundChange: (enabled: boolean) => void;
  onMusicVolumeChange?: (volume: number) => void;
  onSoundVolumeChange?: (volume: number) => void;
  onDebugChange: (enabled: boolean) => void;
  onUnlockDebugEntry?: () => void;
  onResetFreshPlay?: () => void;
  onOpenWorkshop: () => void;
  onOpenEndless?: () => void;
  endlessBestDays?: number;
  onOpenEditor?: () => void;
  onOpenPrivacy: () => void;
  onOpenCredits: () => void;
  onOpenChangelog: () => void;
}

/** 蓝白轻拟态动态小蓝电动自行车主徽标（公路向后滚流 + 双轮疾转 + 车身轻盈前行） */
function XiaolanCrest() {
  return (
    <div className={styles.crestBadge} aria-hidden="true">
      <svg viewBox="0 0 116 86" className={styles.crestSvg}>
        <defs>
          <clipPath id="xiaolan-road-clip">
            <rect x="10" y="68" width="96" height="7" rx="3.5" />
          </clipPath>
        </defs>

        {/* 向后流动的校园车道 */}
        <rect x="10" y="68" width="96" height="6.5" rx="3.25" className={styles.crestRoad} />
        <g clipPath="url(#xiaolan-road-clip)">
          <g className={styles.crestRoadTrack}>
            <path
              d="M 10 71.25 H 22 M 34 71.25 H 46 M 58 71.25 H 70 M 82 71.25 H 94 M 106 71.25 H 118 M 130 71.25 H 142"
              className={styles.crestDash}
            />
          </g>
        </g>

        {/* 行驶速度风痕 */}
        <g className={styles.crestWind}>
          <path d="M 8 34 H 20" className={styles.windLineA} />
          <path d="M 4 44 H 17" className={styles.windLineB} />
        </g>

        {/* 电动自行车主体（轻盈前行起伏） */}
        <g className={styles.crestEbike}>
          {/* 车头柔光灯束 */}
          <path d="M 89 30 L 112 24 L 112 39 L 89 34 Z" className={styles.headlightBeam} />

          {/* 后轮（带电动轮毂电机） */}
          <g className={styles.wheelRear}>
            <circle cx="33" cy="54" r="13.2" className={styles.wheelTire} />
            <circle cx="33" cy="54" r="8.2" className={styles.wheelRim} />
            <path d="M 33 45.8 V 62.2 M 24.8 54 H 41.2" className={styles.wheelSpoke} />
            <circle cx="33" cy="54" r="4" className={styles.wheelHub} />
          </g>

          {/* 前轮 */}
          <g className={styles.wheelFront}>
            <circle cx="81" cy="54" r="13.2" className={styles.wheelTire} />
            <circle cx="81" cy="54" r="8.2" className={styles.wheelRim} />
            <path d="M 81 45.8 V 62.2 M 72.8 54 H 89.2" className={styles.wheelSpoke} />
            <circle cx="81" cy="54" r="3.4" className={styles.wheelHub} />
          </g>

          {/* 后挡泥板与车身后壳 */}
          <path d="M 20 46 C 24 37 39 36 45 45 L 48 54 H 67" className={styles.ebikeShell} />
          {/* 底部电池仓与踏板 */}
          <rect x="46" y="47" width="23" height="10" rx="4.5" className={styles.bikeBattery} />
          <path d="M 58.2 48.8 L 55.4 52.3 H 57.7 L 56.6 55.2 L 60.2 51.5 H 57.9 Z" className={styles.batteryBolt} />

          {/* U型低跨车架与直立前叉 */}
          <path d="M 41 44 L 46 53 H 69 L 76 22 L 84 20" className={styles.bikeFrame} />
          <path d="M 74 32 L 81 54" className={styles.bikeFork} />

          {/* 电动车加厚坐垫与座管 */}
          <path d="M 41 43 L 38 32" className={styles.bikeFork} />
          <rect x="28" y="27" width="18" height="6.5" rx="3.25" className={styles.bikeSeat} />

          {/* 经典小蓝前车筐与前大灯 */}
          <path d="M 79 27 H 95 L 92 40 H 78 Z" className={styles.bikeBasket} />
          <path d="M 81.5 31.5 H 93.2 M 82 36 H 92" className={styles.bikeBasketLine} />
          <rect x="86" y="29" width="5.5" height="5" rx="2.5" className={styles.headlightLamp} />
        </g>
      </svg>
    </div>
  );
}

export function StartMenu({
  levels,
  progress,
  selectedIndex,
  lastAction = null,
  showTutorialShortcut = false,
  onStartTutorial,
  introEnabled = true,
  initialLevelMenuOpen = false,
  keepLevelMenuOnSelect = false,
  briefingOpen = false,
  theme,
  musicEnabled = true,
  soundEnabled = true,
  musicVolume = 80,
  soundVolume = 80,
  debugEnabled = false,
  debugEntryUnlocked = false,
  onEnterLevel,
  onThemeChange,
  onMusicChange,
  onSoundChange,
  onMusicVolumeChange,
  onSoundVolumeChange,
  onDebugChange,
  onUnlockDebugEntry,
  onResetFreshPlay,
  onOpenWorkshop,
  onOpenEndless,
  endlessBestDays = 0,
  onOpenEditor,
  onOpenPrivacy,
  onOpenCredits,
  onOpenChangelog,
}: StartMenuProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [levelMenuOpen, setLevelMenuOpen] = useState(initialLevelMenuOpen);
  const [levelMenuClosing, setLevelMenuClosing] = useState(false);
  const [activeChapter, setActiveChapter] = useState<1 | 2>(() => (selectedIndex >= 7 ? 2 : 1));
  const [hoveredLevelIndex, setHoveredLevelIndex] = useState<number | null>(null);
  const [comingSoonTip, setComingSoonTip] = useState(false);
  const levelSheetRef = useRef<HTMLElement>(null);
  const levelCloseTimerRef = useRef<number | null>(null);
  const tipTimerRef = useRef<number | null>(null);
  const versionTapCountRef = useRef(0);
  const versionTapTimerRef = useRef<number | null>(null);
  const backHandlerRef = useRef<() => boolean>(() => false);

  const handleVersionTap = () => {
    if (debugEntryUnlocked) return;
    versionTapCountRef.current += 1;
    if (versionTapTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(versionTapTimerRef.current);
    }
    if (versionTapCountRef.current >= 5) {
      versionTapCountRef.current = 0;
      onUnlockDebugEntry?.();
      return;
    }
    if (typeof window !== "undefined") {
      versionTapTimerRef.current = window.setTimeout(() => {
        versionTapCountRef.current = 0;
        versionTapTimerRef.current = null;
      }, 2800);
    }
  };

  const closeLevelMenu = () => {
    if (levelMenuClosing) return;
    audioManager.playSfx("modalClose");
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      setLevelMenuClosing(true);
      levelCloseTimerRef.current = window.setTimeout(() => {
        setLevelMenuOpen(false);
        setLevelMenuClosing(false);
      }, 200);
      return;
    }
    setLevelMenuOpen(false);
    setLevelMenuClosing(false);
  };

  useEffect(() => {
    return () => {
      if (levelCloseTimerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(levelCloseTimerRef.current);
      }
      if (tipTimerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(tipTimerRef.current);
      }
    };
  }, []);

  backHandlerRef.current = () => {
    if (settingsOpen) {
      setSettingsOpen(false);
      return true;
    }
    if (levelMenuOpen) {
      closeLevelMenu();
      return true;
    }
    return false;
  };

  useEffect(() => registerBackHandler(() => backHandlerRef.current(), 40), []);

  useEffect(() => {
    if (initialLevelMenuOpen) {
      setLevelMenuClosing(false);
      setLevelMenuOpen(true);
    }
  }, [initialLevelMenuOpen]);

  useEffect(() => {
    if (!levelMenuOpen || briefingOpen) return;
    const previousFocus = document.activeElement;
    const sheet = levelSheetRef.current;
    sheet?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeLevelMenu();
      }
      if (event.key !== "Tab" || !sheet) return;
      const buttons = sheet.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus();
    };
  }, [levelMenuOpen, briefingOpen]);

  const selected = levels.find((item) => item.index === selectedIndex) ?? levels[0];
  if (!selected) return null;

  const unlocked = (index: number) => debugEnabled || index <= progress.unlocked;
  const openLevelMenu = () => {
    if (levelCloseTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(levelCloseTimerRef.current);
      levelCloseTimerRef.current = null;
    }
    setLevelMenuClosing(false);
    setHoveredLevelIndex(null);
    audioManager.playSfx("modalOpen");
    setLevelMenuOpen(true);
  };

  const showInfiniteTip = () => {
    setComingSoonTip(true);
    if (tipTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(tipTimerRef.current);
    }
    if (typeof window !== "undefined") {
      tipTimerRef.current = window.setTimeout(() => setComingSoonTip(false), 2200);
    }
  };

  const totalStars = levels.reduce((sum, item) => sum + (progress.stars[item.index] ?? 0), 0);
  const maxStars = levels.length * 5;
  const chapterLevels = levels.filter((item) => (item.chapter ?? (item.index >= 7 ? 2 : 1)) === activeChapter);
  const chapterWaypoints = waypointsForChapter(activeChapter);
  const chapterUnlockedCount = chapterLevels.filter((item) => unlocked(item.index)).length;
  const frontierIndex = Math.min(levels.length, Math.max(1, progress.unlocked));
  const activeRoadIndex =
    hoveredLevelIndex !== null && chapterLevels.some((l) => l.index === hoveredLevelIndex) && unlocked(hoveredLevelIndex)
      ? hoveredLevelIndex
      : chapterLevels.some((l) => l.index === selected.index) && unlocked(selected.index)
        ? selected.index
        : chapterLevels.find((l) => l.index === frontierIndex)?.index ??
          chapterLevels.find((l) => unlocked(l.index))?.index ??
          chapterLevels[0]?.index ??
          selected.index;
  const previewedLevel = chapterLevels.find((item) => item.index === activeRoadIndex) ?? chapterLevels[0] ?? selected;
  const previewedChapterPos = Math.max(
    1,
    chapterLevels.findIndex((item) => item.index === previewedLevel.index) + 1,
  );

  // 智能主按钮：默认记忆并展示上一次游玩的模式与进度
  const campaignTarget =
    lastAction?.mode === "campaign"
      ? levels.find((item) => item.index === lastAction.levelIndex) ?? selected
      : selected;
  const hasCampaignHistory = lastAction?.mode === "campaign" || progress.unlocked > 1 || totalStars > 0;

  const primaryCta = (() => {
    if (lastAction?.mode === "workshop") {
      return {
        label: "继续创意工坊",
        sub: lastAction.mapName ? `上次地图 ${lastAction.mapName}` : "社区与精选校园地图",
        icon: "build" as const,
        stars: null as number | null,
        onClick: () => onOpenWorkshop?.(),
      };
    }
    if (lastAction?.mode === "editor") {
      return {
        label: "继续地图编辑",
        sub: lastAction.mapName ? `编辑中 ${lastAction.mapName}` : "自定义校园路网与站点",
        icon: "build" as const,
        stars: null as number | null,
        onClick: () => (onOpenEditor ? onOpenEditor() : onOpenWorkshop?.()),
      };
    }
    if (lastAction?.mode === "infinite") {
      return {
        label: "继续无限模式",
        sub: lastAction.mapName ? `上次地图 ${lastAction.mapName}` : "跨日潮汐运营挑战",
        icon: "infinity" as const,
        stars: null as number | null,
        onClick: () => (onOpenEndless ? onOpenEndless() : showInfiniteTip()),
      };
    }
    return {
      label: hasCampaignHistory ? "继续闯关" : "开始闯关",
      sub: `${campaignTarget.stageCode ?? `第 ${String(campaignTarget.index).padStart(2, "0")} 关`} ${campaignTarget.name}`,
      icon: "play" as const,
      stars: progress.stars[campaignTarget.index] ?? 0,
      onClick: () => onEnterLevel(campaignTarget.index, "menu"),
    };
  })();

  return (
    <div className={`${styles.screen} ${introEnabled ? styles.intro : ""}`}>
      <LiveMenuBackdrop level={mainMenuMap} theme={theme} blurred={levelMenuOpen || settingsOpen || briefingOpen} />

      {/* 顶部栏：仅右上角保留总星数与快捷控制，左上角留白干净 */}
      <header className={styles.topBar}>
        <div className={styles.topRightGroup}>
          <div className={styles.starCapsule} title={`战役总星级 ${totalStars} / ${maxStars}`}>
            <span className={styles.starIcon} aria-hidden="true">★</span>
            <strong>{totalStars}</strong>
            <small>/{maxStars}</small>
          </div>
          <button
            type="button"
            data-sfx="select"
            className={styles.iconCircle}
            onClick={() => onThemeChange?.(theme === "dark" ? "light" : "dark")}
            aria-label={theme === "dark" ? "切换日间模式" : "切换夜间模式"}
            title={theme === "dark" ? "切换日间模式" : "切换夜间模式"}
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} size={17} />
          </button>
          <button
            type="button"
            data-sfx="none"
            className={styles.iconCircle}
            onClick={() => setSettingsOpen(true)}
            aria-label="打开游戏设置"
            title="设置"
          >
            <Icon name="settings" size={17} />
          </button>
        </div>
      </header>

      {/* 居中主视觉与底部无重复操作区 */}
      <main className={styles.main}>
        <section className={styles.heroStage}>
          <div className={styles.heroCard}>
            <XiaolanCrest />

            <div className={styles.titleStack}>
              <span className={styles.eyebrowTag}>CAMPUS BIKE DISPATCH</span>
              <h1 className={styles.gameTitle}>
                <span className={styles.titleAccent}>小蓝</span>调度员
              </h1>
            </div>
          </div>
        </section>

        <section className={styles.bottomDock} aria-label="快捷调度入口">
          {/* 首次游玩未体验教学关时，展示带欢迎语与间隔跳动效果的教学关快捷入口 */}
          {showTutorialShortcut && onStartTutorial && (
            <button
              type="button"
              data-sfx="task"
              className={styles.tutorialShortcut}
              onClick={onStartTutorial}
            >
              <span className={styles.tutorialShortcutSheen} aria-hidden="true" />
              <span className={styles.tutorialShortcutIcon}>
                <Icon name="bike" size={18} />
              </span>
              <span className={styles.tutorialShortcutText}>
                <span className={styles.tutorialShortcutHead}>
                  <strong>欢迎加入小蓝调度！</strong>
                  <em><i className={styles.tutorialLiveDot} aria-hidden="true" />首玩</em>
                </span>
                <small>先来新手教学关，30 秒轻松上手</small>
              </span>
              <span className={styles.tutorialShortcutGo}>
                去教学
                <span className={styles.tutorialArrowNudge} aria-hidden="true">
                  <Icon name="arrow" size={13} />
                </span>
              </span>
            </button>
          )}

          {/* 智能记忆主按钮：首玩教学入口显示时收敛扫光，把视觉焦点让给教学关 */}
          <button
            type="button"
            data-sfx="task"
            className={`mg-btn mg-btn--lg mg-btn--block ${styles.playCta} ${showTutorialShortcut && onStartTutorial ? styles.playCtaSubtle : ""}`}
            onClick={primaryCta.onClick}
          >
            {!(showTutorialShortcut && onStartTutorial) && <span className={styles.ctaSheen} aria-hidden="true" />}
            <span className={styles.ctaPlayIcon}>
              <Icon name={primaryCta.icon} size={20} />
            </span>
            <span className={styles.ctaLabels}>
              <strong>{primaryCta.label}</strong>
              <small>{primaryCta.sub}</small>
            </span>
            {primaryCta.stars !== null && (
              <span className={styles.ctaStars} aria-label={`本关最佳 ${primaryCta.stars} 星`}>
                {Array.from({ length: 5 }, (_, star) => (
                  <span key={star} className={star < primaryCta.stars! ? styles.ctaStarLit : ""}>★</span>
                ))}
              </span>
            )}
          </button>

          {/* 下方三大模式入口：互不重复，各自负责独立入口 */}
          <nav className={styles.dockGrid} aria-label="游戏功能入口">
            <button
              type="button"
              data-sfx="none"
              style={{ "--stagger": 0 } as CSSProperties}
              className={styles.dockTile}
              onClick={openLevelMenu}
            >
              <span className={styles.tileBadge}>
                {debugEnabled ? "全开" : `${progress.unlocked}/${levels.length}`}
              </span>
              <span className={styles.tileIcon}><Icon name="map" size={20} /></span>
              <strong>选择关卡</strong>
              <small>{levels.length} 关校园战役</small>
            </button>

            <button
              type="button"
              data-sfx="select"
              style={{ "--stagger": 1 } as CSSProperties}
              className={styles.dockTile}
              onClick={() => onOpenWorkshop?.()}
            >
              <span className={styles.tileBadge}>社区</span>
              <span className={styles.tileIcon}><Icon name="build" size={20} /></span>
              <strong>创意工坊</strong>
              <small>地图与编辑器</small>
            </button>

            <button
              type="button"
              data-sfx="select"
              style={{ "--stagger": 2 } as CSSProperties}
              className={styles.dockTile}
              onClick={() => (onOpenEndless ? onOpenEndless() : showInfiniteTip())}
            >
              <span className={styles.tileBadge}>
                {endlessBestDays > 0 ? `${endlessBestDays}天` : "跨日"}
              </span>
              <span className={styles.tileIcon}><Icon name="infinity" size={20} /></span>
              <strong>无限模式</strong>
              <small>{endlessBestDays > 0 ? `最高存活 ${endlessBestDays} 天` : "跨日永续运营"}</small>
            </button>
          </nav>

          {comingSoonTip && (
            <div className={styles.miniToast} role="status">
              <Icon name="spark" size={14} />
              无限运营模式正在开发中，敬请期待
            </div>
          )}
        </section>
      </main>

      {/* 战役选关弹层（保留清新校园地形色彩与交错弹入动效） */}
      {levelMenuOpen && (
        <div className={`${styles.levelBackdrop} ${levelMenuClosing ? styles.levelBackdropClosing : ""}`}>
          <section
            ref={levelSheetRef}
            className={`${styles.levelSheet} ${levelMenuClosing ? styles.levelSheetClosing : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label="关卡菜单"
          >
            <header className={styles.sheetHeader}>
              <button
                type="button"
                data-sfx="none"
                className={styles.backButton}
                onClick={closeLevelMenu}
                aria-label="返回主菜单"
              >
                <Icon name="arrow" size={18} />
                <span>返回</span>
              </button>

              <div className={styles.sheetTitle}>
                <span>CAMPUS CAMPAIGN</span>
                <strong>选择关卡</strong>
              </div>

              <div className={styles.sheetStarPill}>
                <span>★</span>
                <b>{totalStars}</b>
                <small>/{maxStars}</small>
              </div>
            </header>

            <div className={styles.chapterBar}>
              <div className={styles.chapterTabs} role="tablist" aria-label="选择章节">
                {campaignChapters.map((chapter) => {
                  const active = activeChapter === chapter.id;
                  const chapterStars = levels
                    .filter((item) => (item.chapter ?? (item.index >= 7 ? 2 : 1)) === chapter.id)
                    .reduce((sum, item) => sum + (progress.stars[item.index] ?? 0), 0);
                  const chapterMaxStars = chapter.levelCount * 5;
                  return (
                    <button
                      key={chapter.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-sfx="select"
                      className={active ? styles.chapterTabActive : styles.chapterTab}
                      onClick={() => {
                        setActiveChapter(chapter.id);
                        setHoveredLevelIndex(null);
                      }}
                    >
                      <strong>{chapter.code} {chapter.name}</strong>
                      <small>★ {chapterStars}/{chapterMaxStars}</small>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className={styles.sheetSubBar}>
              <div className={styles.sheetPreviewPill}>
                <span className={styles.previewNum} style={{ background: previewedLevel.accent }}>
                  {String(previewedChapterPos).padStart(2, "0")}
                </span>
                <b>{previewedLevel.name}</b>
                <small>{previewedLevel.difficulty}</small>
              </div>

              <div className={styles.sheetProgress}>
                <small>{debugEnabled ? "调试全部开放" : `本章进度 ${chapterUnlockedCount}/${chapterLevels.length}`}</small>
                <div className={styles.sheetProgressTrack}>
                  <span
                    style={{
                      width: `${Math.round((chapterUnlockedCount / Math.max(1, chapterLevels.length)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            </div>

            <div className={styles.routeMapViewport}>
              <div className={styles.routeMapCanvas}>
                <CampaignRoadScene
                  activeIndex={activeRoadIndex}
                  unlockedCount={chapterUnlockedCount}
                  totalLevels={chapterLevels.length}
                  waypointsOverride={chapterWaypoints}
                />

                {chapterLevels.map((item, idx) => {
                  const open = unlocked(item.index);
                  const stars = progress.stars[item.index] ?? 0;
                  const isFrontier = open && item.index === frontierIndex && stars < 5;
                  const isActiveTarget = open && item.index === activeRoadIndex;
                  const wp = waypointForLevel(item.index, activeChapter);
                  return (
                    <button
                      type="button"
                      key={item.index}
                      data-sfx="select"
                      style={{
                        "--accent": item.accent,
                        "--stagger": idx,
                        "--x": `${(wp.x / DESKTOP_ROUTE_VIEWBOX.width) * 100}%`,
                        "--y": `${(wp.y / DESKTOP_ROUTE_VIEWBOX.height) * 100}%`,
                        "--mx": `${(wp.mx / MOBILE_ROUTE_VIEWBOX.width) * 100}%`,
                        "--my": `${(wp.my / MOBILE_ROUTE_VIEWBOX.height) * 100}%`,
                      } as CSSProperties}
                      className={`${styles.routeNode} ${isFrontier ? styles.routeNodeFrontier : ""} ${isActiveTarget ? styles.routeNodeActive : ""}`}
                      disabled={!open}
                      onMouseEnter={() => {
                        if (open) {
                          setHoveredLevelIndex(item.index);
                          audioManager.playHoverNote(item.index);
                        }
                      }}
                      onFocus={() => {
                        if (open) setHoveredLevelIndex(item.index);
                      }}
                      onClick={() => {
                        if (!keepLevelMenuOnSelect) setLevelMenuOpen(false);
                        if (open) onEnterLevel(item.index, "levels");
                      }}
                    >
                      <span className={styles.nodePin}>
                        <span className={styles.nodeDisc}>
                          {open ? String(idx + 1).padStart(2, "0") : <Icon name="lock" size={17} />}
                        </span>
                        {isFrontier && <span className={styles.frontierFlag}>当前</span>}
                      </span>
                      <span className={styles.nodePlate}>
                        <strong>{open ? item.name : "未解锁"}</strong>
                        <small>{open ? item.difficulty : "通关前置开放"}</small>
                        <span className={styles.cardStars}>
                          {Array.from({ length: 5 }, (_, star) => (
                            <i key={star} className={star < stars ? styles.cardStarEarned : ""}>★</i>
                          ))}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      )}

      <SettingsModal
        open={settingsOpen}
        theme={theme}
        musicEnabled={musicEnabled}
        soundEnabled={soundEnabled}
        musicVolume={musicVolume}
        soundVolume={soundVolume}
        debugEnabled={debugEnabled}
        showDebugSection={debugEntryUnlocked}
        onThemeChange={onThemeChange}
        onMusicChange={onMusicChange}
        onSoundChange={onSoundChange}
        onMusicVolumeChange={onMusicVolumeChange}
        onSoundVolumeChange={onSoundVolumeChange}
        onDebugChange={onDebugChange}
        onResetFreshPlay={onResetFreshPlay}
        onClose={() => setSettingsOpen(false)}
      />

      <footer className={styles.siteFooter}>
        <span onClick={handleVersionTap}>v{appVersion}</span>
        <a href="https://hd.berorg.com" target="_blank" rel="noreferrer">黄导</a>
        <button type="button" data-sfx="none" onClick={() => onOpenChangelog?.()}>更新日志</button>
        <button type="button" data-sfx="none" onClick={() => onOpenCredits?.()}>鸣谢</button>
        <button type="button" data-sfx="none" onClick={() => onOpenPrivacy?.()}>隐私政策</button>
      </footer>
    </div>
  );
}
