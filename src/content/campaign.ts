import { parseLevelConfig, tutorialLevel } from "./loadLevel";
import level2Json from "./maps/level-2.json";
import level3Json from "./maps/level-3.json";
import level4Json from "./maps/level-4.json";
import level5Json from "./maps/level-5.json";
import level6Json from "./maps/level-6.json";
import type { LevelConfig } from "../types/game";

export interface CampaignLevel {
  index: number;
  level: LevelConfig;
  difficulty: string;
  accent: string;
  mechanic: string;
}

export const campaignLevels: CampaignLevel[] = [
  { index: 1, level: tutorialLevel, difficulty: "入门", accent: "#1779f3", mechanic: "库存预置" },
  { index: 2, level: parseLevelConfig(level2Json), difficulty: "基础", accent: "#078f91", mechanic: "学院分流" },
  { index: 3, level: parseLevelConfig(level3Json), difficulty: "进阶", accent: "#6a67d9", mechanic: "多车队" },
  { index: 4, level: parseLevelConfig(level4Json), difficulty: "熟练", accent: "#c07627", mechanic: "多区域" },
  { index: 5, level: parseLevelConfig(level5Json), difficulty: "专家", accent: "#d14f61", mechanic: "全天潮汐" },
  { index: 6, level: parseLevelConfig(level6Json), difficulty: "极限", accent: "#9137b8", mechanic: "连续高峰" },
];

export const MAX_UNLOCKED_LEVELS = campaignLevels.length;

export function campaignLevelAt(index: number) {
  return campaignLevels.find((item) => item.index === index) ?? campaignLevels[0];
}

export function starScoreThresholds(stars: number) {
  return [0, 30000, 45000, 60000, 75000, 90000][
    Math.max(0, Math.min(5, stars))
  ] ?? 0;
}
