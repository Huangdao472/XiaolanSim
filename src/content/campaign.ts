import { parseLevelConfig } from "./loadLevel";
import mainMapJson from "./maps/main.json";
import type { LevelConfig } from "../types/game";

export interface CampaignLevel {
  index: number;
  name: string;
  difficulty: string;
  accent: string;
  mechanic: string;
}

export interface LoadedCampaignLevel extends CampaignLevel {
  level: LevelConfig;
}

export const mainMenuMap = parseLevelConfig(mainMapJson);

export const campaignLevels: CampaignLevel[] = [
  { index: 1, name: "晨间通勤", difficulty: "入门", accent: "#1779f3", mechanic: "库存预置" },
  { index: 2, name: "学院分流", difficulty: "基础", accent: "#078f91", mechanic: "学院分流" },
  { index: 3, name: "双楼压力", difficulty: "进阶", accent: "#6a67d9", mechanic: "多车队" },
  { index: 4, name: "午间潮涌", difficulty: "熟练", accent: "#c07627", mechanic: "多区域" },
  { index: 5, name: "全天分流", difficulty: "专家", accent: "#d14f61", mechanic: "全天潮汐" },
  { index: 6, name: "极限调度", difficulty: "极限", accent: "#9137b8", mechanic: "连续高峰" },
  { index: 7, name: "课间折返", difficulty: "进阶运营", accent: "#0c8f91", mechanic: "短周期折返" },
  { index: 8, name: "跨区接力", difficulty: "接力运营", accent: "#c07627", mechanic: "跨区接力" },
  { index: 9, name: "晚峰协奏", difficulty: "综合挑战", accent: "#c44673", mechanic: "晚峰协奏" },
];

export const MAX_UNLOCKED_LEVELS = campaignLevels.length;

export function campaignLevelAt(index: number) {
  return campaignLevels.find((item) => item.index === index) ?? campaignLevels[0];
}

export async function loadCampaignLevel(index: number): Promise<LoadedCampaignLevel> {
  const campaign = campaignLevelAt(index) ?? campaignLevels[0]!;
  const module = await (campaign.index === 1
    ? import("./maps/tutorial.json")
    : campaign.index === 2
      ? import("./maps/level-2.json")
      : campaign.index === 3
        ? import("./maps/level-3.json")
        : campaign.index === 4
          ? import("./maps/level-4.json")
          : campaign.index === 5
            ? import("./maps/level-5.json")
            : campaign.index === 6
              ? import("./maps/level-6.json")
              : campaign.index === 7
                ? import("./maps/level-7.json")
                : campaign.index === 8
                  ? import("./maps/level-8.json")
                  : import("./maps/level-9.json"));
  return { ...campaign, level: parseLevelConfig(module.default) };
}

export function starScoreThresholds(stars: number) {
  return [0, 30000, 45000, 60000, 75000, 90000][
    Math.max(0, Math.min(5, stars))
  ] ?? 0;
}
