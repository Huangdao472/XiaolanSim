import { parseLevelConfig } from "./loadLevel";
import mainMapJson from "./maps/main.json";
import tutorialJson from "./maps/tutorial.json";
import level2Json from "./maps/level-2.json";
import level3Json from "./maps/level-3.json";
import level4Json from "./maps/level-4.json";
import level5Json from "./maps/level-5.json";
import level6Json from "./maps/level-6.json";
import level7Json from "./maps/level-7.json";
import level8Json from "./maps/level-8.json";
import level9Json from "./maps/level-9.json";
import level10Json from "./maps/level-10.json";
import level11Json from "./maps/level-11.json";
import level12Json from "./maps/level-12.json";
import type { LevelConfig } from "../types/game";

export interface CampaignChapter {
  id: 1 | 2;
  code: string;
  name: string;
  summary: string;
  levelCount: number;
}

export const campaignChapters: CampaignChapter[] = [
  {
    id: 1,
    code: "第一章",
    name: "现场调度",
    summary: "循序解锁手操、维保、停表拖拽、一键补清与循环专线",
    levelCount: 6,
  },
  {
    id: 2,
    code: "第二章",
    name: "全域运筹",
    summary: "进阶折返接力、跨夜车辆预置与双宿舍大校园协同，直通无限跨日模式",
    levelCount: 6,
  },
];

export interface CampaignLevel {
  index: number;
  chapter: 1 | 2;
  stageCode: string;
  name: string;
  difficulty: string;
  accent: string;
  mechanic: string;
}

export interface LoadedCampaignLevel extends CampaignLevel {
  level: LevelConfig;
}

export interface UnlockedTools {
  workers: boolean;
  tacticalPause: boolean;
  dragDispatch: boolean;
  smartStationActions: boolean;
  loopDispatch: boolean;
}

export function resolveUnlockedTools(options: {
  level: LevelConfig;
  levelNumber: number;
  highestUnlocked: number;
  debugEnabled: boolean;
  customRun: boolean;
}): UnlockedTools {
  const { level, levelNumber, highestUnlocked, debugEnabled, customRun } = options;
  const workers = !level.disableMaintenance && level.unit.workerCount > 0;
  if (customRun || debugEnabled || levelNumber <= 0 || levelNumber >= 7) {
    return {
      workers,
      tacticalPause: true,
      dragDispatch: true,
      smartStationActions: true,
      loopDispatch: true,
    };
  }
  const effectiveTier = Math.max(levelNumber, highestUnlocked);
  return {
    workers,
    tacticalPause: true,
    dragDispatch: effectiveTier >= 3,
    smartStationActions: effectiveTier >= 4,
    loopDispatch: effectiveTier >= 5,
  };
}

export const mainMenuMap = parseLevelConfig(mainMapJson);

const campaignMetadata: CampaignLevel[] = [
  { index: 1, chapter: 1, stageCode: "1-1", name: "晨间通勤", difficulty: "基础搬运", accent: "#1779f3", mechanic: "纯拖车搬运" },
  { index: 2, chapter: 1, stageCode: "1-2", name: "续航告急", difficulty: "维修补电", accent: "#078f91", mechanic: "亏电与维修工" },
  { index: 3, chapter: 1, stageCode: "1-3", name: "双楼压力", difficulty: "拖拽派车", accent: "#6a67d9", mechanic: "停表拖拽派车" },
  { index: 4, chapter: 1, stageCode: "1-4", name: "午间潮涌", difficulty: "一键补清", accent: "#c07627", mechanic: "一键补车清淤" },
  { index: 5, chapter: 1, stageCode: "1-5", name: "全天分流", difficulty: "循环专线", accent: "#d14f61", mechanic: "循环往返专线" },
  { index: 6, chapter: 1, stageCode: "1-6", name: "极限调度", difficulty: "终章考核", accent: "#9137b8", mechanic: "第一章综合" },
  { index: 7, chapter: 2, stageCode: "2-1", name: "课间折返", difficulty: "短周期换向", accent: "#0c8f91", mechanic: "无空窗三连折返" },
  { index: 8, chapter: 2, stageCode: "2-2", name: "跨区接力", difficulty: "三心接力", accent: "#c07627", mechanic: "三中心运力蓄水" },
  { index: 9, chapter: 2, stageCode: "2-3", name: "晚峰协奏", difficulty: "连续晚峰", accent: "#c44673", mechanic: "高压晚峰与控淤" },
  { index: 10, chapter: 2, stageCode: "2-4", name: "守夜布阵", difficulty: "跨夜预置", accent: "#3f63d8", mechanic: "傍晚至次日午间" },
  { index: 11, chapter: 2, stageCode: "2-5", name: "双苑环线", difficulty: "12 站双宿", accent: "#12896d", mechanic: "双宿舍片区协同" },
  { index: 12, chapter: 2, stageCode: "2-6", name: "昼夜终章", difficulty: "终章大考", accent: "#8c35b8", mechanic: "双宿跨夜大考" },
];

const campaignMaps = [tutorialJson, level2Json, level3Json, level4Json, level5Json,
  level6Json, level7Json, level8Json, level9Json, level10Json, level11Json, level12Json];

export const campaignLevels: LoadedCampaignLevel[] = campaignMetadata.map((campaign, index) => ({
  ...campaign,
  level: parseLevelConfig(campaignMaps[index]),
}));

export const MAX_UNLOCKED_LEVELS = campaignLevels.length;

export function campaignLevelAt(index: number) {
  return campaignLevels.find((item) => item.index === index) ?? campaignLevels[0];
}

export async function loadCampaignLevel(index: number): Promise<LoadedCampaignLevel> {
  return campaignLevelAt(index) ?? campaignLevels[0]!;
}

export function starScoreThresholds(stars: number) {
  return [0, 30000, 45000, 60000, 75000, 90000][
    Math.max(0, Math.min(5, stars))
  ] ?? 0;
}
