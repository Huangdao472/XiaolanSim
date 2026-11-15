import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { CampaignLevel } from "../content/campaign";
import type { CampaignProgress } from "../content/campaignProgress";
import { appVersion } from "../content/siteContent";
import type { MapTheme } from "../render/MapRenderer";
import { MapRenderer } from "../render/MapRenderer";
import { GameEngine } from "../sim/GameEngine";
import { findShortestPath } from "../sim/pathfinding";
import type { LevelConfig } from "../types/game";
import { Icon } from "./Icons";
import { SettingsModal } from "./SettingsModal";
import styles from "./StartMenu.module.css";

interface StartMenuProps {
  levels: CampaignLevel[];
  progress: CampaignProgress;
  selectedIndex: number;
  theme: MapTheme;
  musicEnabled: boolean;
  soundEnabled: boolean;
  debugEnabled: boolean;
  onSelectLevel: (index: number) => void;
  onEnterLevel: (index: number) => void;
  onThemeChange: (theme: MapTheme) => void;
  onMusicChange: (enabled: boolean) => void;
  onSoundChange: (enabled: boolean) => void;
  onDebugChange: (enabled: boolean) => void;
  onOpenEditor: () => void;
  onOpenPrivacy: () => void;
  onOpenCredits: () => void;
  onOpenChangelog: () => void;
}

type MenuMode = "levels" | "infinite" | "creative";

const modes = [
  { id: "levels" as const, icon: "flag" as const, label: "关卡模式" },
  { id: "infinite" as const, icon: "infinity" as const, label: "无限模式" },
  { id: "creative" as const, icon: "build" as const, label: "创造模式" },
];

function MenuMapPreview({ level, theme }: { level: LevelConfig; theme: MapTheme }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    const engine = new GameEngine(level, 7);
    engine.setPaused(true);
    const renderer = new MapRenderer(canvas);
    const from = level.stations[0];
    const to = level.stations[Math.min(3, level.stations.length - 1)];
    const route =
      from && to ? findShortestPath(level, from.id, to.id, level.startMinute) : null;

    const render = () => {
      renderer.draw(
        engine.getState(),
        {
          selectedStationId: null,
          selectedUnitId: engine.getState().units[0]?.id ?? null,
          hoveredStationId: null,
          previewPath: route?.points ?? null,
          dispatchSourceId: null,
          showGrid: false,
          showRoutes: false,
          timeSeconds: performance.now() / 1000,
        },
        engine.getState().gameMinute,
        theme,
      );
    };
    const resize = () => {
      const rect = container.getBoundingClientRect();
      renderer.resize(rect.width, rect.height, Math.min(window.devicePixelRatio || 1, 2));
      render();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => observer.disconnect();
  }, [level, theme]);

  return (
    <div className={styles.menuMapCanvasWrap} ref={containerRef}>
      <canvas ref={canvasRef} className={styles.menuMapCanvas} aria-hidden="true" />
    </div>
  );
}

export function StartMenu({
  levels,
  progress,
  selectedIndex,
  theme,
  musicEnabled,
  soundEnabled,
  debugEnabled,
  onSelectLevel,
  onEnterLevel,
  onThemeChange,
  onMusicChange,
  onSoundChange,
  onDebugChange,
  onOpenEditor,
  onOpenPrivacy,
  onOpenCredits,
  onOpenChangelog,
}: StartMenuProps) {
  const [selectedMode, setSelectedMode] = useState<MenuMode>("levels");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [levelMenuOpen, setLevelMenuOpen] = useState(false);
  const [menuSelection, setMenuSelection] = useState(selectedIndex);
  const [rightActionFlash, setRightActionFlash] = useState(false);
  const flashTimerRef = useRef<number | null>(null);

  useEffect(() => setMenuSelection(selectedIndex), [selectedIndex]);
  useEffect(() => () => {
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
  }, []);

  const selected = levels.find((item) => item.index === selectedIndex) ?? levels[0];
  if (!selected) return null;

  const unlocked = (index: number) => debugEnabled || index <= progress.unlocked;
  const flashRightActions = () => {
    if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    setRightActionFlash(false);
    requestAnimationFrame(() => setRightActionFlash(true));
    flashTimerRef.current = window.setTimeout(() => {
      setRightActionFlash(false);
      flashTimerRef.current = null;
    }, 900);
  };
  const openLevelMenu = () => setLevelMenuOpen(true);
  const selectMenuLevel = (index: number) => {
    setMenuSelection(index);
  };
  const menuLevel = levels.find((item) => item.index === menuSelection) ?? selected;

  const modeTitle =
    selectedMode === "creative"
      ? { eyebrow: "创造模式", title: "地图编辑器" }
      : selectedMode === "infinite"
        ? { eyebrow: "持续运营", title: "无限模式" }
        : { eyebrow: "关卡模式", title: "校园运营" };

  return (
    <div className={styles.screen}>
      <div className={styles.glow} />

      <main className={styles.main}>
        <section className={styles.menuColumn}>
          <div className={styles.titleBlock}>
            <div className={styles.titleLogo}><Icon name="bike" size={28} /></div>
            <span>校园共享单车运营</span>
            <h1><b>小蓝</b>调度员</h1>
          </div>

          <nav className={styles.modeList} aria-label="游戏模式">
            {modes.map((mode) => {
              const active = selectedMode === mode.id;
              return (
                <button
                  type="button"
                  key={mode.id}
                  data-sfx="select"
                  className={`${styles.modeButton} ${active ? styles.modeActive : ""}`}
                  onClick={() => {
                    setSelectedMode(mode.id);
                    if (mode.id === "levels" || mode.id === "creative") {
                      flashRightActions();
                    }
                  }}
                >
                  <span className={styles.modeIcon}><Icon name={mode.icon} size={22} /></span>
                  <span className={styles.modeText}><strong>{mode.label}</strong></span>
                  <Icon name="chevron" size={18} />
                </button>
              );
            })}
            <button
              type="button"
              className={styles.modeButton}
              onClick={() => setSettingsOpen(true)}
            >
              <span className={styles.modeIcon}><Icon name="settings" size={22} /></span>
              <span className={styles.modeText}><strong>设置</strong></span>
              <Icon name="chevron" size={18} />
            </button>
          </nav>
        </section>

        <section className={styles.stage} aria-label="校园地图预览与模式操作">
          <div className={styles.stageTop}>
            <div className={styles.stageTitle}>
              <span>{modeTitle.eyebrow}</span>
              <strong>{modeTitle.title}</strong>
            </div>
          </div>

          <div className={styles.map}>
            <MenuMapPreview level={selected.level} theme={theme} />
          </div>

          <div className={styles.stageBottom}>
            {selectedMode === "levels" ? (
              <div className={styles.levelModeBar}>
                <button
                  type="button"
                  data-sfx="select"
                  className={`${styles.levelChoice} ${rightActionFlash ? styles.actionFlash : ""}`}
                  onClick={openLevelMenu}
                >
                  <span>选择关卡</span>
                  <small>浏览全部关卡</small>
                </button>
                <button
                  type="button"
                  data-sfx="task"
                  className={`${styles.levelChoice} ${styles.levelChoiceActive} ${rightActionFlash ? styles.actionFlash : ""}`}
                  onClick={() => onEnterLevel(selected.index)}
                >
                  <span>当前关卡</span>
                  <small>{String(selected.index).padStart(2, "0")} · {selected.level.name}</small>
                </button>
              </div>
            ) : selectedMode === "creative" ? (
              <button
                type="button"
                data-sfx="select"
                className={`${styles.playButton} ${rightActionFlash ? styles.actionFlash : ""}`}
                onClick={onOpenEditor}
              >
                <Icon name="build" size={22} />
                开始编辑
              </button>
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
        <div
          className={styles.levelBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setLevelMenuOpen(false);
          }}
        >
          <section className={styles.levelSheet} role="dialog" aria-modal="true" aria-label="关卡菜单">
            <header>
              <button type="button" className={styles.backButton} onClick={() => setLevelMenuOpen(false)}>
                <Icon name="arrow" size={20} />
                返回
              </button>
              <div>
                <span>关卡菜单</span>
                <strong>选择运营关卡</strong>
              </div>
              <small>{debugEnabled ? "调试模式：全部开放" : `已解锁 ${progress.unlocked} / ${levels.length}`}</small>
            </header>

            <div className={styles.levelCards}>
              {levels.map((item) => {
                const open = unlocked(item.index);
                const stars = progress.stars[item.index] ?? 0;
                return (
                  <button
                    type="button"
                    key={item.index}
                    data-sfx="select"
                    className={`${styles.levelCard} ${menuSelection === item.index ? styles.levelCardActive : ""}`}
                    style={{ "--level-accent": item.accent } as CSSProperties}
                    disabled={!open}
                    onClick={() => selectMenuLevel(item.index)}
                  >
                    <span className={styles.levelNumber}>
                      {open ? String(item.index).padStart(2, "0") : <Icon name="shield" size={18} />}
                    </span>
                    <strong>{open ? item.level.name : "尚未解锁"}</strong>
                    <small>{open ? `${item.mechanic} · ${item.difficulty}` : "完成前置关卡后开放"}</small>
                    <div className={styles.cardStars}>
                      {Array.from({ length: 5 }, (_, star) => (
                        <i key={star} className={star < stars ? styles.cardStarEarned : ""}>★</i>
                      ))}
                    </div>
                  </button>
                );
              })}
            </div>

            <footer>
              <div>
                <span>已选择</span>
                <strong>{menuLevel.level.name}</strong>
              </div>
              <button
                type="button"
                className={styles.enterButton}
                data-sfx="task"
                onClick={() => {
                  onSelectLevel(menuSelection);
                  setLevelMenuOpen(false);
                  onEnterLevel(menuSelection);
                }}
              >
                <Icon name="play" size={22} />
                开始游戏
              </button>
            </footer>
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
        <span>小蓝调度员 v{appVersion}</span>
        <a href="https://hd.berorg.com" target="_blank" rel="noreferrer">黄导</a>
        <button type="button" onClick={onOpenPrivacy}>隐私政策</button>
        <button type="button" onClick={onOpenCredits}>鸣谢</button>
        <button type="button" onClick={onOpenChangelog}>更新日志</button>
      </footer>
    </div>
  );
}
