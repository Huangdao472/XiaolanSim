import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const window = (id, label, startMinute, endMinute, baseRate, originWeights, destinationWeights) =>
  ({ id, label, startMinute, endMinute, baseRate, originWeights, destinationWeights });
const education = { teaching: .27, academy: .25, engineering: .2, arts: .16, library: .12 };
const life = { tinghai: .34, canteen: .23, eastgate: .16, parcel: .15, clinic: .12 };

// Extend the accepted map without regenerating or writing levels 1–6.
export function generateAdvancedCampaign(base) {
  const definitions = [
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
        window('release', '课间放课', 540, 600, 4.2, education, life),
        window('return', '返堂换向', 600, 660, 4.2, life, education),
        window('lunch', '午餐再出发', 660, 720, 4.4, education, life),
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
        window('services', '午后办事', 780, 860, 4.8, education, life),
        window('study', '自习接力', 860, 940, 5, life, { library: .38, academy: .22, engineering: .16, arts: .14, teaching: .1 }),
        window('home', '集中返宿', 940, 1020, 5.2, { library: .28, academy: .22, teaching: .2, engineering: .16, arts: .14 }, { tinghai: .44, eastgate: .2, canteen: .16, parcel: .12, clinic: .08 }),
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
        window('dinner', '晚餐潮汐', 960, 1060, 4.9, education, life),
        window('evening-study', '夜学回流', 1060, 1160, 5.2, life, { library: .32, teaching: .22, academy: .2, engineering: .14, arts: .12 }),
        window('closing', '夜间散场', 1160, 1260, 5.5, { library: .28, teaching: .22, academy: .2, engineering: .16, arts: .14 }, { tinghai: .42, eastgate: .22, canteen: .16, parcel: .12, clinic: .08 }),
      ],
    },
  ];
  return definitions.map(d => {
    const level = structuredClone(base);
    Object.assign(level, {
      id: `campaign-0${d.index}`, name: d.name, subtitle: `校园调度 · 第${['七', '八', '九'][d.index - 7]}关`,
      description: d.description, startMinute: d.start, endMinute: d.end, startingFunds: d.funds,
      bankruptcyLine: -650, complaintFailure: d.failure, complaintFailureMinutes: 20,
      tutorial: { eyebrow: `第 ${d.index} 关 · 进阶运营`, title: d.title, description: d.brief, goal: d.goal, steps: d.tips },
      demandWindows: d.windows,
    });
    Object.assign(level.unit, { truckCount: d.trucks.length, workerCount: d.workers.length,
      truckStartStationId: d.trucks[0], truckWage: d.wage, bikeLimit: d.bikeLimit });
    for (const station of level.stations) {
      station.initialTrucks = d.trucks.filter(id => id === station.id).length;
      station.initialWorkers = d.workers.filter(id => id === station.id).length;
      // The first wave starts in education areas; stock these without adding bikes.
      const stocks = { tinghai: 20, teaching: 26, library: 27, canteen: 12, eastgate: 6,
        academy: 24, engineering: 22, arts: 18, clinic: 5, parcel: 8 };
      station.initialAvailable = stocks[station.id] ?? station.initialAvailable;
      station.initialWaiting = 0;
    }
    return level;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const root = process.cwd();
  const base = JSON.parse(await readFile(resolve(root, 'src/content/maps/level-6.json'), 'utf8'));
  for (const [index, level] of generateAdvancedCampaign(base).entries()) {
    await writeFile(resolve(root, `src/content/maps/level-${index + 7}.json`), `${JSON.stringify(level, null, 2)}\n`, 'utf8');
  }
}
