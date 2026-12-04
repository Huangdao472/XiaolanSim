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
  debugEnabled: boolean;
  onThemeChange: (theme: MapTheme) => void;
  onMusicChange: (enabled: boolean) => void;
  onSoundChange: (enabled: boolean) => void;
  onDebugChange: (enabled: boolean) => void;
  onClose: () => void;
}

export function SettingsModal({
  open,
  theme,
  musicEnabled,
  soundEnabled,
  debugEnabled,
  onThemeChange,
  onMusicChange,
  onSoundChange,
  onDebugChange,
  onClose,
}: SettingsModalProps) {
  return (
    <GameModal
      open={open}
      eyebrow="SETTINGS"
      title="游戏设置"
      footerNote="设置会自动保存在当前浏览器中。"
      onClose={onClose}
    >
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
        <label className={styles.settingRow}>
          <span className={styles.icon}><Icon name="sound" size={18} /></span>
          <span>
            <strong>背景音乐</strong>
            <small>主菜单与游戏使用不同的背景音乐</small>
          </span>
          <input
            type="checkbox"
            checked={musicEnabled}
            onChange={(event) => {
              const next = event.target.checked;
              audioManager.playSfx(next ? "toggleOn" : "toggleOff");
              onMusicChange(next);
            }}
          />
          <i className={styles.switch} />
        </label>
        <label className={styles.settingRow}>
          <span className={styles.icon}><Icon name="spark" size={18} /></span>
          <span>
            <strong>游戏音效</strong>
            <small>站点点击、调运与到达提示音</small>
          </span>
          <input
            type="checkbox"
            checked={soundEnabled}
            onChange={(event) => {
              const next = event.target.checked;
              if (next) {
                audioManager.setSoundEnabled(true);
                audioManager.playSfx("toggleOn");
              } else {
                audioManager.playSfx("toggleOff");
              }
              onSoundChange(next);
            }}
          />
          <i className={styles.switch} />
        </label>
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
      </div>
    </GameModal>
  );
}
