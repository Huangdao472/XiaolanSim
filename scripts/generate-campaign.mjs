import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export function generateCampaign(base) {
  const width = base.coordinateSystem?.width ?? 4000;
  const height = base.coordinateSystem?.height ?? 2400;
  const scaleX = width / 4000;
  const scaleY = height / 2400;
  const px = (x) => Number((x * scaleX).toFixed(2));
  const py = (y) => Number((y * scaleY).toFixed(2));

  function makeStation({
    id,
    name,
    shortName,
    kind,
    glyph,
    x,
    y,
    capacity,
    available,
    lowBattery = 0,
    waiting = 0,
    trucks = 0,
    workers = 0,
    population,
  }) {
    return {
      id,
      name,
      shortName,
      kind,
      glyph,
      position: { x: px(x), y: py(y) },
      capacity,
      initialAvailable: available,
      initialLowBattery: lowBattery,
      initialUnavailable: 0,
      initialWaiting: waiting,
      initialTrucks: trucks,
      initialWorkers: workers,
      population: population ?? capacity,
    };
  }

  function makeEdge(id, stationMap, fromId, toId, minutes, bends = [], arterial = false, peakCongestion = 1.2) {
    const from = stationMap.get(fromId);
    const to = stationMap.get(toId);
    return {
      id,
      from: fromId,
      to: toId,
      points: [
        { ...from.position },
        ...bends.map(([bx, by]) => ({ x: px(bx), y: py(by) })),
        { ...to.position },
      ],
      minutes,
      arterial,
      peakCongestion,
    };
  }

  function makeDeco(id, type, x, y, w, h, rings) {
    const deco = {
      id,
      type,
      x: px(x),
      y: py(y),
      width: px(w),
      height: py(h),
      rotation: 0,
    };
    if (rings) deco.rings = rings;
    return deco;
  }

  function makeWindow(id, label, startMinute, endMinute, baseRate, originWeights, destinationWeights, flow) {
    const win = { id, label, startMinute, endMinute, baseRate, originWeights, destinationWeights };
    if (flow) win.flow = flow;
    return win;
  }

  const morningFlow = (hasAcademy = true) => ({
    sources: [
      {
        kind: "dormitory",
        share: 0.7,
        destinationKindWeights: hasAcademy
          ? { teaching: 0.42, academy: 0.3, study: 0.16, life: 0.12 }
          : { teaching: 0.56, study: 0.24, life: 0.2 },
      },
      {
        kind: "study",
        share: 0.12,
        destinationKindWeights: hasAcademy
          ? { teaching: 0.45, academy: 0.35, life: 0.2 }
          : { teaching: 0.65, life: 0.35 },
      },
      {
        kind: "life",
        share: 0.18,
        destinationKindWeights: hasAcademy
          ? { teaching: 0.42, academy: 0.34, study: 0.24 }
          : { teaching: 0.6, study: 0.4 },
      },
    ],
  });

  function buildLevel(config) {
    const stationMap = new Map(config.stations.map((s) => [s.id, s]));
    const truckCount = config.stations.reduce((sum, s) => sum + (s.initialTrucks ?? 0), 0);
    const workerCount = config.stations.reduce((sum, s) => sum + (s.initialWorkers ?? 0), 0);
    const firstTruckStation =
      config.stations.find((s) => (s.initialTrucks ?? 0) > 0)?.id ?? config.stations[0].id;

    return {
      schemaVersion: 1,
      coordinateSystem: { width, height, precision: base.coordinateSystem?.precision ?? 2 },
      id: `campaign-0${config.index}`,
      name: config.name,
      subtitle: config.subtitle,
      description: config.description,
      startMinute: config.startMinute,
      endMinute: config.endMinute,
      startingFunds: config.funds,
      bankruptcyLine: config.bankruptcy,
      simulationStepMinutes: 0.1,
      complaintFailure: config.failure,
      complaintFailureMinutes: 20,
      tutorial: {
        eyebrow: config.eyebrow,
        title: config.goalTitle,
        description: config.brief,
        goal: config.goal,
        steps: config.tips,
      },
      stations: config.stations,
      edges: config.edges.map((e) =>
        makeEdge(e.id, stationMap, e.from, e.to, e.minutes, e.bends, e.arterial, e.congestion),
      ),
      decorations: config.decorations,
      demandWindows: config.windows,
      unit: {
        truckStartStationId: firstTruckStation,
        truckCount,
        truckCapacity: 20,
        bikeLimit: config.bikeLimit,
        workerCount,
        truckWage: config.wage,
        truckName: "校园调度平板车",
      },
    };
  }

  // ===== 1-2 续航告急：规整 3×2 直线路网，引入亏电与维修工人 + 双拖车 =====
  const level2 = buildLevel({
    index: 2,
    name: "续航告急",
    subtitle: "第一章 现场调度",
    description: "明德学院启用并正式开启电量消耗，派遣维修工人为低电车补电，协同双拖车稳住早高峰。",
    startMinute: 390,
    endMinute: 570,
    funds: 5600,
    bankruptcy: -900,
    failure: 64,
    eyebrow: "第 2 关 维修补电",
    goalTitle: "维护低电车辆并稳住双教学区",
    brief: "电单车骑行后会出现低电占位。派遣维修工驻站补电与疏导，同时用两辆拖车保障宿舍与学院流向。",
    goal: "在 09:30 前保持各站顺畅运营，并完成低电维护与跨站调运。",
    tips: [
      "红色角标代表低电车，可用工人补电恢复",
      "工人驻站占用 1 个车位，满站时先用拖车清运",
      "善用双拖车并行分担教学区压力",
    ],
    bikeLimit: 82,
    wage: 280,
    stations: [
      makeStation({ id: "tinghai", name: "听海苑", shortName: "听海", kind: "dormitory", glyph: "dormitory", x: 1220, y: 840, capacity: 90, available: 50, lowBattery: 2, waiting: 1, population: 90 }),
      makeStation({ id: "teaching", name: "公共教学楼", shortName: "教学", kind: "teaching", glyph: "teaching", x: 2000, y: 840, capacity: 60, available: 22, lowBattery: 4, trucks: 1, workers: 1, population: 58 }),
      makeStation({ id: "library", name: "海图空间", shortName: "海图", kind: "study", glyph: "study", x: 2780, y: 840, capacity: 50, available: 20, lowBattery: 5, population: 48 }),
      makeStation({ id: "canteen", name: "海韵食堂", shortName: "食堂", kind: "life", glyph: "food", x: 1220, y: 1560, capacity: 42, available: 20, lowBattery: 1, population: 36 }),
      makeStation({ id: "academy", name: "明德学院", shortName: "明德", kind: "academy", glyph: "academy", x: 2000, y: 1560, capacity: 56, available: 18, lowBattery: 4, trucks: 1, population: 54 }),
      makeStation({ id: "eastgate", name: "东门", shortName: "东门", kind: "life", glyph: "gate", x: 2780, y: 1560, capacity: 34, available: 14, lowBattery: 1, population: 26 }),
    ],
    edges: [
      { id: "edge-dorm-teaching", from: "tinghai", to: "teaching", minutes: 2.3, arterial: true, congestion: 1.28 },
      { id: "edge-teaching-library", from: "teaching", to: "library", minutes: 2.0, arterial: true, congestion: 1.22 },
      { id: "edge-canteen-dorm", from: "canteen", to: "tinghai", minutes: 2.1, arterial: false, congestion: 1.15 },
      { id: "edge-teaching-academy", from: "teaching", to: "academy", minutes: 1.8, arterial: true, congestion: 1.26 },
      { id: "edge-library-eastgate", from: "library", to: "eastgate", minutes: 2.1, arterial: false, congestion: 1.14 },
      { id: "edge-academy-canteen", from: "academy", to: "canteen", minutes: 2.0, arterial: true, congestion: 1.18 },
      { id: "edge-academy-eastgate", from: "academy", to: "eastgate", minutes: 1.9, arterial: true, congestion: 1.16 },
    ],
    decorations: [
      makeDeco("l2-park-w", "park", 1360, 980, 500, 440),
      makeDeco("l2-pond-e", "water", 2160, 1020, 460, 260, 4),
      makeDeco("l2-park-e", "park", 2140, 1320, 500, 110),
      makeDeco("l2-dorm-1", "building", 920, 720, 170, 62),
      makeDeco("l2-dorm-2", "building", 920, 815, 170, 62),
      makeDeco("l2-dorm-3", "building", 920, 910, 170, 62),
      makeDeco("l2-teach-b", "building", 1840, 620, 320, 105),
      makeDeco("l2-lib-b", "building", 2650, 620, 260, 105),
      makeDeco("l2-acad-b", "building", 1840, 1680, 320, 100),
      makeDeco("l2-cant-b", "building", 1100, 1680, 240, 95),
    ],
    windows: [
      makeWindow("warmup", "晨间起步", 390, 450, 1.1, { tinghai: 0.66, canteen: 0.2, library: 0.14 }, { teaching: 0.4, academy: 0.34, library: 0.16, canteen: 0.1 }, morningFlow(true)),
      makeWindow("arrival", "课堂涌入", 450, 540, 5.0, { tinghai: 0.62, canteen: 0.15, library: 0.15, eastgate: 0.08 }, { teaching: 0.42, academy: 0.36, library: 0.14, canteen: 0.08 }, morningFlow(true)),
      makeWindow("settle", "课前收尾", 540, 570, 1.6, { tinghai: 0.45, library: 0.25, canteen: 0.2, eastgate: 0.1 }, { academy: 0.4, teaching: 0.34, library: 0.16, canteen: 0.1 }),
    ],
  });

  // ===== 1-3 双楼压力：三排规整路网，解锁战术停表与地图直接拖拽派车 =====
  const level3 = buildLevel({
    index: 3,
    name: "双楼压力",
    subtitle: "第一章 现场调度",
    description: "工程学院开放后并发客流加剧，解锁战术停表与地图拖拽派车，从容指挥多车联动。",
    startMinute: 450,
    endMinute: 600,
    funds: 5800,
    bankruptcy: -850,
    failure: 58,
    eyebrow: "第 3 关 停表与拖拽",
    goalTitle: "停表规划并用拖拽连线快速派车",
    brief: "两栋教学楼与学院楼同步上峰。随时暂停时间理清局势，按住站点直接拖向目标站即可一步派车。",
    goal: "到 10:00 前控制投诉低于 25%，体验停表规划与拖拽派车。",
    tips: [
      "点右上角停表键冻结时间，可从容下达全部指令",
      "直接从余车站拖线到缺车站，自动调最近拖车发车",
      "误操作后 4 秒内可点击顶部撤回按钮退回",
    ],
    bikeLimit: 76,
    wage: 320,
    stations: [
      makeStation({ id: "teaching", name: "公共教学楼", shortName: "教学", kind: "teaching", glyph: "teaching", x: 2000, y: 600, capacity: 60, available: 24, lowBattery: 2, trucks: 1, workers: 1, population: 58 }),
      makeStation({ id: "engineering", name: "工程学院", shortName: "工程", kind: "teaching", glyph: "academy", x: 2800, y: 600, capacity: 48, available: 14, lowBattery: 1, workers: 1, population: 46 }),
      makeStation({ id: "tinghai", name: "听海苑", shortName: "听海", kind: "dormitory", glyph: "dormitory", x: 1200, y: 1180, capacity: 90, available: 48, lowBattery: 3, waiting: 2, population: 90 }),
      makeStation({ id: "academy", name: "明德学院", shortName: "明德", kind: "academy", glyph: "academy", x: 2000, y: 1180, capacity: 56, available: 20, lowBattery: 2, trucks: 1, population: 54 }),
      makeStation({ id: "library", name: "海图空间", shortName: "海图", kind: "study", glyph: "study", x: 2800, y: 1180, capacity: 50, available: 24, lowBattery: 2, population: 48 }),
      makeStation({ id: "canteen", name: "海韵食堂", shortName: "食堂", kind: "life", glyph: "food", x: 1200, y: 1740, capacity: 40, available: 18, lowBattery: 1, population: 34 }),
      makeStation({ id: "eastgate", name: "东门", shortName: "东门", kind: "life", glyph: "gate", x: 2800, y: 1740, capacity: 32, available: 12, lowBattery: 1, population: 24 }),
    ],
    edges: [
      { id: "edge-dorm-teaching", from: "tinghai", to: "teaching", minutes: 2.3, bends: [[1200, 600]], arterial: true, congestion: 1.3 },
      { id: "edge-teaching-engineering", from: "teaching", to: "engineering", minutes: 2.1, arterial: true, congestion: 1.32 },
      { id: "edge-dorm-academy", from: "tinghai", to: "academy", minutes: 2.0, arterial: true, congestion: 1.24 },
      { id: "edge-academy-library", from: "academy", to: "library", minutes: 1.8, arterial: true, congestion: 1.22 },
      { id: "edge-teaching-academy", from: "teaching", to: "academy", minutes: 1.7, arterial: true, congestion: 1.28 },
      { id: "edge-engineering-library", from: "engineering", to: "library", minutes: 1.6, arterial: false, congestion: 1.2 },
      { id: "edge-canteen-dorm", from: "canteen", to: "tinghai", minutes: 1.9, arterial: false, congestion: 1.16 },
      { id: "edge-academy-canteen", from: "academy", to: "canteen", minutes: 2.2, bends: [[2000, 1740]], arterial: false, congestion: 1.18 },
      { id: "edge-library-eastgate", from: "library", to: "eastgate", minutes: 2.0, arterial: false, congestion: 1.15 },
      { id: "edge-eastgate-canteen", from: "eastgate", to: "canteen", minutes: 2.7, arterial: true, congestion: 1.2 },
    ],
    decorations: [
      makeDeco("l3-park-nw", "park", 1340, 720, 520, 340),
      makeDeco("l3-lab-ne", "building", 2160, 720, 220, 140),
      makeDeco("l3-lab-ne2", "building", 2440, 720, 220, 140),
      makeDeco("l3-park-ne", "park", 2160, 910, 500, 150),
      makeDeco("l3-park-sw", "park", 1340, 1310, 520, 300),
      makeDeco("l3-pond-se", "water", 2160, 1320, 480, 280, 4),
      makeDeco("l3-dorm-1", "building", 920, 1050, 160, 62),
      makeDeco("l3-dorm-2", "building", 920, 1145, 160, 62),
      makeDeco("l3-dorm-3", "building", 920, 1240, 160, 62),
      makeDeco("l3-eng-b", "building", 2680, 410, 240, 95),
      makeDeco("l3-teach-b", "building", 1870, 410, 260, 95),
    ],
    windows: [
      makeWindow("peak-a", "早课高峰", 450, 525, 5.6, { tinghai: 0.6, canteen: 0.14, library: 0.18, eastgate: 0.08 }, { teaching: 0.38, academy: 0.32, engineering: 0.2, library: 0.1 }, morningFlow(true)),
      makeWindow("peak-b", "跨楼迁移", 525, 600, 4.2, { teaching: 0.25, academy: 0.28, library: 0.23, tinghai: 0.17, eastgate: 0.07 }, { engineering: 0.34, academy: 0.3, teaching: 0.22, library: 0.14 }),
    ],
  });

  // ===== 1-4 午间潮涌：规整 3×3 校园方格网，解锁站点一键补车与一键清淤 =====
  const level4 = buildLevel({
    index: 4,
    name: "午间潮涌",
    subtitle: "第一章 现场调度",
    description: "校医院与快递站接入路网，午间集中放课带来双向潮汐，解锁站点一键补车与一键清淤。",
    startMinute: 660,
    endMinute: 810,
    funds: 6200,
    bankruptcy: -800,
    failure: 78,
    eyebrow: "第 4 关 一键补清",
    goalTitle: "化解午间双向潮汐与满位拥堵",
    brief: "点击紧缺或满位站点，可直接使用一键补车或一键清淤，系统会自动调派最优空闲拖车衔接搬运。",
    goal: "到 13:30 保持投诉低于 30%，稳住食堂与教学区双向回流。",
    tips: [
      "点开缺车站可直接一键补车，系统自动从富余站接驳",
      "满位站用一键清淤腾出空位，防止还车受阻扣分",
      "三辆拖车并行分工，注意留出餐后回流运力",
    ],
    bikeLimit: 72,
    wage: 360,
    stations: [
      makeStation({ id: "clinic", name: "校医院", shortName: "医院", kind: "life", glyph: "hospital", x: 1200, y: 580, capacity: 30, available: 12, lowBattery: 1, population: 28 }),
      makeStation({ id: "teaching", name: "公共教学楼", shortName: "教学", kind: "teaching", glyph: "teaching", x: 2000, y: 580, capacity: 60, available: 28, lowBattery: 2, trucks: 1, population: 58 }),
      makeStation({ id: "engineering", name: "工程学院", shortName: "工程", kind: "teaching", glyph: "academy", x: 2800, y: 580, capacity: 48, available: 20, lowBattery: 2, workers: 1, population: 46 }),
      makeStation({ id: "tinghai", name: "听海苑", shortName: "听海", kind: "dormitory", glyph: "dormitory", x: 1200, y: 1180, capacity: 88, available: 24, lowBattery: 2, population: 90 }),
      makeStation({ id: "academy", name: "明德学院", shortName: "明德", kind: "academy", glyph: "academy", x: 2000, y: 1180, capacity: 56, available: 26, lowBattery: 2, trucks: 1, workers: 1, population: 54 }),
      makeStation({ id: "library", name: "海图空间", shortName: "海图", kind: "study", glyph: "study", x: 2800, y: 1180, capacity: 50, available: 24, lowBattery: 2, population: 48 }),
      makeStation({ id: "canteen", name: "海韵食堂", shortName: "食堂", kind: "life", glyph: "food", x: 1200, y: 1780, capacity: 44, available: 10, lowBattery: 1, trucks: 1, population: 40 }),
      makeStation({ id: "parcel", name: "北区快递站", shortName: "快递", kind: "life", glyph: "parcel", x: 2000, y: 1780, capacity: 34, available: 14, lowBattery: 1, population: 32 }),
      makeStation({ id: "eastgate", name: "东门", shortName: "东门", kind: "life", glyph: "gate", x: 2800, y: 1780, capacity: 32, available: 12, lowBattery: 1, population: 24 }),
    ],
    edges: [
      { id: "edge-clinic-teaching", from: "clinic", to: "teaching", minutes: 1.7, arterial: true, congestion: 1.2 },
      { id: "edge-teaching-engineering", from: "teaching", to: "engineering", minutes: 2.0, arterial: true, congestion: 1.28 },
      { id: "edge-dorm-clinic", from: "tinghai", to: "clinic", minutes: 1.6, arterial: false, congestion: 1.15 },
      { id: "edge-teaching-academy", from: "teaching", to: "academy", minutes: 1.6, arterial: true, congestion: 1.26 },
      { id: "edge-engineering-library", from: "engineering", to: "library", minutes: 1.5, arterial: false, congestion: 1.2 },
      { id: "edge-dorm-academy", from: "tinghai", to: "academy", minutes: 2.0, arterial: true, congestion: 1.24 },
      { id: "edge-academy-library", from: "academy", to: "library", minutes: 1.7, arterial: true, congestion: 1.22 },
      { id: "edge-canteen-dorm", from: "canteen", to: "tinghai", minutes: 1.8, arterial: true, congestion: 1.2 },
      { id: "edge-academy-parcel", from: "academy", to: "parcel", minutes: 1.7, arterial: false, congestion: 1.18 },
      { id: "edge-library-eastgate", from: "library", to: "eastgate", minutes: 1.9, arterial: false, congestion: 1.16 },
      { id: "edge-canteen-parcel", from: "canteen", to: "parcel", minutes: 1.6, arterial: true, congestion: 1.24 },
      { id: "edge-parcel-eastgate", from: "parcel", to: "eastgate", minutes: 1.8, arterial: true, congestion: 1.18 },
    ],
    decorations: [
      makeDeco("l4-park-nw", "park", 1340, 720, 520, 320),
      makeDeco("l4-bldg-ne1", "building", 2160, 720, 220, 140),
      makeDeco("l4-bldg-ne2", "building", 2440, 720, 220, 140),
      makeDeco("l4-park-ne", "park", 2160, 910, 500, 130),
      makeDeco("l4-park-sw", "park", 1340, 1320, 520, 320),
      makeDeco("l4-pond-se", "water", 2160, 1340, 480, 280, 4),
      makeDeco("l4-dorm-1", "building", 920, 1050, 160, 62),
      makeDeco("l4-dorm-2", "building", 920, 1145, 160, 62),
      makeDeco("l4-dorm-3", "building", 920, 1240, 160, 62),
      makeDeco("l4-teach-b", "building", 1870, 400, 260, 90),
      makeDeco("l4-eng-b", "building", 2680, 400, 240, 90),
    ],
    windows: [
      makeWindow("lunch-a", "放课潮汐", 660, 750, 4.6, { teaching: 0.28, academy: 0.22, engineering: 0.22, library: 0.18, tinghai: 0.1 }, { canteen: 0.42, parcel: 0.18, tinghai: 0.16, clinic: 0.12, eastgate: 0.12 }),
      makeWindow("lunch-b", "餐后回流", 750, 810, 2.6, { canteen: 0.42, parcel: 0.17, eastgate: 0.16, clinic: 0.1, tinghai: 0.15 }, { teaching: 0.3, academy: 0.27, engineering: 0.2, library: 0.23 }),
    ],
  });

  // ===== 1-5 & 1-6 (以及第二章 7-9 关共用) 完整十站规整棋盘校园 =====
  const tenStationLayout = () => ({
    stations: [
      makeStation({ id: "clinic", name: "校医院", shortName: "医院", kind: "life", glyph: "hospital", x: 1040, y: 580, capacity: 30, available: 10, lowBattery: 1, population: 28 }),
      makeStation({ id: "teaching", name: "公共教学楼", shortName: "教学", kind: "teaching", glyph: "teaching", x: 1840, y: 580, capacity: 60, available: 22, lowBattery: 2, trucks: 1, population: 58 }),
      makeStation({ id: "engineering", name: "工程学院", shortName: "工程", kind: "teaching", glyph: "academy", x: 2640, y: 580, capacity: 48, available: 16, lowBattery: 2, trucks: 1, population: 46 }),
      makeStation({ id: "tinghai", name: "听海苑", shortName: "听海", kind: "dormitory", glyph: "dormitory", x: 1040, y: 1180, capacity: 90, available: 48, lowBattery: 4, waiting: 2, population: 90 }),
      makeStation({ id: "academy", name: "明德学院", shortName: "明德", kind: "academy", glyph: "academy", x: 1840, y: 1180, capacity: 56, available: 18, lowBattery: 2, trucks: 1, population: 54 }),
      makeStation({ id: "library", name: "海图空间", shortName: "海图", kind: "study", glyph: "study", x: 2640, y: 1180, capacity: 52, available: 24, lowBattery: 3, trucks: 1, workers: 1, population: 48 }),
      makeStation({ id: "arts", name: "人文学院", shortName: "人文", kind: "academy", glyph: "academy", x: 3320, y: 1180, capacity: 42, available: 14, lowBattery: 1, workers: 1, population: 38 }),
      makeStation({ id: "canteen", name: "海韵食堂", shortName: "食堂", kind: "life", glyph: "food", x: 1040, y: 1780, capacity: 42, available: 18, lowBattery: 2, population: 36 }),
      makeStation({ id: "parcel", name: "北区快递站", shortName: "快递", kind: "life", glyph: "parcel", x: 1840, y: 1780, capacity: 34, available: 14, lowBattery: 1, population: 32 }),
      makeStation({ id: "eastgate", name: "东门", shortName: "东门", kind: "life", glyph: "gate", x: 2640, y: 1780, capacity: 32, available: 12, lowBattery: 1, population: 24 }),
    ],
    edges: [
      { id: "edge-clinic-teaching", from: "clinic", to: "teaching", minutes: 1.6, arterial: true, congestion: 1.24 },
      { id: "edge-teaching-engineering", from: "teaching", to: "engineering", minutes: 1.9, arterial: true, congestion: 1.32 },
      { id: "edge-dorm-clinic", from: "tinghai", to: "clinic", minutes: 1.6, arterial: false, congestion: 1.18 },
      { id: "edge-teaching-academy", from: "teaching", to: "academy", minutes: 1.6, arterial: true, congestion: 1.28 },
      { id: "edge-engineering-library", from: "engineering", to: "library", minutes: 1.5, arterial: false, congestion: 1.22 },
      { id: "edge-dorm-academy", from: "tinghai", to: "academy", minutes: 1.9, arterial: true, congestion: 1.26 },
      { id: "edge-academy-library", from: "academy", to: "library", minutes: 1.6, arterial: true, congestion: 1.24 },
      { id: "edge-library-arts", from: "library", to: "arts", minutes: 1.3, arterial: true, congestion: 1.18 },
      { id: "edge-engineering-arts", from: "engineering", to: "arts", minutes: 2.0, bends: [[3320, 580]], arterial: false, congestion: 1.2 },
      { id: "edge-eastgate-arts", from: "eastgate", to: "arts", minutes: 2.1, bends: [[3320, 1780]], arterial: false, congestion: 1.18 },
      { id: "edge-canteen-dorm", from: "canteen", to: "tinghai", minutes: 1.8, arterial: true, congestion: 1.2 },
      { id: "edge-academy-parcel", from: "academy", to: "parcel", minutes: 1.7, arterial: false, congestion: 1.2 },
      { id: "edge-library-eastgate", from: "library", to: "eastgate", minutes: 1.9, arterial: false, congestion: 1.18 },
      { id: "edge-canteen-parcel", from: "canteen", to: "parcel", minutes: 1.6, arterial: true, congestion: 1.24 },
      { id: "edge-parcel-eastgate", from: "parcel", to: "eastgate", minutes: 1.8, arterial: true, congestion: 1.2 },
    ],
    decorations: [
      makeDeco("l5-park-nw", "park", 1180, 720, 520, 320),
      makeDeco("l5-bldg-ne1", "building", 1990, 720, 220, 130),
      makeDeco("l5-bldg-ne2", "building", 2270, 720, 220, 130),
      makeDeco("l5-park-ne", "park", 1990, 900, 500, 140),
      makeDeco("l5-park-e1", "park", 2790, 720, 390, 320),
      makeDeco("l5-park-sw", "park", 1180, 1320, 520, 320),
      makeDeco("l5-pond-se", "water", 1990, 1340, 490, 280, 4),
      makeDeco("l5-bldg-e2", "building", 2810, 1350, 340, 240),
      makeDeco("l5-dorm-1", "building", 760, 1050, 160, 62),
      makeDeco("l5-dorm-2", "building", 760, 1145, 160, 62),
      makeDeco("l5-dorm-3", "building", 760, 1240, 160, 62),
      makeDeco("l5-teach-b", "building", 1710, 400, 260, 90),
      makeDeco("l5-eng-b", "building", 2520, 400, 240, 90),
    ],
  });

  const layout5 = tenStationLayout();
  const level5 = buildLevel({
    index: 5,
    name: "全天分流",
    subtitle: "第一章 现场调度",
    description: "完整十站校园跨早午晚三段潮汐，解锁拖车循环专线，用稳定班线应对全天往复客流。",
    startMinute: 420,
    endMinute: 1110,
    funds: 7400,
    bankruptcy: -700,
    failure: 82,
    eyebrow: "第 5 关 循环专线",
    goalTitle: "用循环专线稳住全天十站潮汐",
    brief: "在拖车面板切至循环模式，拖车将在起终点之间自动往返搬运，起点缺车或终点满位时智能待命。",
    goal: "到 18:30 保持投诉低于 35%，灵活运用循环专线与换峰反转。",
    tips: [
      "拖车面板切换循环模式后，设定起终点即可自动跑线",
      "起点会保留保底车辆，缺车或满站时自动暂停不空跑",
      "进入新时段时可一键反转方向或直接手动接管",
    ],
    bikeLimit: 68,
    wage: 380,
    stations: layout5.stations,
    edges: layout5.edges,
    decorations: layout5.decorations,
    windows: [
      makeWindow("morning", "晨间入校", 420, 525, 3.7, { tinghai: 0.48, eastgate: 0.18, canteen: 0.14, library: 0.12, clinic: 0.08 }, { teaching: 0.28, academy: 0.24, engineering: 0.2, arts: 0.16, library: 0.12 }, morningFlow(true)),
      makeWindow("midday", "午间迁移", 690, 810, 4.2, { teaching: 0.2, academy: 0.19, engineering: 0.18, arts: 0.15, library: 0.16, tinghai: 0.12 }, { canteen: 0.35, parcel: 0.18, tinghai: 0.16, clinic: 0.16, eastgate: 0.15 }),
      makeWindow("return", "傍晚返程", 1020, 1110, 3.8, { teaching: 0.2, academy: 0.2, engineering: 0.18, arts: 0.16, library: 0.16, canteen: 0.1 }, { tinghai: 0.4, eastgate: 0.2, canteen: 0.16, parcel: 0.14, clinic: 0.1 }),
    ],
  });

  const layout6 = tenStationLayout();
  const l6Trucks = { teaching: 1, academy: 1, engineering: 1, arts: 1, library: 1 };
  const l6Workers = { teaching: 1, academy: 1, parcel: 1 };
  for (const s of layout6.stations) {
    s.initialTrucks = l6Trucks[s.id] ?? 0;
    s.initialWorkers = l6Workers[s.id] ?? 0;
  }
  const level6 = buildLevel({
    index: 6,
    name: "极限调度",
    subtitle: "第一章 终章考核",
    description: "高密度三峰叠加，综合运用停表规划、拖拽派车、一键补清与循环专线，通过第一章考核。",
    startMinute: 390,
    endMinute: 1170,
    funds: 7600,
    bankruptcy: -650,
    failure: 86,
    eyebrow: "第 6 关 终章考核",
    goalTitle: "在连续三峰中守住全域校园运营",
    brief: "本关整合第一章全部手法。善用停表统筹排线、循环专线扛主力、拖拽与一键补清救突发。",
    goal: "到 19:30 保持投诉低于 32%，完成第一章全部考核。",
    tips: [
      "主力干线挂循环专线，余留机动拖车负责拖拽救火",
      "高峰切换前按停表统一反转或重排线路",
      "及时安排工人驻站补电，防止低电车挤占车位",
    ],
    bikeLimit: 64,
    wage: 420,
    stations: layout6.stations,
    edges: layout6.edges.map((e) => ({ ...e, congestion: Number((e.congestion + 0.04).toFixed(3)) })),
    decorations: layout6.decorations,
    windows: [
      makeWindow("peak-1", "晨间高压", 390, 525, 4.1, { tinghai: 0.42, eastgate: 0.17, canteen: 0.15, library: 0.14, clinic: 0.12 }, { teaching: 0.26, academy: 0.24, engineering: 0.21, arts: 0.17, library: 0.12 }, morningFlow(true)),
      makeWindow("peak-2", "午间双流", 675, 825, 4.6, { teaching: 0.18, academy: 0.18, engineering: 0.17, arts: 0.15, library: 0.14, tinghai: 0.18 }, { canteen: 0.32, parcel: 0.2, clinic: 0.16, tinghai: 0.17, eastgate: 0.15 }),
      makeWindow("peak-3", "闭校回潮", 1020, 1170, 4.3, { teaching: 0.2, academy: 0.2, engineering: 0.18, arts: 0.17, library: 0.15, canteen: 0.1 }, { tinghai: 0.36, eastgate: 0.22, canteen: 0.16, parcel: 0.15, clinic: 0.11 }),
    ],
  });

  return [level2, level3, level4, level5, level6];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = process.cwd();
  const base = JSON.parse(await readFile(resolve(root, "src/content/maps/tutorial.json"), "utf8"));
  for (const [index, level] of generateCampaign(base).entries()) {
    await writeFile(resolve(root, `src/content/maps/level-${index + 2}.json`), `${JSON.stringify(level, null, 2)}\n`, "utf8");
  }
}
