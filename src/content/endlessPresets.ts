import { buildEndlessLevelConfig } from "../sim/endless";
import type { LevelConfig } from "../types/game";
import { campaignLevelAt } from "./campaign";
import { officialWorkshopMaps, type WorkshopMap } from "./workshop";

export interface EndlessMapPreset {
  id: string;
  title: string;
  tag: string;
  accent: string;
  description: string;
  difficulty: string;
  level: LevelConfig;
}

function createEndlessPresets(): EndlessMapPreset[] {
  const tenStationBase = campaignLevelAt(6)!.level;
  const twinDormBase = campaignLevelAt(11)!.level;
  const westCoastBase = officialWorkshopMaps[0]?.level;

  const tenStation = buildEndlessLevelConfig({
    ...structuredClone(tenStationBase),
    id: "classic-10",
    name: "经典十站校园",
    startingFunds: 7600,
    complaintFailure: 74,
    unit: {
      ...tenStationBase.unit,
      truckCount: 4,
      workerCount: 2,
      truckWage: 380,
      bikeLimit: 72,
    },
  });
  // Align station truck/worker counts cleanly with unit counts
  let trucksLeft = 4;
  let workersLeft = 2;
  for (const s of tenStation.stations) {
    const t = Math.min(s.initialTrucks ?? 0, trucksLeft);
    s.initialTrucks = t;
    trucksLeft -= t;
    const w = Math.min(s.initialWorkers ?? 0, workersLeft);
    s.initialWorkers = w;
    workersLeft -= w;
  }

  const twinDorm = buildEndlessLevelConfig({
    ...structuredClone(twinDormBase),
    id: "twin-dorm-12",
    name: "双苑十二站环线",
    startingFunds: 8400,
    complaintFailure: 72,
    unit: {
      ...twinDormBase.unit,
      truckCount: 5,
      workerCount: 3,
      truckWage: 420,
      bikeLimit: 74,
    },
  });
  let twinWorkersLeft = 3;
  for (const s of twinDorm.stations) {
    const w = Math.min(s.initialWorkers ?? 0, twinWorkersLeft);
    s.initialWorkers = w;
    twinWorkersLeft -= w;
  }

  const presets: EndlessMapPreset[] = [
    {
      id: tenStation.id,
      title: "经典十站校园",
      tag: "标准推荐",
      accent: "#1779f3",
      description: "紧凑 10 站正交校园，单宿舍单核心，适合熟悉跨日循环、事件轮换与夜间扩编节奏。",
      difficulty: "均衡入门",
      level: tenStation,
    },
    {
      id: twinDorm.id,
      title: "双苑十二站环线",
      tag: "双宿协同",
      accent: "#12896d",
      description: "12 站南北双宿舍大环线，听海苑与望海苑双线并行，考验夜间均衡预置与片区分工。",
      difficulty: "进阶挑战",
      level: twinDorm,
    },
  ];

  if (westCoastBase) {
    const westCoast = buildEndlessLevelConfig({
      ...structuredClone(westCoastBase),
      id: "west-coast",
      name: "西海岸实景校区",
      startingFunds: 9600,
      complaintFailure: 78,
      unit: {
        ...westCoastBase.unit,
        truckCount: Math.max(4, westCoastBase.unit.truckCount),
        workerCount: Math.max(4, westCoastBase.unit.workerCount),
        truckWage: 460,
      },
    });
    // Ensure initialTrucks sum matches truckCount
    const operational = westCoast.stations.filter((s) => !s.isIntersection);
    const currentTruckSum = operational.reduce((sum, s) => sum + (s.initialTrucks ?? 0), 0);
    if (currentTruckSum < westCoast.unit.truckCount && operational[0]) {
      operational[0].initialTrucks = (operational[0].initialTrucks ?? 0) + (westCoast.unit.truckCount - currentTruckSum);
    }
    presets.push({
      id: westCoast.id,
      title: "西海岸实景校区",
      tag: "21 站全景",
      accent: "#7c3aed",
      description: "基于新版西海岸校区 21 站真实路网，大纵深多生活区与长距离干道，适合老练总调度极限冲榜。",
      difficulty: "极限大网",
      level: westCoast,
    });
  }

  return presets;
}

export const endlessMapPresets: EndlessMapPreset[] = createEndlessPresets();

export function endlessPresetById(id: string): EndlessMapPreset | undefined {
  return endlessMapPresets.find((item) => item.id === id);
}

/** 为创意工坊地图生成全局唯一的无限模式关卡 ID（官方西海岸复用官方无限预设，实现存档与纪录统一）。 */
export function workshopEndlessMapId(workshopMapId: string): string {
  if (workshopMapId === "official-west-coast" && endlessPresetById("endless-west-coast")) {
    return "endless-west-coast";
  }
  return `endless-ws-${workshopMapId}`;
}

/** 将任意工坊地图（官方或社区）统一转换为可直接运行无限模式的 LevelConfig。 */
export function buildWorkshopEndlessLevel(map: WorkshopMap): LevelConfig {
  if (map.id === "official-west-coast") {
    const officialPreset = endlessPresetById("endless-west-coast");
    if (officialPreset) return structuredClone(officialPreset.level);
  }
  return buildEndlessLevelConfig({
    ...structuredClone(map.level),
    id: `ws-${map.id}`,
  });
}
