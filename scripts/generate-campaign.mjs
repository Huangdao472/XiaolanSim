import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function generateCampaign(base) {

const clone = (value) => structuredClone(value);
const scaleX = (base.coordinateSystem?.width ?? 1200) / 1200;
const scaleY = (base.coordinateSystem?.height ?? 720) / 720;
const scaleCoordinate = (value, scale) => Number((value * scale).toFixed(2));

function station(id, name, shortName, kind, glyph, x, y, capacity, available, waiting = 0) {
  return {
    id,
    name,
    shortName,
    kind,
    glyph,
    position: { x: scaleCoordinate(x, scaleX), y: scaleCoordinate(y, scaleY) },
    capacity,
    initialAvailable: available,
    initialLowBattery: Math.max(1, Math.floor(available * 0.08)),
    initialUnavailable: 0,
    initialWaiting: waiting,
  };
}

function edge(id, from, to, minutes, bendX, bendY, arterial = false, congestion = 1.2) {
  return {
    id,
    from: from.id,
    to: to.id,
    points: [from.position, { x: scaleCoordinate(bendX, scaleX), y: scaleCoordinate(bendY, scaleY) }, to.position],
    minutes,
    arterial,
    peakCongestion: congestion,
  };
}

function window(id, label, startMinute, endMinute, baseRate, origins, destinations) {
  return { id, label, startMinute, endMinute, baseRate, originWeights: origins, destinationWeights: destinations };
}

function addAcademy(level, second = false, third = false) {
  const first = station(
    "academy", "明德学院", "明德", "academy", "academy", 708, 334.8, 54, 16, 1,
  );
  level.stations.push(first);
  const teaching = level.stations.find((item) => item.id === "teaching");
  const library = level.stations.find((item) => item.id === "library");
  const canteen = level.stations.find((item) => item.id === "canteen");
  if (teaching && library && canteen) {
    level.edges.push(
      edge("edge-teaching-academy", teaching, first, 1.8, 624, 244.8, true, 1.28),
      edge("edge-academy-library", first, library, 1.6, 792, 277.2),
      edge("edge-academy-canteen", first, canteen, 2.1, 564, 432, false, 1.16),
    );
  }
  if (second) {
    const engineering = station(
      "engineering", "工程学院", "工程", "teaching", "academy", 804, 104.4, 46, 11,
    );
    level.stations.push(engineering);
    if (teaching && library) {
      level.edges.push(
        edge("edge-teaching-engineering", teaching, engineering, 2.3, 660, 82.8, true, 1.32),
        edge("edge-engineering-library", engineering, library, 1.5, 846, 151.2),
      );
    }
  }
  if (third) {
    const arts = station(
      "arts", "人文学院", "人文", "academy", "academy", 948, 230.4, 38, 8,
    );
    level.stations.push(arts);
    if (library) level.edges.push(edge("edge-library-arts", library, arts, 1.2, 906, 190.8));
  }
}

function addServiceStations(level) {
  const clinic = station(
    "clinic", "校医院", "医院", "life", "hospital", 336, 241.2, 28, 9, 1,
  );
  const parcel = station(
    "parcel", "北区快递站", "快递", "life", "parcel", 696, 570.6, 32, 13,
  );
  level.stations.push(clinic, parcel);
  const dorm = level.stations.find((item) => item.id === "tinghai");
  const teaching = level.stations.find((item) => item.id === "teaching");
  const canteen = level.stations.find((item) => item.id === "canteen");
  if (dorm && teaching && canteen) {
    level.edges.push(
      edge("edge-dorm-clinic", dorm, clinic, 1.7, 264, 216),
      edge("edge-clinic-teaching", clinic, teaching, 1.4, 426, 180),
      edge("edge-canteen-parcel", canteen, parcel, 1.5, 558, 550.8, true, 1.24),
    );
  }
}

function configure(level, index, config) {
  level.id = `campaign-0${index}`;
  level.name = config.name;
  level.subtitle = config.subtitle;
  level.description = config.description;
  level.startMinute = config.startMinute;
  level.endMinute = config.endMinute;
  level.startingFunds = config.funds;
  level.bankruptcyLine = config.bankruptcy;
  level.complaintFailure = config.failure;
  level.tutorial = {
    eyebrow: `第 ${index} 关 · ${config.eyebrow}`,
    title: config.goalTitle,
    description: config.brief,
    goal: config.goal,
    steps: config.tips,
  };
  level.demandWindows = config.windows;
  level.unit = {
    truckStartStationId: config.startStation,
    truckCount: config.trucks,
    truckCapacity: config.truckCapacity,
    bikeLimit: config.bikeLimit,
    workerCount: config.workers,
    truckWage: config.wage,
    truckName: config.truckName ?? "校园调度平板车",
  };
  return level;
}

const level2 = clone(base);
addAcademy(level2);
configure(level2, 2, {
  name: "学院分流",
  subtitle: "校园调度 · 第二关",
  description: "新增学院楼，学习把教学区客流分散到多个目的地。",
  startMinute: 390,
  endMinute: 570,
  funds: 5600,
  bankruptcy: -900,
  failure: 62,
  eyebrow: "学院分流",
  goalTitle: "让两栋教学建筑共同承接早间人流",
  brief: "学院楼与教学楼会共同分担课堂客流。观察目的地需求，不要只盯着宿舍区起点。",
  goal: "在 09:30 前维持各教学建筑供应，并完成两次有效调运。",
  tips: ["点击“地图情报”查看目的地流向", "学院楼会与教学楼共同分流", "关注等待超过 8 分钟的学生"],
  startStation: "teaching",
  trucks: 2,
  truckCapacity: 20,
  bikeLimit: 82,
  workers: 1,
  wage: 280,
  windows: [
    window("warmup", "晨间起步", 390, 450, 1.1, { tinghai: 0.66, canteen: 0.2, library: 0.14 }, { teaching: 0.4, academy: 0.34, library: 0.16, canteen: 0.1 }),
    window("arrival", "课堂涌入", 450, 540, 5.2, { tinghai: 0.62, canteen: 0.15, library: 0.15, eastgate: 0.08 }, { teaching: 0.42, academy: 0.36, library: 0.14, canteen: 0.08 }),
    window("settle", "课前收尾", 540, 570, 1.6, { tinghai: 0.45, library: 0.25, canteen: 0.2, eastgate: 0.1 }, { academy: 0.4, teaching: 0.34, library: 0.16, canteen: 0.1 }),
  ],
});

const level3 = clone(base);
addAcademy(level3, true);
configure(level3, 3, {
  name: "双楼压力",
  subtitle: "校园调度 · 第三关",
  description: "两栋教学建筑同时进入高峰，尝试用双车队保持平衡。",
  startMinute: 450,
  endMinute: 600,
  funds: 5800,
  bankruptcy: -850,
  failure: 58,
  eyebrow: "多车队协作",
  goalTitle: "协调两栋教学楼与学院楼",
  brief: "多栋教学建筑会形成分行流。车队能并行出发，合理分工比单点抢修更有效。",
  goal: "到 10:00 时将投诉控制在 25% 以下，并完成至少 3 次调运。",
  tips: ["在车队列表切换拖车", "多辆拖车可以同时执行任务", "通过地图情报判断主要流向"],
  startStation: "academy",
  trucks: 2,
  truckCapacity: 20,
  bikeLimit: 76,
  workers: 2,
  wage: 320,
  windows: [
    window("peak-a", "早课高峰", 450, 525, 5.8, { tinghai: 0.6, canteen: 0.14, library: 0.18, eastgate: 0.08 }, { teaching: 0.38, academy: 0.32, engineering: 0.2, library: 0.1 }),
    window("peak-b", "跨楼迁移", 525, 600, 4.2, { teaching: 0.25, academy: 0.28, library: 0.23, tinghai: 0.17, eastgate: 0.07 }, { engineering: 0.34, academy: 0.3, teaching: 0.22, library: 0.14 }),
  ],
});

const level4 = clone(base);
addAcademy(level4, true);
addServiceStations(level4);
configure(level4, 4, {
  name: "午间潮涌",
  subtitle: "校园调度 · 第四关",
  description: "加入校医院与快递站，完整校园区域开始产生多点客流。",
  startMinute: 660,
  endMinute: 810,
  funds: 6200,
  bankruptcy: -800,
  failure: 78,
  eyebrow: "完整运营",
  goalTitle: "从这一刻起，独立运营整个校园",
  brief: "本关不再提供逐步引导。你需要同时观察教学、生活与公共服务区域的供需变化。",
  goal: "到 13:30 时保持投诉低于 30%，并将至少 10 辆车送达高需求站点。",
  tips: ["地图情报会汇总区域客流","服务站点同样会分流需求","拖车任务可并行，但要控制出勤成本"],
  startStation: "teaching",
  trucks: 3,
  truckCapacity: 20,
  bikeLimit: 72,
  workers: 2,
  wage: 360,
  windows: [
    window("lunch-a", "放课潮汐", 660, 750, 4.6, { teaching: 0.28, academy: 0.22, engineering: 0.22, library: 0.18, tinghai: 0.1 }, { canteen: 0.42, parcel: 0.18, tinghai: 0.16, clinic: 0.12, eastgate: 0.12 }),
    window("lunch-b", "餐后回流", 750, 810, 2.6, { canteen: 0.42, parcel: 0.17, eastgate: 0.16, clinic: 0.1, tinghai: 0.15 }, { teaching: 0.3, academy: 0.27, engineering: 0.2, library: 0.23 }),
  ],
});

const level5 = clone(base);
addAcademy(level5, true, true);
addServiceStations(level5);
configure(level5, 5, {
  name: "全天分流",
  subtitle: "校园调度 · 第五关",
  description: "八个站点连续运转，四个车队需要在多个高峰间滚动调度。",
  startMinute: 420,
  endMinute: 1110,
  funds: 7400,
  bankruptcy: -700,
  failure: 82,
  eyebrow: "高难度",
  goalTitle: "维持全天八站供需平衡",
  brief: "三个学院类站点与生活区交替成为流量中心。保留投诉缓冲，避免把车辆全部锁在一条线上。",
  goal: "到 18:30 时保持投诉低于 35%，并完成至少 15 次调运。",
  tips: ["根据时段切换目的地权重","学院楼和教学楼会动态分流","优先处理持续缺车和还车阻塞"],
  startStation: "library",
  trucks: 4,
  truckCapacity: 20,
  bikeLimit: 68,
  workers: 2,
  wage: 380,
  windows: [
    window("morning", "晨间入校", 420, 525, 3.7, { tinghai: 0.48, eastgate: 0.18, canteen: 0.14, library: 0.12, clinic: 0.08 }, { teaching: 0.28, academy: 0.24, engineering: 0.2, arts: 0.16, library: 0.12 }),
    window("midday", "午间迁移", 690, 810, 4.2, { teaching: 0.2, academy: 0.19, engineering: 0.18, arts: 0.15, library: 0.16, tinghai: 0.12 }, { canteen: 0.35, parcel: 0.18, tinghai: 0.16, clinic: 0.16, eastgate: 0.15 }),
    window("return", "傍晚返程", 1020, 1110, 3.8, { teaching: 0.2, academy: 0.2, engineering: 0.18, arts: 0.16, library: 0.16, canteen: 0.1 }, { tinghai: 0.4, eastgate: 0.2, canteen: 0.16, parcel: 0.14, clinic: 0.1 }),
  ],
});

const level6 = clone(level5);
configure(level6, 6, {
  name: "极限调度",
  subtitle: "校园调度 · 第六关",
  description: "高密度三峰叠加，八个站点与五支车队接受最终考验。",
  startMinute: 390,
  endMinute: 1170,
  funds: 7600,
  bankruptcy: -650,
  failure: 86,
  eyebrow: "最终关",
  goalTitle: "在连续三峰中守住校园运营",
  brief: "等待容忍度更低、拥堵倍率更高。利用并行车队提前转移，而不是等投诉出现后再补救。",
  goal: "到 19:30 时保持投诉低于 32%，并取得至少 75 分。",
  tips: ["车队可在同一站点同时装车","高频轮换多个需求中心","投诉持续 20 分钟超限才会结束关卡"],
  startStation: "teaching",
  trucks: 5,
  truckCapacity: 20,
  bikeLimit: 64,
  workers: 3,
  wage: 420,
  windows: [
    window("peak-1", "晨间高压", 390, 525, 4.1, { tinghai: 0.42, eastgate: 0.17, canteen: 0.15, library: 0.14, clinic: 0.12 }, { teaching: 0.26, academy: 0.24, engineering: 0.21, arts: 0.17, library: 0.12 }),
    window("peak-2", "午间双流", 675, 825, 4.6, { teaching: 0.18, academy: 0.18, engineering: 0.17, arts: 0.15, library: 0.14, tinghai: 0.18 }, { canteen: 0.32, parcel: 0.2, clinic: 0.16, tinghai: 0.17, eastgate: 0.15 }),
    window("peak-3", "闭校回潮", 1020, 1170, 4.3, { teaching: 0.2, academy: 0.2, engineering: 0.18, arts: 0.17, library: 0.15, canteen: 0.1 }, { tinghai: 0.36, eastgate: 0.22, canteen: 0.16, parcel: 0.15, clinic: 0.11 }),
  ],
});

const stationAllocations = [
  { trucks: { teaching: 1, academy: 1 }, workers: { teaching: 1 } },
  { trucks: { teaching: 1, academy: 1 }, workers: { teaching: 1, engineering: 1 } },
  { trucks: { teaching: 1, academy: 1, canteen: 1 }, workers: { academy: 1, engineering: 1 } },
  { trucks: { teaching: 1, academy: 1, engineering: 1, library: 1 }, workers: { arts: 1, library: 1 } },
  { trucks: { teaching: 1, academy: 1, engineering: 1, arts: 1, library: 1 }, workers: { teaching: 1, academy: 1, parcel: 1 } },
];

for (const [index, level] of [level2, level3, level4, level5, level6].entries()) {
  const allocation = stationAllocations[index];
  for (const station of level.stations) {
    station.initialTrucks = allocation.trucks[station.id] ?? 0;
    station.initialWorkers = allocation.workers[station.id] ?? 0;
  }
  level.unit.truckStartStationId = Object.keys(allocation.trucks)[0] ?? level.stations[0].id;
  level.edges = level.edges.map((item) => ({
    ...item,
    peakCongestion: Number((item.peakCongestion + index * 0.025).toFixed(3)),
  }));
}
return [level2, level3, level4, level5, level6];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = process.cwd();
  const base = JSON.parse(await readFile(resolve(root, "src/content/maps/tutorial.json"), "utf8"));
  for (const [index, level] of generateCampaign(base).entries()) {
    await writeFile(resolve(root, `src/content/maps/level-${index + 2}.json`), `${JSON.stringify(level, null, 2)}\n`, "utf8");
  }
}
