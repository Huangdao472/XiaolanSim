import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const makeWindow = (
  id,
  label,
  startMinute,
  endMinute,
  baseRate,
  originWeights,
  destinationWeights,
  extra = {},
) => ({
  id,
  label,
  startMinute,
  endMinute,
  baseRate,
  originWeights,
  destinationWeights,
  ...extra,
});

const education10 = { teaching: 0.27, academy: 0.25, engineering: 0.2, arts: 0.16, library: 0.12 };
const life10 = { tinghai: 0.34, canteen: 0.23, eastgate: 0.16, parcel: 0.15, clinic: 0.12 };

const education12 = {
  teaching: 0.24,
  academy: 0.2,
  engineering: 0.18,
  science: 0.15,
  arts: 0.12,
  library: 0.11,
};
const lifeAndDorms12 = {
  tinghai: 0.28,
  wanghai: 0.26,
  canteen: 0.19,
  parcel: 0.1,
  eastgate: 0.1,
  clinic: 0.07,
};
const dormsMorning12 = {
  tinghai: 0.38,
  wanghai: 0.34,
  canteen: 0.12,
  eastgate: 0.08,
  library: 0.08,
};
const morningFlow12 = {
  sources: [
    {
      kind: 'dormitory',
      share: 0.72,
      destinationKindWeights: { teaching: 0.36, academy: 0.34, study: 0.18, life: 0.12 },
    },
    {
      kind: 'study',
      share: 0.1,
      destinationKindWeights: { teaching: 0.44, academy: 0.36, life: 0.2 },
    },
    {
      kind: 'life',
      share: 0.18,
      destinationKindWeights: { teaching: 0.42, academy: 0.36, study: 0.22 },
    },
  ],
};

function buildTwinDorm12Layout(base) {
  const width = base.coordinateSystem?.width ?? 4000;
  const height = base.coordinateSystem?.height ?? 2400;
  const scaleX = width / 4000;
  const scaleY = height / 2400;
  const px = (x) => Number((x * scaleX).toFixed(2));
  const py = (y) => Number((y * scaleY).toFixed(2));

  const station = ({
    id,
    name,
    shortName,
    kind,
    glyph,
    x,
    y,
    capacity,
    available,
    lowBattery = 2,
    population,
  }) => ({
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
    initialWaiting: 0,
    initialTrucks: 0,
    initialWorkers: 0,
    population: population ?? capacity,
  });

  const stations = [
    // 北教学科研带 (y = 540)
    station({ id: 'clinic', name: '校医院', shortName: '医院', kind: 'life', glyph: 'hospital', x: 860, y: 540, capacity: 34, available: 10, lowBattery: 1, population: 28 }),
    station({ id: 'teaching', name: '公共教学楼', shortName: '教学', kind: 'teaching', glyph: 'teaching', x: 1640, y: 540, capacity: 64, available: 24, lowBattery: 2, population: 60 }),
    station({ id: 'engineering', name: '工程学院', shortName: '工程', kind: 'teaching', glyph: 'academy', x: 2420, y: 540, capacity: 54, available: 20, lowBattery: 2, population: 50 }),
    station({ id: 'science', name: '海洋科学楼', shortName: '海科', kind: 'academy', glyph: 'academy', x: 3180, y: 540, capacity: 48, available: 16, lowBattery: 2, population: 44 }),
    // 中央双宿与人文中轴 (y = 1180)
    station({ id: 'tinghai', name: '听海苑', shortName: '听海', kind: 'dormitory', glyph: 'dormitory', x: 860, y: 1180, capacity: 86, available: 44, lowBattery: 4, population: 88 }),
    station({ id: 'academy', name: '明德学院', shortName: '明德', kind: 'academy', glyph: 'academy', x: 1640, y: 1180, capacity: 58, available: 22, lowBattery: 2, population: 56 }),
    station({ id: 'library', name: '海图空间', shortName: '海图', kind: 'study', glyph: 'study', x: 2420, y: 1180, capacity: 56, available: 24, lowBattery: 3, population: 52 }),
    station({ id: 'arts', name: '人文学院', shortName: '人文', kind: 'academy', glyph: 'academy', x: 3180, y: 1180, capacity: 46, available: 16, lowBattery: 2, population: 42 }),
    // 南宿舍与生活服务带 (y = 1820)
    station({ id: 'wanghai', name: '望海苑', shortName: '望海', kind: 'dormitory', glyph: 'dormitory', x: 860, y: 1820, capacity: 82, available: 42, lowBattery: 3, population: 84 }),
    station({ id: 'canteen', name: '海韵食堂', shortName: '食堂', kind: 'life', glyph: 'food', x: 1640, y: 1820, capacity: 50, available: 16, lowBattery: 1, population: 44 }),
    station({ id: 'parcel', name: '北区快递站', shortName: '快递', kind: 'life', glyph: 'parcel', x: 2420, y: 1820, capacity: 38, available: 12, lowBattery: 1, population: 34 }),
    station({ id: 'eastgate', name: '东门', shortName: '东门', kind: 'life', glyph: 'gate', x: 3180, y: 1820, capacity: 36, available: 10, lowBattery: 1, population: 28 }),
  ];

  const stationMap = new Map(stations.map((s) => [s.id, s]));
  const edge = (id, from, to, minutes, arterial, peakCongestion) => ({
    id,
    from,
    to,
    points: [{ ...stationMap.get(from).position }, { ...stationMap.get(to).position }],
    minutes,
    arterial,
    peakCongestion,
  });

  const edges = [
    // 横向三条主干道
    edge('edge-clinic-teaching', 'clinic', 'teaching', 1.6, true, 1.24),
    edge('edge-teaching-engineering', 'teaching', 'engineering', 1.8, true, 1.3),
    edge('edge-engineering-science', 'engineering', 'science', 1.7, true, 1.24),
    edge('edge-tinghai-academy', 'tinghai', 'academy', 1.8, true, 1.28),
    edge('edge-academy-library', 'academy', 'library', 1.6, true, 1.26),
    edge('edge-library-arts', 'library', 'arts', 1.6, true, 1.22),
    edge('edge-wanghai-canteen', 'wanghai', 'canteen', 1.7, true, 1.26),
    edge('edge-canteen-parcel', 'canteen', 'parcel', 1.6, true, 1.24),
    edge('edge-parcel-eastgate', 'parcel', 'eastgate', 1.7, true, 1.2),
    // 纵向四条南北通廊
    edge('edge-clinic-tinghai', 'clinic', 'tinghai', 1.6, false, 1.18),
    edge('edge-tinghai-wanghai', 'tinghai', 'wanghai', 1.7, true, 1.22),
    edge('edge-teaching-academy', 'teaching', 'academy', 1.6, true, 1.28),
    edge('edge-academy-canteen', 'academy', 'canteen', 1.7, true, 1.24),
    edge('edge-engineering-library', 'engineering', 'library', 1.5, false, 1.22),
    edge('edge-library-parcel', 'library', 'parcel', 1.6, false, 1.2),
    edge('edge-science-arts', 'science', 'arts', 1.6, false, 1.2),
    edge('edge-arts-eastgate', 'arts', 'eastgate', 1.7, false, 1.18),
  ];

  const deco = (id, type, x, y, w, h, rings) => ({
    id,
    type,
    x: px(x),
    y: py(y),
    width: px(w),
    height: py(h),
    rotation: 0,
    ...(rings ? { rings } : {}),
  });

  const decorations = [
    // 中央与东西六宫格绿地与海湾水景
    deco('twin-park-nw', 'park', 1000, 680, 500, 360),
    deco('twin-lab-nc1', 'building', 1780, 680, 220, 140),
    deco('twin-lab-nc2', 'building', 2060, 680, 220, 140),
    deco('twin-park-nc', 'park', 1780, 880, 500, 160),
    deco('twin-park-ne', 'park', 2560, 680, 480, 360),
    deco('twin-park-sw', 'park', 1000, 1320, 500, 360),
    deco('twin-water-sc', 'water', 1790, 1340, 490, 320, 4),
    deco('twin-bldg-se', 'building', 2580, 1350, 440, 280),
    // 北宿听海苑楼群
    deco('twin-tinghai-1', 'building', 580, 1040, 160, 62),
    deco('twin-tinghai-2', 'building', 580, 1135, 160, 62),
    deco('twin-tinghai-3', 'building', 580, 1230, 160, 62),
    // 南宿望海苑楼群
    deco('twin-wanghai-1', 'building', 580, 1680, 160, 62),
    deco('twin-wanghai-2', 'building', 580, 1775, 160, 62),
    deco('twin-wanghai-3', 'building', 580, 1870, 160, 62),
    // 北侧教学地标建筑
    deco('twin-teach-b', 'building', 1510, 360, 260, 90),
    deco('twin-eng-b', 'building', 2300, 360, 240, 90),
    deco('twin-sci-b', 'building', 3050, 360, 260, 90),
  ];

  return { stations, edges, decorations };
}

// Extend the accepted map without regenerating or writing levels 1–6.
export function generateAdvancedCampaign(base) {
  const tenStationDefinitions = [
    {
      index: 7, name: '课间折返', start: 540, end: 720, funds: 6400, failure: 68,
      trucks: ['teaching', 'academy', 'library', 'canteen'], workers: ['engineering', 'parcel', 'tinghai'],
      wage: 400, bikeLimit: 64,
      description: '十站校园在短周期内两次反转客流。沿用已掌握的并行车队，练习在换向前留出库存与停车位。',
      title: '学会让车队跟着潮汐折返',
      brief: '教学区先放课、随后回流，最后再次转向生活区。四支车队无法固定守住单一路线；利用当前时段的起终点权重安排回程。',
      goal: '到 12:00 正常收班，投诉低于 25%，累计调运至少 300 辆。',
      tips: ['09:55 前为餐后回流预留车辆', '空车可先到富余站，满载运回缺车站', '停车位与低电车辆也会影响可用库存'],
      windows: [
        makeWindow('release', '课间放课', 540, 600, 4.2, education10, life10),
        makeWindow('return', '返堂换向', 600, 660, 4.2, life10, education10),
        makeWindow('lunch', '午餐再出发', 660, 720, 4.4, education10, life10),
      ],
    },
    {
      index: 8, name: '跨区接力', start: 780, end: 1020, funds: 6600, failure: 66,
      trucks: ['teaching', 'academy', 'library', 'canteen'], workers: ['engineering', 'parcel', 'tinghai'],
      wage: 430, bikeLimit: 62,
      description: '先分流至生活区，再向图书馆与学院集中，最后返宿。四支车队在三个中心间接力，控制末段还车拥塞。',
      title: '在三个需求中心间连续接力',
      brief: '同样四支车队需要处理更长的连续运营。图书馆集中的车辆将成为返宿阶段的来源，提前腾出目的地车位。',
      goal: '到 17:00 正常收班，投诉低于 25%，累计调运至少 500 辆。',
      tips: ['14:20 流向转至自习与学院区域', '15:40 返宿前先疏散宿舍库存', '维修工可以跟随累计低电车辆迁移'],
      windows: [
        makeWindow('services', '午后办事', 780, 860, 4.8, education10, life10),
        makeWindow('study', '自习接力', 860, 940, 5, life10, { library: 0.38, academy: 0.22, engineering: 0.16, arts: 0.14, teaching: 0.1 }),
        makeWindow('home', '集中返宿', 940, 1020, 5.2, { library: 0.28, academy: 0.22, teaching: 0.2, engineering: 0.16, arts: 0.14 }, { tinghai: 0.44, eastgate: 0.2, canteen: 0.16, parcel: 0.12, clinic: 0.08 }),
      ],
    },
    {
      index: 9, name: '晚峰协奏', start: 960, end: 1260, funds: 6900, failure: 64,
      trucks: ['teaching', 'academy', 'engineering', 'library', 'canteen'], workers: ['arts', 'parcel', 'tinghai'],
      wage: 460, bikeLimit: 60,
      description: '五支车队应对晚餐、夜学与散场三个连续阶段。需求更密集、车位更紧，需要调运和补电协同。',
      title: '统筹连续晚峰与夜间散场',
      brief: '晚餐结束后客流回到学院和图书馆，最后集中散场。增加一支车队，但更紧的停车上限要求持续疏散与补电。',
      goal: '到 21:00 正常收班，投诉低于 25%，累计调运至少 700 辆。',
      tips: ['17:40 转入夜学，19:20 开始散场', '低电车辆占位，工人补电后才可调运', '同时检查起点缺车与终点还车阻塞'],
      windows: [
        makeWindow('dinner', '晚餐潮汐', 960, 1060, 4.9, education10, life10),
        makeWindow('evening-study', '夜学回流', 1060, 1160, 5.2, life10, { library: 0.32, teaching: 0.22, academy: 0.2, engineering: 0.14, arts: 0.12 }),
        makeWindow('closing', '夜间散场', 1160, 1260, 5.5, { library: 0.28, teaching: 0.22, academy: 0.2, engineering: 0.16, arts: 0.14 }, { tinghai: 0.42, eastgate: 0.22, canteen: 0.16, parcel: 0.12, clinic: 0.08 }),
      ],
    },
    {
      index: 10, name: '守夜布阵', start: 1080, end: 2190, funds: 7400, failure: 68,
      trucks: ['teaching', 'academy', 'engineering', 'library', 'canteen'], workers: ['arts', 'parcel', 'tinghai'],
      wage: 440, bikeLimit: 72,
      description: '首次跨夜运营！从傍晚 18:00 持续至次日中午 12:30，先稳住晚课散场，再趁深夜零拥堵时段为听海苑预置车辆并清零低电，迎战次日早午双峰。',
      title: '傍晚收尾、深夜预置与次日迎峰',
      brief: '22:30 后校园进入安静的夜间预置窗口，无新增客流且道路畅通。把散落在教学区的车回收到听海苑并充满低电车，完成后可一键跳至次日 06:30 检验布阵成果。',
      goal: '夜间为听海苑预置至少 60 辆满电车，并在次日 12:30 前守住早午双峰（终场投诉低于 25%）。',
      tips: [
        '18:00–21:30 先消化晚餐与晚课散场客流，别让教学区低电车堆积',
        '22:30 进入夜间预置后全校零拥堵，优先把车调入听海苑并派工人清零低电',
        '预置就绪后可点击顶部「跳至次日 06:30」直接天亮，迎接早八大潮与次日午峰',
      ],
      stocks: {
        tinghai: 18, teaching: 28, library: 28, academy: 24, engineering: 24,
        arts: 18, canteen: 14, parcel: 10, eastgate: 6, clinic: 6,
      },
      lowBattery: {
        tinghai: 5, teaching: 4, library: 5, academy: 4, engineering: 3,
        arts: 2, canteen: 1, parcel: 1, eastgate: 1, clinic: 0,
      },
      nightPrepTarget: {
        summary: '夜间把车辆集中预置到听海苑并清零低电，迎战次日 07:30 早八高峰',
        stationTargets: [{ stationId: 'tinghai', minAvailable: 60 }],
        maxLowBattery: 2,
      },
      windows: [
        makeWindow('dusk-dinner', '傍晚晚餐与晚自习', 1080, 1170, 3.8, { tinghai: 0.36, teaching: 0.24, academy: 0.18, engineering: 0.12, arts: 0.1 }, { canteen: 0.34, library: 0.24, eastgate: 0.18, parcel: 0.14, academy: 0.1 }),
        makeWindow('night-release', '晚课与夜宵出行', 1170, 1290, 4.0, { tinghai: 0.38, teaching: 0.18, academy: 0.16, engineering: 0.14, arts: 0.14 }, { library: 0.3, canteen: 0.26, eastgate: 0.2, parcel: 0.14, tinghai: 0.1 }),
        makeWindow('late-quiet', '闭馆前收尾', 1290, 1350, 0.8, { teaching: 0.3, academy: 0.25, tinghai: 0.25, engineering: 0.2 }, { library: 0.35, canteen: 0.25, eastgate: 0.25, tinghai: 0.15 }),
        makeWindow('night-prep', '夜间预置', 1350, 1830, 0, { library: 0.5, canteen: 0.5 }, { tinghai: 1 }, { phaseKind: 'night_prep' }),
        makeWindow('day2-dawn', '次日晨启', 1830, 1890, 1.8, { tinghai: 0.64, canteen: 0.18, eastgate: 0.1, library: 0.08 }, education10),
        makeWindow('day2-morning', '次日早八', 1890, 1980, 5.0, { tinghai: 0.62, eastgate: 0.14, canteen: 0.12, library: 0.07, clinic: 0.05 }, education10),
        makeWindow('day2-mid', '课间转换', 1980, 2085, 3.6, { teaching: 0.24, academy: 0.22, engineering: 0.18, library: 0.16, tinghai: 0.12, arts: 0.08 }, { canteen: 0.26, library: 0.22, academy: 0.18, engineering: 0.16, tinghai: 0.1, parcel: 0.08 }),
        makeWindow('day2-noon', '次日午峰', 2085, 2190, 4.8, education10, life10),
      ],
    },
  ];

  const tenStationLevels = tenStationDefinitions.map((d) => {
    const level = structuredClone(base);
    Object.assign(level, {
      id: `campaign-${String(d.index).padStart(2, '0')}`,
      name: d.name,
      subtitle: '第二章 全域运筹',
      description: d.description,
      startMinute: d.start,
      endMinute: d.end,
      startingFunds: d.funds,
      bankruptcyLine: -650,
      complaintFailure: d.failure,
      complaintFailureMinutes: 20,
      tutorial: {
        eyebrow: `第 ${d.index} 关 全域运筹`,
        title: d.title,
        description: d.brief,
        goal: d.goal,
        steps: d.tips,
      },
      demandWindows: d.windows,
    });
    if (d.nightPrepTarget) {
      level.nightPrepTarget = structuredClone(d.nightPrepTarget);
    } else {
      delete level.nightPrepTarget;
    }
    Object.assign(level.unit, {
      truckCount: d.trucks.length,
      workerCount: d.workers.length,
      truckStartStationId: d.trucks[0],
      truckWage: d.wage,
      bikeLimit: d.bikeLimit,
    });
    const defaultStocks = {
      tinghai: 20, teaching: 26, library: 27, canteen: 12, eastgate: 6,
      academy: 24, engineering: 22, arts: 18, clinic: 5, parcel: 8,
    };
    const stocks = d.stocks ?? defaultStocks;
    for (const station of level.stations) {
      station.initialTrucks = d.trucks.filter((id) => id === station.id).length;
      station.initialWorkers = d.workers.filter((id) => id === station.id).length;
      station.initialAvailable = stocks[station.id] ?? station.initialAvailable;
      if (d.lowBattery && d.lowBattery[station.id] !== undefined) {
        station.initialLowBattery = d.lowBattery[station.id];
      }
      station.initialWaiting = 0;
    }
    return level;
  });

  const twinLayoutBase = buildTwinDorm12Layout(base);
  const twinDefinitions = [
    {
      index: 11,
      name: '双苑环线',
      start: 390,
      end: 1230,
      funds: 7800,
      failure: 72,
      trucks: ['teaching', 'academy', 'engineering', 'library', 'canteen'],
      workers: ['tinghai', 'wanghai', 'science', 'parcel'],
      wage: 460,
      bikeLimit: 72,
      description: '校园扩建至 12 站！南区望海苑与东北海洋科学楼接入路网，南北双宿舍同步爆发早高峰，考验片区包干与跨轴环线协同。',
      title: '双宿舍大校园片区协同调度',
      brief: '听海苑与望海苑将同时涌出早课人流，午后向海洋科学楼与海图空间转移。建议将车队划为北线、南线与机动队，避免全队扎堆单一区域。',
      goal: '到 20:30 正常收班，投诉低于 25%，累计调运至少 900 辆。',
      tips: [
        '早高峰同时盯紧听海苑与望海苑，双宿各挂一条主力循环线最稳妥',
        '午间放课注意海韵食堂与北区快递站满位，及时清淤回流宿舍',
        '四名维修工分散驻守东西南北片区，减少长距离空跑',
      ],
      windows: [
        makeWindow('twin-morning', '双宿早高峰', 390, 540, 4.4, dormsMorning12, education12, { flow: morningFlow12 }),
        makeWindow('twin-class', '跨楼课间', 540, 690, 3.4, { teaching: 0.22, academy: 0.2, engineering: 0.18, science: 0.15, library: 0.15, arts: 0.1 }, { academy: 0.22, science: 0.2, library: 0.2, engineering: 0.16, teaching: 0.12, canteen: 0.1 }),
        makeWindow('twin-lunch', '午间双流', 690, 840, 4.8, education12, lifeAndDorms12),
        makeWindow('twin-afternoon', '午后实验', 840, 1020, 4.0, lifeAndDorms12, { science: 0.24, engineering: 0.22, library: 0.22, academy: 0.18, arts: 0.14 }),
        makeWindow('twin-evening', '双宿晚返', 1020, 1230, 4.6, education12, { tinghai: 0.32, wanghai: 0.3, canteen: 0.16, eastgate: 0.12, parcel: 0.1 }),
      ],
    },
    {
      index: 12,
      name: '昼夜终章',
      start: 1050,
      end: 2220,
      funds: 8200,
      failure: 68,
      trucks: ['teaching', 'academy', 'engineering', 'science', 'library', 'canteen'],
      workers: ['tinghai', 'wanghai', 'arts', 'parcel'],
      wage: 480,
      bikeLimit: 72,
      description: '第二章终章大考与无限模式前哨战！在 12 站双宿舍大校园连续值守 19.5 小时，深夜同时完成听海与望海双宿预置，迎战次日双线高压早午连峰。',
      title: '12 站双宿跨夜总考，直通无限模式',
      brief: '傍晚双峰过后车辆将散落在全校 12 个站点。利用 22:00 后的夜间预置窗口，把满电车均衡铺回听海苑与望海苑，再一键天亮接受次日早八与午峰终极检验。',
      goal: '夜间使听海苑 ≥52 辆、望海苑 ≥50 辆且全校低电 ≤2 辆，次日 13:00 稳健收官（终场投诉低于 25%）。',
      tips: [
        '六支车队分工：夜间双宿预置切忌顾此失彼，听海与望海需同步补足',
        '四名维修工趁深夜巡检教学区与海科楼，确保天亮前全校满电待发',
        '掌握跨昼夜「白日运营 + 夜间预置」节奏，即可从容迎接后续无限跨日模式',
      ],
      stocks: {
        tinghai: 16, wanghai: 16, teaching: 30, engineering: 26, science: 24,
        academy: 26, library: 30, arts: 20, canteen: 18, parcel: 14, eastgate: 10, clinic: 10,
      },
      lowBattery: {
        tinghai: 4, wanghai: 4, teaching: 5, engineering: 4, science: 3,
        academy: 4, library: 4, arts: 2, canteen: 1, parcel: 1, eastgate: 0, clinic: 0,
      },
      nightPrepTarget: {
        summary: '深夜均衡预置听海苑与望海苑并清零低电，备战次日双宿早八大潮',
        stationTargets: [
          { stationId: 'tinghai', minAvailable: 52 },
          { stationId: 'wanghai', minAvailable: 50 },
        ],
        maxLowBattery: 2,
      },
      windows: [
        makeWindow('finale-dinner', '双区晚高峰', 1050, 1170, 4.4, { tinghai: 0.24, wanghai: 0.22, teaching: 0.18, academy: 0.14, engineering: 0.12, science: 0.1 }, { canteen: 0.28, library: 0.22, eastgate: 0.18, parcel: 0.14, science: 0.1, arts: 0.08 }),
        makeWindow('finale-night-out', '晚自习与夜宵', 1170, 1320, 4.2, { tinghai: 0.26, wanghai: 0.24, teaching: 0.16, academy: 0.14, engineering: 0.1, arts: 0.1 }, { library: 0.26, canteen: 0.24, eastgate: 0.18, science: 0.14, parcel: 0.1, tinghai: 0.04, wanghai: 0.04 }),
        makeWindow('finale-night-prep', '双宿夜间预置', 1320, 1830, 0, { library: 0.5, canteen: 0.5 }, { tinghai: 0.5, wanghai: 0.5 }, { phaseKind: 'night_prep' }),
        makeWindow('finale-day2-dawn', '次日破晓', 1830, 1890, 2.0, dormsMorning12, education12),
        makeWindow('finale-day2-morning', '双宿早八大潮', 1890, 1995, 5.4, { tinghai: 0.36, wanghai: 0.34, canteen: 0.12, eastgate: 0.1, library: 0.08 }, education12),
        makeWindow('finale-day2-mid', '全域课间轮转', 1995, 2100, 4.1, { teaching: 0.2, academy: 0.18, engineering: 0.16, science: 0.16, library: 0.14, tinghai: 0.08, wanghai: 0.08 }, { canteen: 0.22, library: 0.2, science: 0.16, academy: 0.16, engineering: 0.14, parcel: 0.12 }),
        makeWindow('finale-day2-noon', '次日午峰终考', 2100, 2220, 5.2, education12, lifeAndDorms12),
      ],
    },
  ];

  const twinStationLevels = twinDefinitions.map((d) => {
    const layout = structuredClone(twinLayoutBase);
    for (const station of layout.stations) {
      station.initialTrucks = d.trucks.filter((id) => id === station.id).length;
      station.initialWorkers = d.workers.filter((id) => id === station.id).length;
      if (d.stocks && d.stocks[station.id] !== undefined) {
        station.initialAvailable = d.stocks[station.id];
      }
      if (d.lowBattery && d.lowBattery[station.id] !== undefined) {
        station.initialLowBattery = d.lowBattery[station.id];
      }
      station.initialWaiting = 0;
    }
    return {
      schemaVersion: 1,
      coordinateSystem: structuredClone(base.coordinateSystem),
      id: `campaign-${String(d.index).padStart(2, '0')}`,
      name: d.name,
      subtitle: d.index === 12 ? '第二章 终章大考' : '第二章 全域运筹',
      description: d.description,
      startMinute: d.start,
      endMinute: d.end,
      startingFunds: d.funds,
      bankruptcyLine: -650,
      simulationStepMinutes: 0.1,
      complaintFailure: d.failure,
      complaintFailureMinutes: 20,
      ...(d.nightPrepTarget ? { nightPrepTarget: structuredClone(d.nightPrepTarget) } : {}),
      tutorial: {
        eyebrow: `第 ${d.index} 关 全域运筹`,
        title: d.title,
        description: d.brief,
        goal: d.goal,
        steps: d.tips,
      },
      stations: layout.stations,
      edges: layout.edges,
      decorations: layout.decorations,
      demandWindows: d.windows,
      unit: {
        truckStartStationId: d.trucks[0],
        truckCount: d.trucks.length,
        truckCapacity: 20,
        bikeLimit: d.bikeLimit,
        workerCount: d.workers.length,
        truckWage: d.wage,
        truckName: '校园调度平板车',
      },
    };
  });

  return [...tenStationLevels, ...twinStationLevels];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = process.cwd();
  const base = JSON.parse(await readFile(resolve(root, 'src/content/maps/level-6.json'), 'utf8'));
  for (const [index, level] of generateAdvancedCampaign(base).entries()) {
    await writeFile(
      resolve(root, `src/content/maps/level-${index + 7}.json`),
      `${JSON.stringify(level, null, 2)}\n`,
      'utf8',
    );
  }
}
