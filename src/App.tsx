import { useCallback, useEffect, useRef, useState } from "react";
import { audioManager, type SfxName } from "./audio/audioManager";
import { campaignLevelAt, campaignLevels, loadCampaignLevel, mainMenuMap } from "./content/campaign";
import {
  loadCampaignProgress,
  saveCampaignProgress,
  type CampaignProgress,
} from "./content/campaignProgress";
import { clearRunSnapshot, loadRunSnapshot } from "./content/runSave";
import { changelogReleases, creditGroups, privacyPolicy } from "./content/siteContent";
import { EditorScreen } from "./editor/EditorScreen";
import type { MapTheme } from "./render/MapRenderer";
import type { LevelConfig } from "./types/game";
import { GameScreen } from "./ui/GameScreen";
import { InfoPage } from "./ui/InfoPage";
import { LevelBriefing } from "./ui/LevelBriefing";
import { LoadingScreen } from "./ui/LoadingScreen";
import { StartMenu } from "./ui/StartMenu";
import { WorkshopScreen } from "./ui/WorkshopScreen";
import styles from "./App.module.css";

type Screen =
  | "menu"
  | "briefing"
  | "game"
  | "editor"
  | "workshop"
  | "privacy"
  | "credits"
  | "changelog";

export default function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    const requested = new URLSearchParams(window.location.search).get("screen");
    return requested === "editor" ||
      requested === "workshop" ||
      requested === "privacy" ||
      requested === "credits" ||
      requested === "changelog"
      ? requested
      : "menu";
  });
  const [menuIntroEnabled, setMenuIntroEnabled] = useState(true);
  const [progress, setProgress] = useState<CampaignProgress>(loadCampaignProgress);
  const [selectedLevelIndex, setSelectedLevelIndex] = useState(1);
  const [returnToLevelMenu, setReturnToLevelMenu] = useState(false);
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
  const campaignLoadRequest = useRef(0);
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
  }, [theme]);

  useEffect(() => {
    window.scrollTo(0, 0);
    if (screen !== "menu") setMenuIntroEnabled(false);
    if (screen === "menu") setReturnToLevelMenu(false);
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

  const prepareCampaignLevel = async (index: number) => {
    setReturnToLevelMenu(false);
    const campaign = campaignLevelAt(index) ?? campaignLevels[0]!;
    const request = ++campaignLoadRequest.current;
    setSelectedLevelIndex(index);
    setCampaignLoading(true);
    setCampaignLoadError("");
    try {
      const loadedCampaign = await loadCampaignLevel(campaign.index);
      if (request !== campaignLoadRequest.current) return;
      setActiveLevel(loadedCampaign.level);
      setActiveLevelNumber(loadedCampaign.index);
      setCustomRun(false);
      setScreen("briefing");
    } catch {
      if (request === campaignLoadRequest.current) setCampaignLoadError("关卡地图载入失败：" + campaign.name + "，请检查网络后重试。");
    } finally {
      if (request === campaignLoadRequest.current) setCampaignLoading(false);
    }
  };

  const startActiveGame = () => {
    setRunKey((value) => value + 1);
    setGameReady(false);
    setLoading(true);
    setScreen("game");
  };

  const restartGame = () => {
    clearRunSnapshot(activeLevel);
    setRunKey((value) => value + 1);
    setGameReady(false);
    setLoading(true);
    setScreen("game");
  };

  const startFreshGame = () => {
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
    prepareCampaignLevel(Math.min(campaignLevels.length, activeLevelNumber + 1));
  };

  const unlockAllLevels = () => {
    setDebugEnabled(true);
    const next = { ...progress, unlocked: campaignLevels.length };
    setProgress(next);
    saveCampaignProgress(next);
  };

  let content;
  if (screen === "menu") {
    content = (
      <StartMenu
        levels={campaignLevels}
        progress={progress}
        selectedIndex={selectedLevelIndex}
        introEnabled={menuIntroEnabled}
        initialLevelMenuOpen={returnToLevelMenu}
        theme={theme}
        musicEnabled={musicEnabled}
        soundEnabled={soundEnabled}
        debugEnabled={debugEnabled}
        onThemeChange={setTheme}
        onMusicChange={setMusicEnabled}
        onSoundChange={setSoundEnabled}
        onDebugChange={setDebugEnabled}
        onEnterLevel={prepareCampaignLevel}
        onOpenWorkshop={() => setScreen("workshop")}
        onOpenPrivacy={() => setScreen("privacy")}
        onOpenCredits={() => setScreen("credits")}
        onOpenChangelog={() => setScreen("changelog")}
      />
    );
  } else if (screen === "briefing") {
    const campaign = { ...(campaignLevelAt(activeLevelNumber) ?? campaignLevels[0]!), level: activeLevel };
    const savedRun = loadRunSnapshot(activeLevel);
    content = (
      <LevelBriefing
        campaignLevel={campaign}
        bestStars={progress.stars[campaign.index] ?? 0}
        savedGameMinute={savedRun?.snapshot.state.gameMinute ?? null}
        onBack={() => { setReturnToLevelMenu(true); setScreen("menu"); }}
        onStart={startActiveGame}
        onStartFresh={startFreshGame}
      />
    );
  } else if (screen === "privacy") {
    content = (
      <InfoPage
        kind="privacy"
        updatedAt={privacyPolicy.updatedAt}
        intro={privacyPolicy.intro}
        sections={privacyPolicy.sections}
        onBack={() => setScreen("menu")}
      />
    );
  } else if (screen === "credits") {
    content = <InfoPage kind="credits" groups={creditGroups} onBack={() => setScreen("menu")} />;
  } else if (screen === "changelog") {
    content = (
      <InfoPage
        kind="changelog"
        releases={changelogReleases}
        onBack={() => setScreen("menu")}
      />
    );
  } else if (screen === "workshop") {
    content = <WorkshopScreen
      onBack={() => setScreen("menu")}
      onOpenEditor={(level) => { setEditorInitialLevel(level); setScreen("editor"); }}
      onPlaytest={(level) => loadCustomLevel(level, "workshop")}
    />;
  } else if (screen === "editor") {
    content = (
      <EditorScreen
        theme={theme}
        initialLevel={editorInitialLevel}
        onExit={() => setScreen("workshop")}
        onPlaytest={(level) => loadCustomLevel(level, "editor")}
      />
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
            onExit={() => setScreen(customRun ? customReturn : "menu")}
            onRestart={restartGame}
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

  return (
    <div
      key={`${screen}-${activeLevelNumber}`}
      className={styles.page}
      onClick={(event) => {
        const target = event.target;
        if (!(target instanceof Element)) return;
        const button = target.closest("button");
        if (button && !button.hasAttribute("disabled")) {
          const requested = button.dataset.sfx as SfxName | undefined;
          audioManager.playSfx(requested ?? "click");
        }
      }}
    >
      {content}
      {campaignLoading && <div className={styles.loadingNotice} role="status">正在载入关卡地图…</div>}
      {campaignLoadError && <div className={styles.loadingError} role="alert">{campaignLoadError}</div>}
    </div>
  );
}
