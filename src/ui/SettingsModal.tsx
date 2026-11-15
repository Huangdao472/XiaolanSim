import type { MapTheme } from "../render/MapRenderer";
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
  if (!open) return null;

  return (
    <div
      className={styles.backdrop}
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section className={styles.modal} role="dialog" aria-modal="true" aria-label="游戏设置">
        <header>
          <div>
            <span>SETTINGS</span>
            <h2>游戏设置</h2>
          </div>
        </header>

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
              onChange={(event) => onMusicChange(event.target.checked)}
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
              onChange={(event) => onSoundChange(event.target.checked)}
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
              onChange={(event) => onDebugChange(event.target.checked)}
            />
            <i className={styles.switch} />
          </label>
        </div>

        <footer>
          <p>设置会自动保存在当前浏览器中。</p>
          <button type="button" onClick={onClose}>完成</button>
        </footer>
      </section>
    </div>
  );
}
