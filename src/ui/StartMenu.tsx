import { useEffect, useRef, useState } from "react";
import type { CampaignLevel } from "../content/campaign";
import mainMapJson from "../content/maps/main.json";
import { parseLevelConfig } from "../content/loadLevel";
import type { CampaignProgress } from "../content/campaignProgress";
import { appVersion } from "../content/siteContent";
import type { MapTheme } from "../render/MapRenderer";
import { Icon } from "./Icons";
import { SettingsModal } from "./SettingsModal";
import { WorkshopMapPreview } from "./WorkshopScreen";
import styles from "./StartMenu.module.css";

interface StartMenuProps {
  levels: CampaignLevel[];
  progress: CampaignProgress;
  selectedIndex: number;
  introEnabled?: boolean;
  initialLevelMenuOpen?: boolean;
  theme: MapTheme;
  musicEnabled: boolean;
  soundEnabled: boolean;
  debugEnabled: boolean;
  onEnterLevel: (index: number) => void;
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
  { id: "levels" as const, icon: "flag" as const, label: "关卡模式" },
  { id: "infinite" as const, icon: "infinity" as const, label: "无限模式" },
  { id: "creative" as const, icon: "build" as const, label: "创意工坊" },
];

const mainMenuMap = parseLevelConfig(mainMapJson);

function MenuMapPreview() {
  return <WorkshopMapPreview level={mainMenuMap} className={styles.menuMapPreview} fitContent />;
}

export function StartMenu({
  levels,
  progress,
  selectedIndex,
  introEnabled = true,
  initialLevelMenuOpen = false,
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
  const levelSheetRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!levelMenuOpen) return;
    const previousFocus = document.activeElement;
    const sheet = levelSheetRef.current;
    sheet?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setLevelMenuOpen(false);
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
  }, [levelMenuOpen]);

  const selected = levels.find((item) => item.index === selectedIndex) ?? levels[0];
  if (!selected) return null;

  const unlocked = (index: number) => debugEnabled || index <= progress.unlocked;
  const openLevelMenu = () => setLevelMenuOpen(true);

  const modeTitle = selectedMode === "infinite"
    ? { eyebrow: "持续运营", title: "无限模式" }
    : { eyebrow: "关卡模式", title: "校园运营" };

  return (
    <div className={`${styles.screen} ${introEnabled ? styles.intro : ""}`}>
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
                  onClick={() => mode.id === "creative" ? onOpenWorkshop() : setSelectedMode(mode.id)}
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
            <MenuMapPreview />
          </div>

          <div className={styles.stageBottom}>
            {selectedMode === "levels" ? (
              <div className={styles.levelModeBar}>
                <button
                  type="button"
                  data-sfx="select"
                  className={styles.levelChoice}
                  onClick={openLevelMenu}
                >
                  <span>选择关卡</span>
                  <small>浏览全部关卡</small>
                </button>
                <button
                  type="button"
                  data-sfx="task"
                  className={`${styles.levelChoice} ${styles.levelChoiceActive}`}
                  onClick={() => onEnterLevel(selected.index)}
                >
                  <span>开始调度</span>
                  <small>{String(selected.index).padStart(2, "0")} · {selected.name}</small>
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
        <div
          className={styles.levelBackdrop}
          onPointerDown={(event) => {
            if (event.target === event.currentTarget) setLevelMenuOpen(false);
          }}
        >
          <section ref={levelSheetRef} className={styles.levelSheet} role="dialog" aria-modal="true" aria-label="关卡菜单">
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
                    className={styles.levelCard}
                    disabled={!open}
                    onClick={() => {
                       setLevelMenuOpen(false);
                       if (open) onEnterLevel(item.index);
                     }}
                  >
                    <span className={styles.levelNumber}>
                      {open ? String(item.index).padStart(2, "0") : <Icon name="shield" size={18} />}
                    </span>
                    <strong>{open ? item.name : "尚未解锁"}</strong>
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
