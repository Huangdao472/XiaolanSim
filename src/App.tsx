import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { audioManager, type SfxName } from "./audio/audioManager";
import { campaignLevelAt, campaignLevels, loadCampaignLevel, mainMenuMap } from "./content/campaign";
import {
  loadCampaignProgress,
  saveCampaignProgress,
  type CampaignProgress,
} from "./content/campaignProgress";
import { clearRunSnapshot, loadRunSnapshot } from "./content/runSave";
import { appVersion, changelogReleases, creditGroups, privacyPolicy } from "./content/siteContent";
import {
  exitNativeApp,
  hideNativeSplash,
  initNativeLifecycle,
  isNativeApp,
  openExternalUrl,
  registerBackHandler,
  syncNativeTheme,
} from "./lib/nativeBridge";
import type { MapTheme } from "./render/MapRenderer";
import type { LevelConfig } from "./types/game";
import { GameModal, ModalLoadingBody } from "./ui/GameModal";
import { GameScreen } from "./ui/GameScreen";
import { LevelBriefing } from "./ui/LevelBriefing";
import { LoadingScreen } from "./ui/LoadingScreen";
import { StartMenu } from "./ui/StartMenu";
import styles from "./App.module.css";

const EditorScreen = lazy(() =>
  import("./editor/EditorScreen").then((module) => ({ default: module.EditorScreen })),
);
const WorkshopScreen = lazy(() =>
  import("./ui/WorkshopScreen").then((module) => ({ default: module.WorkshopScreen })),
);
const InfoPage = lazy(() =>
  import("./ui/InfoPage").then((module) => ({ default: module.InfoPage })),
);

type Screen =
  | "menu"
  | "game"
  | "editor"
  | "workshop";

type InfoModalKind = "privacy" | "credits" | "changelog" | null;

export default function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    const requested = new URLSearchParams(window.location.search).get("screen");
    return requested === "editor" || requested === "workshop"
      ? requested
      : "menu";
  });
  const [infoModal, setInfoModal] = useState<InfoModalKind>(() => {
    const requested = new URLSearchParams(window.location.search).get("screen");
    return requested === "privacy" || requested === "credits" || requested === "changelog"
      ? requested
      : null;
  });
  const [menuIntroEnabled, setMenuIntroEnabled] = useState(true);
  const [progress, setProgress] = useState<CampaignProgress>(loadCampaignProgress);
  const [selectedLevelIndex, setSelectedLevelIndex] = useState(1);
  const [returnToLevelMenu, setReturnToLevelMenu] = useState(false);
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [briefingSource, setBriefingSource] = useState<"menu" | "levels">("menu");
  const [activeLevel, setActiveLevel] = useState<LevelConfig>(mainMenuMap);
  const [editorInitialLevel, setEditorInitialLevel] = useState<LevelConfig | undefined>();
  const [activeLevelNumber, setActiveLevelNumber] = useState(1);
  const [customRun, setCustomRun] = useState(false);
  const [customReturn, setCustomReturn] = useState<"workshop" | "editor">("workshop");
  const [runKey, setRunKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [gameReady, setGameReady] = useState(false);
  const [campaignLoading, setCampaignLoading] = useState(false);
  const [campaignLoadError, setCampaignLoadError] = useState("");
  const [exitHint, setExitHint] = useState(false);
  const campaignLoadRequest = useRef(0);
  const lastRootBackRef = useRef(0);
  const exitHintTimerRef = useRef<number | null>(null);
  const [theme, setTheme] = useState<MapTheme>(() => {
    const saved = localStorage.getItem("xiaolan-theme");
    return saved === "dark" ? "dark" : "light";
  });
  const [musicEnabled, setMusicEnabled] = useState(
    () => localStorage.getItem("xiaolan-music") !== "off",
  );
  const [soundEnabled, setSoundEnabled] = useState(
    () => localStorage.getItem("xiaolan-sound") !== "off",
  );
  const [debugEnabled, setDebugEnabled] = useState(
    () => localStorage.getItem("xiaolan-debug") === "on",
  );

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem("xiaolan-theme", theme);
    syncNativeTheme(theme);
  }, [theme]);

  useEffect(() => {
    hideNativeSplash();
    const cleanup = initNativeLifecycle({
      onActiveChange: (isActive) => {
        if (!isActive) audioManager.suspendForBackground();
        else audioManager.resumeFromBackground();
      },
      onRootBack: () => {
        const now = Date.now();
        if (now - lastRootBackRef.current <= 2000) {
          exitNativeApp();
          return;
        }
        lastRootBackRef.current = now;
        audioManager.playSfx("select");
        setExitHint(true);
        if (exitHintTimerRef.current !== null) {
          window.clearTimeout(exitHintTimerRef.current);
        }
        exitHintTimerRef.current = window.setTimeout(() => {
          setExitHint(false);
          exitHintTimerRef.current = null;
        }, 2000);
      },
    });
    return () => {
      cleanup();
      if (exitHintTimerRef.current !== null) {
        window.clearTimeout(exitHintTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (infoModal === null) return;
    return registerBackHandler(() => {
      setInfoModal(null);
      return true;
    }, 100);
  }, [infoModal]);

  useEffect(() => {
    if (!briefingOpen) return;
    return registerBackHandler(() => {
      setBriefingOpen(false);
      return true;
    }, 80);
  }, [briefingOpen]);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (screen !== "menu") {
      setMenuIntroEnabled(false);
      setReturnToLevelMenu(false);
    }
  }, [screen]);

  useEffect(() => {
    localStorage.setItem("xiaolan-sound", soundEnabled ? "on" : "off");
    audioManager.setSoundEnabled(soundEnabled);
  }, [soundEnabled]);

  useEffect(() => {
    localStorage.setItem("xiaolan-music", musicEnabled ? "on" : "off");
    audioManager.setMusicEnabled(musicEnabled);
  }, [musicEnabled]);

  useEffect(() => {
    audioManager.setScene(screen === "game" ? "game" : "menu");
  }, [screen]);

  useEffect(() => {
    localStorage.setItem("xiaolan-debug", debugEnabled ? "on" : "off");
    if (debugEnabled) {
      setProgress((current) => {
        if (current.unlocked >= campaignLevels.length) return current;
        const next = { ...current, unlocked: campaignLevels.length };
        saveCampaignProgress(next);
        return next;
      });
    }
  }, [debugEnabled]);

  const prepareCampaignLevel = async (
    index: number,
    source: "menu" | "levels" = "menu",
  ) => {
    const campaign = campaignLevelAt(index) ?? campaignLevels[0]!;
    const request = ++campaignLoadRequest.current;
    setSelectedLevelIndex(index);
    setBriefingSource(source);
    setCampaignLoading(true);
    setCampaignLoadError("");
    try {
      const loadedCampaign = await loadCampaignLevel(campaign.index);
      if (request !== campaignLoadRequest.current) return;
      setActiveLevel(loadedCampaign.level);
      setActiveLevelNumber(loadedCampaign.index);
      setCustomRun(false);
      if (screen !== "menu") {
        setReturnToLevelMenu(source === "levels");
        setScreen("menu");
      }
      setBriefingOpen(true);
    } catch {
      if (request === campaignLoadRequest.current) setCampaignLoadError("关卡地图载入失败：" + campaign.name + "，请检查网络后重试。");
    } finally {
      if (request === campaignLoadRequest.current) setCampaignLoading(false);
    }
  };

  const startActiveGame = () => {
    setBriefingOpen(false);
    setRunKey((value) => value + 1);
    setGameReady(false);
    setLoading(true);
    setScreen("game");
  };

  const startFreshGame = () => {
    setBriefingOpen(false);
    clearRunSnapshot(activeLevel);
    setRunKey((value) => value + 1);
    setGameReady(false);
    setLoading(true);
    setScreen("game");
  };

  const loadCustomLevel = (customLevel: LevelConfig, returnTo: "workshop" | "editor" = customReturn) => {
    setCustomReturn(returnTo);
    setActiveLevel(customLevel);
    setActiveLevelNumber(0);
    setCustomRun(true);
    setRunKey((value) => value + 1);
    setGameReady(false);
    setLoading(true);
    setScreen("game");
  };

  const revealGameDuringExit = useCallback(() => setGameReady(true), []);
  const finishLoading = useCallback(() => setLoading(false), []);

  const recordCompletion = (stars: number, _score: number) => {
    if (customRun || activeLevelNumber < 1) return;
    setProgress((current) => {
      const next = {
        unlocked: Math.max(
          current.unlocked,
          Math.min(campaignLevels.length, activeLevelNumber + 1),
        ),
        stars: {
          ...current.stars,
          [activeLevelNumber]: Math.max(current.stars[activeLevelNumber] ?? 0, stars),
        },
      };
      saveCampaignProgress(next);
      return next;
    });
  };

  const nextLevel = () => {
    if (customRun) {
      setScreen(customReturn);
      return;
    }
    void prepareCampaignLevel(Math.min(campaignLevels.length, activeLevelNumber + 1), "levels");
  };

  const unlockAllLevels = () => {
    setDebugEnabled(true);
    const next = { ...progress, unlocked: campaignLevels.length };
    setProgress(next);
    saveCampaignProgress(next);
  };

  let content;
  if (screen === "menu") {
    const campaign = { ...(campaignLevelAt(activeLevelNumber) ?? campaignLevels[0]!), level: activeLevel };
    const savedRun = briefingOpen ? loadRunSnapshot(activeLevel) : null;
    content = (
      <>
        <StartMenu
          levels={campaignLevels}
          progress={progress}
          selectedIndex={selectedLevelIndex}
          introEnabled={menuIntroEnabled}
          initialLevelMenuOpen={returnToLevelMenu}
          keepLevelMenuOnSelect
          briefingOpen={briefingOpen}
          theme={theme}
          musicEnabled={musicEnabled}
          soundEnabled={soundEnabled}
          debugEnabled={debugEnabled}
          onThemeChange={setTheme}
          onMusicChange={setMusicEnabled}
          onSoundChange={setSoundEnabled}
          onDebugChange={setDebugEnabled}
          onEnterLevel={prepareCampaignLevel}
          onOpenWorkshop={() => { setBriefingOpen(false); setScreen("workshop"); }}
          onOpenPrivacy={() => setInfoModal("privacy")}
          onOpenCredits={() => setInfoModal("credits")}
          onOpenChangelog={() => setInfoModal("changelog")}
        />
        {briefingOpen && (
          <LevelBriefing
            campaignLevel={campaign}
            bestStars={progress.stars[campaign.index] ?? 0}
            savedGameMinute={savedRun?.snapshot.state.gameMinute ?? null}
            backLabel={briefingSource === "levels" ? "返回选关" : "返回主菜单"}
            onBack={() => setBriefingOpen(false)}
            onStart={startActiveGame}
            onStartFresh={startFreshGame}
          />
        )}
      </>
    );
  } else if (screen === "workshop") {
    content = (
      <Suspense fallback={<div className={styles.loadingNotice} role="status">正在载入创意工坊…</div>}>
        <WorkshopScreen
          onBack={() => setScreen("menu")}
          onOpenEditor={(level) => { setEditorInitialLevel(level); setScreen("editor"); }}
          onPlaytest={(level) => loadCustomLevel(level, "workshop")}
        />
      </Suspense>
    );
  } else if (screen === "editor") {
    content = (
      <Suspense fallback={<div className={styles.loadingNotice} role="status">正在载入地图编辑器…</div>}>
        <EditorScreen
          theme={theme}
          initialLevel={editorInitialLevel}
          onExit={() => setScreen("workshop")}
          onPlaytest={(level) => loadCustomLevel(level, "editor")}
        />
      </Suspense>
    );
  } else {
    content = (
      <>
        <div
          className={`${styles.gameLayer} ${gameReady || !loading ? styles.gameLayerVisible : ""}`}
          aria-hidden={loading && !gameReady}
        >
          <GameScreen
            key={`${activeLevel.id}-${runKey}`}
            level={activeLevel}
            levelNumber={activeLevelNumber}
            theme={theme}
            debugEnabled={debugEnabled}
            loading={loading && !gameReady}
            musicEnabled={musicEnabled}
            soundEnabled={soundEnabled}
            onThemeChange={setTheme}
            onMusicChange={setMusicEnabled}
            onSoundChange={setSoundEnabled}
            onDebugChange={setDebugEnabled}
            onExit={() => {
              setBriefingOpen(false);
              setReturnToLevelMenu(false);
              setScreen(customRun ? customReturn : "menu");
            }}
            onRestart={startFreshGame}
            onLoadLevel={loadCustomLevel}
            onLevelComplete={recordCompletion}
            onNextLevel={nextLevel}
            onUnlockAll={unlockAllLevels}
            hasNextLevel={!customRun && activeLevelNumber < campaignLevels.length}
          />
        </div>
        {loading && (
          <LoadingScreen
            levelName={activeLevel.name}
            levelNumber={activeLevelNumber}
            onExitStart={revealGameDuringExit}
            onComplete={finishLoading}
          />
        )}
      </>
    );
  }

  const infoMeta =
    infoModal === "privacy"
      ? { eyebrow: "PRIVACY POLICY", title: "隐私政策" }
      : infoModal === "credits"
        ? { eyebrow: "CREDITS", title: "鸣谢" }
        : { eyebrow: "CHANGELOG", title: "更新日志" };

  return (
    <div
      key={screen}
      className={styles.page}
      onClick={(event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const anchor = target.closest("a[href]");
        if (anchor instanceof HTMLAnchorElement && isNativeApp()) {
          const href = anchor.getAttribute("href") ?? "";
          if (/^https?:\/\//i.test(href)) {
            event.preventDefault();
            void openExternalUrl(href);
            return;
          }
        }
        const button = target.closest("button");
        if (button && !button.hasAttribute("disabled")) {
          const requested = button.dataset.sfx;
          if (requested === "none") return;
          audioManager.playSfx((requested as SfxName | undefined) ?? "click");
        }
      }}
    >
      {content}
      <GameModal
        open={infoModal !== null}
        eyebrow={infoMeta.eyebrow}
        title={infoMeta.title}
        size="lg"
        footerNote={`小蓝调度员 v${appVersion} · 黄导`}
        onClose={() => setInfoModal(null)}
      >
        <Suspense fallback={<ModalLoadingBody label={`正在加载${infoMeta.title}…`} />}>
          {infoModal === "privacy" ? (
            <InfoPage
              kind="privacy"
              updatedAt={privacyPolicy.updatedAt}
              intro={privacyPolicy.intro}
              sections={privacyPolicy.sections}
            />
          ) : infoModal === "credits" ? (
            <InfoPage kind="credits" groups={creditGroups} />
          ) : infoModal === "changelog" ? (
            <InfoPage kind="changelog" releases={changelogReleases} />
          ) : null}
        </Suspense>
      </GameModal>
      {campaignLoading && <div className={styles.loadingNotice} role="status">正在载入关卡地图…</div>}
      {campaignLoadError && <div className={styles.loadingError} role="alert">{campaignLoadError}</div>}
      {exitHint && <div className={styles.exitToast} role="status">再按一次退出小蓝调度员</div>}
    </div>
  );
}
