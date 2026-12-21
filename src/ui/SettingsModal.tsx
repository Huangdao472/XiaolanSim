import { useRef } from "react";
import type { CSSProperties } from "react";
import { audioManager } from "../audio/audioManager";
import type { MapTheme } from "../render/MapRenderer";
import { GameModal } from "./GameModal";
import { Icon } from "./Icons";
import styles from "./SettingsModal.module.css";

interface SettingsModalProps {
  open: boolean;
  theme: MapTheme;
  musicEnabled: boolean;
  soundEnabled: boolean;
  musicVolume?: number;
  soundVolume?: number;
  debugEnabled: boolean;
  showDebugSection?: boolean;
  inGameActions?: {
    stageLabel: string;
    gameTime: string;
    onRestart: () => void;
    onExit: () => void;
  };
  onThemeChange: (theme: MapTheme) => void;
  onMusicChange: (enabled: boolean) => void;
  onSoundChange: (enabled: boolean) => void;
  onMusicVolumeChange?: (volume: number) => void;
  onSoundVolumeChange?: (volume: number) => void;
  onDebugChange: (enabled: boolean) => void;
  onResetFreshPlay?: () => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  theme,
  musicEnabled,
  soundEnabled,
  musicVolume = 80,
  soundVolume = 80,
  debugEnabled,
  showDebugSection = false,
  inGameActions,
  onThemeChange,
  onMusicChange,
  onSoundChange,
  onMusicVolumeChange,
  onSoundVolumeChange,
  onDebugChange,
  onResetFreshPlay,
  onClose,
}: SettingsModalProps) {
  const lastMusicVolRef = useRef(musicVolume > 0 ? musicVolume : 80);
  const lastSoundVolRef = useRef(soundVolume > 0 ? soundVolume : 80);
  if (musicVolume > 0) lastMusicVolRef.current = musicVolume;
  if (soundVolume > 0) lastSoundVolRef.current = soundVolume;

  const effectiveMusic = musicEnabled ? musicVolume : 0;
  const effectiveSound = soundEnabled ? soundVolume : 0;

  const toggleMusicMute = () => {
    if (effectiveMusic > 0) {
      audioManager.playSfx("toggleOff");
      onMusicChange(false);
    } else {
      audioManager.playSfx("toggleOn");
      if (musicVolume <= 0) onMusicVolumeChange?.(lastMusicVolRef.current || 80);
      onMusicChange(true);
    }
  };

  const toggleSoundMute = () => {
    if (effectiveSound > 0) {
      audioManager.playSfx("toggleOff");
      onSoundChange(false);
    } else {
      const restored = soundVolume > 0 ? soundVolume : (lastSoundVolRef.current || 80);
      audioManager.setSoundVolume(restored / 100);
      audioManager.setSoundEnabled(true);
      audioManager.playSfx("toggleOn");
      if (soundVolume <= 0) onSoundVolumeChange?.(restored);
      onSoundChange(true);
    }
  };

  return (
    <GameModal
      open={open}
      eyebrow={inGameActions ? "PAUSE MENU" : "SETTINGS"}
      title={inGameActions ? "系统菜单与设置" : "游戏设置"}
      footerNote={inGameActions ? "打开菜单时已自动挂起，运营进度实时自动保存。" : "设置会自动保存在当前浏览器中。"}
      onClose={onClose}
    >
      {inGameActions && (
        <div className={styles.section}>
          <div className={styles.runSummaryRow}>
            <span className={styles.icon}><Icon name="pause" size={17} /></span>
            <div className={styles.runSummaryMeta}>
              <strong>本局已挂起</strong>
              <small>{inGameActions.stageLabel} {inGameActions.gameTime}</small>
            </div>
            <button
              type="button"
              data-sfx="toggleOn"
              className="mg-btn mg-btn--sm"
              onClick={onClose}
            >
              <Icon name="play" size={14} />
              继续调度
            </button>
          </div>
          <div className={styles.runActionGrid}>
            <button
              type="button"
              className="mg-btn mg-btn--white mg-btn--sm"
              onClick={() => {
                onClose();
                inGameActions.onRestart();
              }}
            >
              <Icon name="restart" size={14} />
              重开本局
            </button>
            <button
              type="button"
              data-sfx="modalClose"
              className="mg-btn mg-btn--white mg-btn--sm"
              onClick={() => {
                onClose();
                inGameActions.onExit();
              }}
            >
              <Icon name="exit" size={14} />
              退出关卡
            </button>
          </div>
        </div>
      )}
      <div className={styles.section}>
        <div className={styles.sectionTitle}>
          <span className={styles.icon}><Icon name="sun" size={18} /></span>
          <div>
            <strong>界面外观</strong>
            <small>选择白色或黑色游戏模式</small>
          </div>
        </div>
        <div className={styles.themeOptions}>
          <button
            type="button"
            data-sfx="select"
            className={theme === "light" ? styles.active : ""}
            onClick={() => onThemeChange("light")}
          >
            <span className={styles.lightSwatch}>
              <i /><i /><i />
            </span>
            <span><Icon name="sun" size={15} />白色模式</span>
          </button>
          <button
            type="button"
            data-sfx="select"
            className={theme === "dark" ? styles.active : ""}
            onClick={() => onThemeChange("dark")}
          >
            <span className={styles.darkSwatch}>
              <i /><i /><i />
            </span>
            <span><Icon name="moon" size={15} />黑色模式</span>
          </button>
        </div>
      </div>

      <div className={styles.section}>
        {/* Windows 风格一体化静音图标 + 音量滑动条 */}
        <div className={styles.mixerRow}>
          <button
            type="button"
            data-sfx="none"
            className={`${styles.muteBtn} ${effectiveMusic === 0 ? styles.muteBtnOff : ""}`}
            onClick={toggleMusicMute}
            aria-label={effectiveMusic > 0 ? "静音背景音乐" : "恢复背景音乐"}
            aria-pressed={effectiveMusic === 0}
            title={effectiveMusic > 0 ? "点击静音" : "点击恢复音量"}
          >
            <Icon name={effectiveMusic > 0 ? "sound" : "soundOff"} size={18} />
          </button>
          <div className={styles.mixerBody}>
            <div className={styles.mixerHeader}>
              <strong>背景音乐</strong>
              <span className={`${styles.mixerValue} ${effectiveMusic === 0 ? styles.mixerValueMuted : ""}`}>
                {effectiveMusic}%
              </span>
            </div>
            <input
              type="range"
              className={`${styles.mixerSlider} ${effectiveMusic === 0 ? styles.mixerSliderMuted : ""}`}
              min={0}
              max={100}
              step={1}
              value={effectiveMusic}
              aria-label="背景音乐音量"
              style={{ "--pct": `${effectiveMusic}%` } as CSSProperties}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (next === 0) {
                  onMusicChange(false);
                } else {
                  onMusicVolumeChange?.(next);
                  if (!musicEnabled) onMusicChange(true);
                }
              }}
            />
          </div>
        </div>

        <div className={styles.mixerRow}>
          <button
            type="button"
            data-sfx="none"
            className={`${styles.muteBtn} ${effectiveSound === 0 ? styles.muteBtnOff : ""}`}
            onClick={toggleSoundMute}
            aria-label={effectiveSound > 0 ? "静音游戏音效" : "恢复游戏音效"}
            aria-pressed={effectiveSound === 0}
            title={effectiveSound > 0 ? "点击静音" : "点击恢复音量"}
          >
            <Icon name={effectiveSound > 0 ? "spark" : "soundOff"} size={18} />
          </button>
          <div className={styles.mixerBody}>
            <div className={styles.mixerHeader}>
              <strong>游戏音效</strong>
              <span className={`${styles.mixerValue} ${effectiveSound === 0 ? styles.mixerValueMuted : ""}`}>
                {effectiveSound}%
              </span>
            </div>
            <input
              type="range"
              className={`${styles.mixerSlider} ${effectiveSound === 0 ? styles.mixerSliderMuted : ""}`}
              min={0}
              max={100}
              step={1}
              value={effectiveSound}
              aria-label="游戏音效音量"
              style={{ "--pct": `${effectiveSound}%` } as CSSProperties}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (next === 0) {
                  onSoundChange(false);
                } else {
                  audioManager.setSoundVolume(next / 100);
                  onSoundVolumeChange?.(next);
                  if (!soundEnabled) {
                    audioManager.setSoundEnabled(true);
                    onSoundChange(true);
                  }
                }
              }}
              onPointerUp={() => {
                if (effectiveSound > 0) audioManager.playSfx("select");
              }}
              onKeyUp={() => {
                if (effectiveSound > 0) audioManager.playSfx("select");
              }}
            />
          </div>
        </div>

        {(showDebugSection || debugEnabled) && (
          <>
            <label className={styles.settingRow}>
              <span className={styles.icon}><Icon name="debug" size={18} /></span>
              <span>
                <strong>调试功能</strong>
                <small>显示调试入口，并开放全部关卡</small>
              </span>
              <input
                type="checkbox"
                checked={debugEnabled}
                onChange={(event) => {
                  const next = event.target.checked;
                  audioManager.playSfx(next ? "toggleOn" : "toggleOff");
                  onDebugChange(next);
                }}
              />
              <i className={styles.switch} />
            </label>
            {debugEnabled && onResetFreshPlay && (
              <button
                type="button"
                data-sfx="task"
                className={styles.debugActionBtn}
                onClick={onResetFreshPlay}
              >
                <span className={styles.icon}><Icon name="restart" size={17} /></span>
                <span>
                  <strong>以全新游玩模式刷新测试</strong>
                  <small>清空关卡进度、局内存档与教学标记并关闭调试后刷新</small>
                </span>
                <span className={styles.debugActionTag}>重置</span>
              </button>
            )}
          </>
        )}
      </div>
    </GameModal>
  );
}
