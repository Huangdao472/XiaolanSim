import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { audioManager } from "../audio/audioManager";
import { mainMenuMap, type CampaignLevel } from "../content/campaign";
import type { CampaignProgress } from "../content/campaignProgress";
import { appVersion } from "../content/siteContent";
import { registerBackHandler } from "../lib/nativeBridge";
import type { MapTheme } from "../render/MapRenderer";
import { CampaignRoadScene } from "./CampaignRoadScene";
import {
  DESKTOP_ROUTE_VIEWBOX,
  MOBILE_ROUTE_VIEWBOX,
  waypointForLevel,
} from "./campaignRouteLayout";
import { Icon } from "./Icons";
import { LiveMenuBackdrop } from "./LiveMenuBackdrop";
import { SettingsModal } from "./SettingsModal";
import styles from "./StartMenu.module.css";

interface StartMenuProps {
  levels: CampaignLevel[];
  progress: CampaignProgress;
  selectedIndex: number;
  introEnabled?: boolean;
  initialLevelMenuOpen?: boolean;
  keepLevelMenuOnSelect?: boolean;
  briefingOpen?: boolean;
  theme: MapTheme;
  musicEnabled: boolean;
  soundEnabled: boolean;
  debugEnabled: boolean;
  onEnterLevel: (index: number, source?: "menu" | "levels") => void;
  onThemeChange: (theme: MapTheme) => void;
  onMusicChange: (enabled: boolean) => void;
  onSoundChange: (enabled: boolean) => void;
  onDebugChange: (enabled: boolean) => void;
  onOpenWorkshop: () => void;
  onOpenPrivacy: () => void;
  onOpenCredits: () => void;
  onOpenChangelog: () => void;
}

type MenuMode = "levels" | "infinite";

const modes = [
  { id: "levels" as const, icon: "flag" as const, label: "关卡模式", caption: "9 关校园战役" },
  { id: "infinite" as const, icon: "infinity" as const, label: "无限模式", caption: "持续挑战 · 即将上线" },
  { id: "creative" as const, icon: "build" as const, label: "创意工坊", caption: "精选地图与编辑器" },
];

export function StartMenu({
  levels,
  progress,
  selectedIndex,
  introEnabled = true,
  initialLevelMenuOpen = false,
  keepLevelMenuOnSelect = false,
  briefingOpen = false,
  theme,
  musicEnabled,
  soundEnabled,
  debugEnabled,
  onEnterLevel,
  onThemeChange,
  onMusicChange,
  onSoundChange,
  onDebugChange,
  onOpenWorkshop,
  onOpenPrivacy,
  onOpenCredits,
  onOpenChangelog,
}: StartMenuProps) {
  const [selectedMode, setSelectedMode] = useState<MenuMode>("levels");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [levelMenuOpen, setLevelMenuOpen] = useState(initialLevelMenuOpen);
  const [levelMenuClosing, setLevelMenuClosing] = useState(false);
  const [hoveredLevelIndex, setHoveredLevelIndex] = useState<number | null>(null);
  const levelSheetRef = useRef<HTMLElement>(null);
  const levelCloseTimerRef = useRef<number | null>(null);
  const backHandlerRef = useRef<() => boolean>(() => false);

  const closeLevelMenu = () => {
    if (levelMenuClosing) return;
    audioManager.playSfx("modalClose");
    if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
      setLevelMenuClosing(true);
      levelCloseTimerRef.current = window.setTimeout(() => {
        setLevelMenuOpen(false);
        setLevelMenuClosing(false);
      }, 220);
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
  const totalStars = levels.reduce((sum, item) => sum + (progress.stars[item.index] ?? 0), 0);
  const maxStars = levels.length * 5;
  const unlockedCount = debugEnabled ? levels.length : Math.min(levels.length, Math.max(1, progress.unlocked));
  const frontierIndex = Math.min(levels.length, Math.max(1, progress.unlocked));
  const activeRoadIndex =
    hoveredLevelIndex !== null && unlocked(hoveredLevelIndex)
      ? hoveredLevelIndex
      : unlocked(selected.index)
        ? selected.index
        : frontierIndex;
  const previewedLevel = levels.find((item) => item.index === activeRoadIndex) ?? selected;

  return (
    <div className={`${styles.screen} ${introEnabled ? styles.intro : ""}`}>
      <LiveMenuBackdrop level={mainMenuMap} theme={theme} blurred={levelMenuOpen || settingsOpen || briefingOpen} />

      <header className={styles.topBar}>
        <div className={styles.cornerActions}>
          <div className={styles.starSummary} title={`战役总星级 ${totalStars} / ${maxStars}`}>
            <span className={styles.starGlyph} aria-hidden="true">★</span>
            <strong>{totalStars}</strong>
            <small>/ {maxStars}</small>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <section className={styles.menuColumn}>
          <div className={styles.titleBlock}>
            <div className={styles.titleCrest}>
              <div className={styles.titleLogo}><Icon name="bike" size={30} /></div>
              <div className={styles.titleMeta}>
                <span>CAMPUS BIKE DISPATCH</span>
              </div>
            </div>
            <h1><b>小蓝</b>调度员</h1>
            <p className={styles.tagline}>平峰蓄能、潮汐破局，指挥校园单车动脉</p>
          </div>

          <nav className={styles.modeList} aria-label="游戏模式">
            {modes.map((mode, idx) => {
              const active = selectedMode === mode.id;
              return (
                <button
                  type="button"
                  key={mode.id}
                  data-sfx="select"
                  style={{ "--stagger": idx } as CSSProperties}
                  className={`${styles.modeButton} ${active ? styles.modeActive : ""}`}
                  onClick={() => mode.id === "creative" ? onOpenWorkshop() : setSelectedMode(mode.id)}
                >
                  <span className={styles.modeIcon}><Icon name={mode.icon} size={22} /></span>
                  <span className={styles.modeText}>
                    <strong>{mode.label}</strong>
                    <small>{mode.caption}</small>
                  </span>
                  <span className={styles.modeArrow}><Icon name="chevron" size={18} /></span>
                </button>
              );
            })}
            <button
              type="button"
              data-sfx="none"
              style={{ "--stagger": 3 } as CSSProperties}
              className={styles.modeButton}
              onClick={() => setSettingsOpen(true)}
            >
              <span className={styles.modeIcon}><Icon name="settings" size={22} /></span>
              <span className={styles.modeText}>
                <strong>设置</strong>
                <small>主题、音效与调试选项</small>
              </span>
              <span className={styles.modeArrow}><Icon name="chevron" size={18} /></span>
            </button>
          </nav>
        </section>

        <section className={styles.commandPod} aria-label="校园地图预览与模式操作">
          <div className={styles.podHeader}>
            <div className={styles.podBadge} style={{ "--accent": selected.accent } as CSSProperties}>
              {selectedMode === "infinite" ? "ENDLESS" : `STAGE ${String(selected.index).padStart(2, "0")}`}
            </div>
            <div className={styles.podTitle}>
              <strong>{selectedMode === "infinite" ? "无限运营模式" : selected.name}</strong>
              <small>
                {selectedMode === "infinite"
                  ? "跨日客流与成长系统开发中"
                  : `${selected.mechanic} · ${selected.difficulty}`}
              </small>
            </div>
            {selectedMode === "levels" && (
              <div className={styles.podStars} aria-label={`本关最佳 ${progress.stars[selected.index] ?? 0} 星`}>
                {Array.from({ length: 5 }, (_, star) => (
                  <span
                    key={star}
                    className={star < (progress.stars[selected.index] ?? 0) ? styles.podStarEarned : ""}
                  >
                    ★
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className={styles.podActions}>
            {selectedMode === "levels" ? (
              <div className={styles.levelModeBar}>
                <button
                  type="button"
                  data-sfx="none"
                  className={styles.levelChoice}
                  onClick={openLevelMenu}
                >
                  <Icon name="map" size={20} />
                  <span>
                    <b>选择关卡</b>
                    <small>{debugEnabled ? "全部 9 关已开放" : `已解锁 ${progress.unlocked}/${levels.length}`}</small>
                  </span>
                </button>
                <button
                  type="button"
                  data-sfx="task"
                  className={`${styles.levelChoice} ${styles.levelChoiceActive}`}
                  onClick={() => onEnterLevel(selected.index, "menu")}
                >
                  <Icon name="play" size={22} />
                  <span>
                    <b>开始调度</b>
                    <small>{String(selected.index).padStart(2, "0")} · {selected.name}</small>
                  </span>
                </button>
              </div>
            ) : (
              <button type="button" className={styles.playButton} disabled>
                <Icon name="infinity" size={22} />
                暂未开放
              </button>
            )}
          </div>
        </section>
      </main>

      {levelMenuOpen && (
        <div className={`${styles.levelBackdrop} ${levelMenuClosing ? styles.levelBackdropClosing : ""}`}>
          <section
            ref={levelSheetRef}
            className={`${styles.levelSheet} ${levelMenuClosing ? styles.levelSheetClosing : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label="关卡菜单"
          >
            <header>
              <button type="button" data-sfx="none" className={styles.backButton} onClick={closeLevelMenu}>
                <Icon name="arrow" size={20} />
                返回
              </button>
              <div className={styles.sheetTitle}>
                <span>战役路线图</span>
                <strong>选择关卡</strong>
              </div>
              <div className={styles.sheetPreviewPill}>
                <span className={styles.previewNum} style={{ background: previewedLevel.accent }}>
                  {String(previewedLevel.index).padStart(2, "0")}
                </span>
                <b>{previewedLevel.name}</b>
                <small>{previewedLevel.difficulty}</small>
              </div>
              <div className={styles.sheetProgress}>
                <small>{debugEnabled ? "调试模式：全部开放" : `已解锁 ${progress.unlocked} / ${levels.length}`}</small>
                <div className={styles.sheetProgressTrack}>
                  <span
                    style={{
                      width: `${Math.round((unlockedCount / Math.max(1, levels.length)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            </header>

            <div className={styles.routeMapViewport}>
              <div className={styles.routeMapCanvas}>
                <CampaignRoadScene
                  activeIndex={activeRoadIndex}
                  unlockedCount={unlockedCount}
                  totalLevels={levels.length}
                />

                {levels.map((item, idx) => {
                  const open = unlocked(item.index);
                  const stars = progress.stars[item.index] ?? 0;
                  const isFrontier = open && item.index === frontierIndex && stars < 5;
                  const isActiveTarget = open && item.index === activeRoadIndex;
                  const wp = waypointForLevel(item.index);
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
                          {open ? String(item.index).padStart(2, "0") : <Icon name="shield" size={18} />}
                        </span>
                        {isFrontier && <span className={styles.frontierFlag}>当前</span>}
                      </span>
                      <span className={styles.nodePlate}>
                        <strong>{open ? item.name : "未解锁"}</strong>
                        <small>{open ? item.difficulty : "完成前置开放"}</small>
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
        debugEnabled={debugEnabled}
        onThemeChange={onThemeChange}
        onMusicChange={onMusicChange}
        onSoundChange={onSoundChange}
        onDebugChange={onDebugChange}
        onClose={() => setSettingsOpen(false)}
      />

      <footer className={styles.siteFooter}>
        <span>v{appVersion}</span>
        <a href="https://hd.berorg.com" target="_blank" rel="noreferrer">黄导</a>
        <button type="button" data-sfx="none" onClick={onOpenChangelog}>更新日志</button>
        <button type="button" data-sfx="none" onClick={onOpenCredits}>鸣谢</button>
        <button type="button" data-sfx="none" onClick={onOpenPrivacy}>隐私政策</button>
      </footer>
    </div>
  );
}
