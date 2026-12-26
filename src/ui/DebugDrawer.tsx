import { useRef, useState } from "react";
import { formatDayTime } from "../lib/format";
import { exportJsonFileNative, exportJsonFileWeb, isNativeApp } from "../lib/nativeBridge";
import type { GameEngine } from "../sim/GameEngine";
import { Icon } from "./Icons";
import styles from "./DebugDrawer.module.css";

interface DebugDrawerProps {
  engine: GameEngine;
  open: boolean;
  selectedStationId: string;
  showGrid: boolean;
  showRoutes: boolean;
  onShowGrid: (value: boolean) => void;
  onShowRoutes: (value: boolean) => void;
  onClose: () => void;
  onRefresh: () => void;
  onRestart: () => void;
  onExit: () => void;
  onUnlockAll: () => void;
  onReplayTutorial?: () => void;
  onResetTutorials?: () => void;
  onResetFreshPlay?: () => void;
  onImportLevel: (raw: unknown) => void;
}

export function DebugDrawer({
  engine,
  open,
  selectedStationId,
  showGrid,
  showRoutes,
  onShowGrid,
  onShowRoutes,
  onClose,
  onRefresh,
  onRestart,
  onExit,
  onUnlockAll,
  onReplayTutorial,
  onResetTutorials,
  onResetFreshPlay,
  onImportLevel,
}: DebugDrawerProps) {
  const state = engine.getState();
  const levelSpan = state.level.endMinute - state.level.startMinute;
  const isEndless = Boolean(state.endless?.enabled);
  const endlessDayBase = isEndless
    ? Math.max(0, Math.floor((state.gameMinute - 360) / 1440)) * 1440
    : 0;
  const nightPrepWin = state.level.demandWindows.find((w) => w.phaseKind === "night_prep");
  const rawJumpTimes = isEndless
    ? [
        { minute: endlessDayBase + 455, note: "早八" },
        { minute: endlessDayBase + 700, note: "午峰" },
        { minute: endlessDayBase + 1040, note: "晚峰" },
        { minute: endlessDayBase + (nightPrepWin?.startMinute ?? 1350) + 2, note: "夜间预置" },
        { minute: endlessDayBase + 1800, note: "次日破晓" },
        { minute: endlessDayBase + 1800 + 1440, note: "+2天黎明" },
      ]
    : [
        { minute: state.level.startMinute + Math.min(20, levelSpan), note: "开局" },
        { minute: state.level.startMinute + Math.round(levelSpan * 0.3), note: "前段" },
        ...(nightPrepWin
          ? [
              { minute: nightPrepWin.startMinute + 2, note: "夜间预置" },
              { minute: nightPrepWin.endMinute, note: "次日破晓" },
            ]
          : [
              { minute: state.level.startMinute + Math.round(levelSpan * 0.5), note: "中段" },
              { minute: state.level.startMinute + Math.round(levelSpan * 0.62), note: "峰值" },
            ]),
        { minute: state.level.startMinute + Math.round(levelSpan * 0.8), note: "后段" },
        { minute: Math.max(state.level.startMinute, state.level.endMinute - 10), note: "收尾" },
      ];
  const jumpTimes = rawJumpTimes.map((item) => ({
    ...item,
    label: formatDayTime(item.minute, state.level.startMinute, isEndless),
  }));
  const selectedConfig = state.level.stations.find((station) => station.id === selectedStationId);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState<string | null>(null);

  if (!open) return null;

  const jump = (minute: number) => {
    engine.jumpTo(minute);
    onRefresh();
  };

  const exportMap = () => {
    const json = JSON.stringify(state.level, null, 2);
    const filename = `${state.level.id}.json`;
    if (!isNativeApp()) {
      exportJsonFileWeb(filename, json);
      return;
    }
    setImportError(null);
    void exportJsonFileNative(filename, json).catch(() => {
      setImportError("导出地图失败，请检查存储权限后重试");
    });
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    setImportError(null);
    try {
      const raw = JSON.parse(await file.text()) as unknown;
      onImportLevel(raw);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : "地图文件无法解析");
    }
  };

  return (
    <div className={styles.backdrop} onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className={styles.drawer} role="dialog" aria-modal="true" aria-label="调试工具">
        <header className={styles.header}>
          <div>
            <span><Icon name="debug" size={16} /> DEVELOPER TOOLS</span>
            <h2>运营调试台</h2>
          </div>
        </header>

        <div className={styles.content}>
          <section className={styles.section}>
            <div className={styles.sectionTitle}>
              <span>01</span>
              <div><strong>时间旅行</strong><small>快速检查不同潮汐窗口</small></div>
            </div>
            <div className={styles.timeGrid}>
              {jumpTimes.map((item, idx) => (
                <button type="button" key={`${item.minute}-${idx}`} onClick={() => jump(item.minute)}>
                  <strong>{item.label}</strong>
                  <small>{item.note}</small>
                </button>
              ))}
            </div>
            <button
              type="button"
              className={styles.wideButton}
              onClick={() => {
                engine.triggerPeakPreview();
                onRefresh();
              }}
            >
              <Icon name="spark" size={16} />
              注入客流并跳到本关高峰
            </button>
          </section>

          <section className={styles.section}>
            <div className={styles.sectionTitle}>
              <span>02</span>
              <div><strong>选中站状态</strong><small>{selectedConfig?.name ?? "尚未选站"}</small></div>
            </div>
            <div className={styles.stateBox}>
              <div><span>当前时间</span><strong>{formatDayTime(state.gameMinute, state.level.startMinute, isEndless)}</strong></div>
              <div><span>可用车辆</span><strong>{engine.getStation(selectedStationId)?.availableBikes ?? 0}</strong></div>
              <div><span>等待人数</span><strong>{engine.getStation(selectedStationId)?.waitingStudents ?? 0}</strong></div>
              <div><span>随机种子</span><strong>{state.seed}</strong></div>
            </div>
            <div className={styles.buttonRow}>
              <button type="button" onClick={() => { engine.addBikes(selectedStationId, 10); onRefresh(); }}>
                站点 +10 辆
              </button>
              <button type="button" onClick={() => { engine.spawnStudents(selectedStationId, 20); onRefresh(); }}>
                等待 +20 人
              </button>
              <button type="button" onClick={() => { engine.addFunds(1000); onRefresh(); }}>
                资金 +¥1000
              </button>
            </div>
          </section>

          <section className={styles.section}>
            <div className={styles.sectionTitle}>
              <span>03</span>
              <div><strong>地图渲染</strong><small>检查路网与坐标关系</small></div>
            </div>
            <label className={styles.toggle}>
              <span><Icon name="map" size={15} />显示坐标网格</span>
              <input type="checkbox" checked={showGrid} onChange={(event) => onShowGrid(event.target.checked)} />
              <i />
            </label>
            <label className={styles.toggle}>
              <span><Icon name="route" size={15} />显示路段基础用时</span>
              <input type="checkbox" checked={showRoutes} onChange={(event) => onShowRoutes(event.target.checked)} />
              <i />
            </label>
          </section>

          <section className={styles.section}>
            <div className={styles.sectionTitle}>
              <span>04</span>
              <div><strong>地图配置</strong><small>导出或导入自定义关卡 JSON</small></div>
            </div>
            <div className={styles.fileActions}>
              <button type="button" onClick={exportMap}>
                <Icon name="download" size={16} />
                导出当前配置
              </button>
              <button type="button" onClick={() => fileInputRef.current?.click()}>
                <Icon name="upload" size={16} />
                导入 JSON
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept={isNativeApp() ? ".json,application/json,text/plain,*/*" : ".json,application/json"}
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  void importFile(file);
                }}
              />
            </div>
            {importError && <p className={styles.error}>{importError}</p>}
            <p className={styles.schemaNote}>
              导入时会校验站点引用、坐标和路网端点；不符合配置契约时会保留当前关卡。
            </p>
          </section>

          <section className={styles.section}>
            <div className={styles.sectionTitle}>
              <span>05</span>
              <div><strong>会话操作</strong><small>确定性种子固定为当前值</small></div>
            </div>
            <div className={styles.buttonRow}>
              <button type="button" onClick={onRestart}><Icon name="restart" size={15} />重开本关</button>
              <button type="button" onClick={onExit}><Icon name="map" size={15} />返回菜单</button>
            </div>
            <button type="button" className={styles.wideButton} onClick={onUnlockAll}>
              <Icon name="flag" size={16} />
              解锁全部关卡（保留教学）
            </button>
            {onReplayTutorial && (
              <button type="button" className={styles.wideButton} onClick={onReplayTutorial}>
                <Icon name="lightbulb" size={16} />
                重播本关新手教学
              </button>
            )}
            {onResetTutorials && (
              <button type="button" className={styles.wideButton} onClick={onResetTutorials}>
                <Icon name="spark" size={16} />
                重置全部关卡教学标记
              </button>
            )}
            {onResetFreshPlay && (
              <button type="button" className={styles.wideButton} onClick={onResetFreshPlay}>
                <Icon name="restart" size={16} />
                以全新游玩模式刷新测试
              </button>
            )}
          </section>
        </div>

        <footer className={styles.footer}>
          <kbd>D</kbd> 打开调试
          <span />
          <kbd>Space</kbd> 暂停
          <span />
          <kbd>Esc</kbd> 关闭
        </footer>
      </aside>
    </div>
  );
}
