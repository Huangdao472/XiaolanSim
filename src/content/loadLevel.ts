import type { LevelConfig } from "../types/game";
import tutorialJson from "./maps/tutorial.json";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(`关卡配置无效：${message}`);
  }
}

function migrateNormalizedCoordinates(input: UnknownRecord): UnknownRecord {
  const migrated = structuredClone(input);
  const width = 1200;
  const height = 720;
  migrated.coordinateSystem = { width, height, precision: 2 };
  migrated.stations = Array.isArray(migrated.stations)
    ? migrated.stations.map((station) => {
        if (!isRecord(station) || !isRecord(station.position)) return station;
        return {
          ...station,
          position: {
            x: Number(((station.position.x as number) * width).toFixed(2)),
            y: Number(((station.position.y as number) * height).toFixed(2)),
          },
        };
      })
    : migrated.stations;
  migrated.edges = Array.isArray(migrated.edges)
    ? migrated.edges.map((edge) => {
        if (!isRecord(edge) || !Array.isArray(edge.points)) return edge;
        return {
          ...edge,
          points: edge.points.map((point) =>
            isRecord(point)
              ? {
                  x: Number(((point.x as number) * width).toFixed(2)),
                  y: Number(((point.y as number) * height).toFixed(2)),
                }
              : point,
          ),
        };
      })
    : migrated.edges;
  migrated.decorations = Array.isArray(migrated.decorations)
    ? migrated.decorations.map((decoration) =>
        isRecord(decoration)
          ? {
              ...decoration,
              x: Number(((decoration.x as number) * width).toFixed(2)),
              y: Number(((decoration.y as number) * height).toFixed(2)),
              width: Number(((decoration.width as number) * width).toFixed(2)),
              height: Number(((decoration.height as number) * height).toFixed(2)),
            }
          : decoration,
      )
    : migrated.decorations;
  return migrated;
}

export function parseLevelConfig(input: unknown): LevelConfig {
  assert(isRecord(input), "根节点必须是对象");
  const source = isRecord(input.coordinateSystem) ? input : migrateNormalizedCoordinates(input);
  const config = structuredClone(source);
  assert(config.schemaVersion === 1, "schemaVersion 必须为 1");
  assert(typeof config.id === "string" && config.id.length > 0, "缺少 id");
  assert(typeof config.name === "string" && config.name.length > 0, "缺少 name");
  assert(isRecord(config.coordinateSystem), "缺少 coordinateSystem 配置");
  assert(
    typeof config.coordinateSystem.width === "number" &&
      config.coordinateSystem.width > 0 &&
      typeof config.coordinateSystem.height === "number" &&
      config.coordinateSystem.height > 0,
    "coordinateSystem 的宽高必须大于 0",
  );
  const coordinateWidth = config.coordinateSystem.width;
  const coordinateHeight = config.coordinateSystem.height;
  assert(Array.isArray(config.stations) && config.stations.length >= 2, "至少需要 2 个站点");
  assert(Array.isArray(config.edges) && config.edges.length >= 1, "至少需要 1 条边");
  assert(Array.isArray(config.demandWindows), "demandWindows 必须是数组");
  assert(isRecord(config.unit), "缺少 unit 配置");

  const stationIds = new Set<string>();
  const validKinds = new Set(["dormitory", "teaching", "academy", "study", "life"]);
  const validGlyphs = new Set([
    "dormitory",
    "teaching",
    "academy",
    "study",
    "food",
    "gate",
    "hospital",
    "parcel",
  ]);
  for (const station of config.stations) {
    assert(isRecord(station), "站点必须是对象");
    assert(typeof station.id === "string" && station.id.length > 0, "站点缺少 id");
    assert(!stationIds.has(station.id), `站点 id 重复：${station.id}`);
    stationIds.add(station.id);
    if (station.kind !== undefined) {
      assert(
        typeof station.kind === "string" && validKinds.has(station.kind),
        `站点 ${station.id} 的区域类型无效`,
      );
    }
    if (station.glyph !== undefined) {
      assert(
        typeof station.glyph === "string" && validGlyphs.has(station.glyph),
        `站点 ${station.id} 的地点图标无效`,
      );
    }
    assert(isRecord(station.position), `站点 ${station.id} 缺少 position`);
    assert(
      typeof station.position.x === "number" &&
        station.position.x >= 0 &&
        station.position.x <= coordinateWidth &&
        typeof station.position.y === "number" &&
        station.position.y >= 0 &&
        station.position.y <= coordinateHeight,
      `站点 ${station.id} 坐标超出画布范围`,
    );
    if (station.initialTrucks !== undefined) {
      assert(
        typeof station.initialTrucks === "number" && Number.isInteger(station.initialTrucks) &&
          station.initialTrucks >= 0,
        `站点 ${station.id} 的初始拖车数量无效`,
      );
    }
    if (station.initialWorkers !== undefined) {
      assert(
        typeof station.initialWorkers === "number" && Number.isInteger(station.initialWorkers) &&
          station.initialWorkers >= 0,
        `站点 ${station.id} 的初始维修工人数量无效`,
      );
    }
  }

  const edgeIds = new Set<string>();
  for (const edge of config.edges) {
    assert(isRecord(edge), "边必须是对象");
    assert(typeof edge.id === "string" && edge.id.length > 0, "边缺少 id");
    assert(!edgeIds.has(edge.id), `边 id 重复：${edge.id}`);
    edgeIds.add(edge.id);
    assert(typeof edge.from === "string" && stationIds.has(edge.from), `边 ${String(edge.id)} 的起点不存在`);
    assert(typeof edge.to === "string" && stationIds.has(edge.to), `边 ${String(edge.id)} 的终点不存在`);
    assert(Array.isArray(edge.points) && edge.points.length >= 2, `边 ${String(edge.id)} 至少需要 2 个折点`);
    for (const point of edge.points) {
      assert(
        isRecord(point) && typeof point.x === "number" && Number.isFinite(point.x) &&
          typeof point.y === "number" && Number.isFinite(point.y),
        `边 ${edge.id} 的折点坐标必须为有限数值`,
      );
    }
    assert(
      typeof edge.minutes === "number" && Number.isFinite(edge.minutes) && edge.minutes > 0,
      `边 ${edge.id} 的通行分钟必须为大于 0 的有限数值`,
    );
    assert(
      typeof edge.peakCongestion === "number" && Number.isFinite(edge.peakCongestion) &&
        edge.peakCongestion >= 1,
      `边 ${edge.id} 的高峰倍率必须为不小于 1 的有限数值`,
    );
  }

  if (config.decorations !== undefined) {
    assert(Array.isArray(config.decorations), "decorations 必须是数组");
    const decorationIds = new Set<string>();
    for (const decoration of config.decorations) {
      assert(isRecord(decoration), "地图装饰必须是对象");
      assert(typeof decoration.id === "string" && !decorationIds.has(decoration.id), "地图装饰 id 缺失或重复");
      decorationIds.add(decoration.id);
      assert(
        decoration.type === "water" || decoration.type === "park" || decoration.type === "building",
        `地图装饰 ${decoration.id} 类型无效`,
      );
      assert(
        typeof decoration.x === "number" &&
          typeof decoration.y === "number" &&
          typeof decoration.width === "number" &&
          decoration.width > 0 &&
          typeof decoration.height === "number" &&
          decoration.height > 0,
        `地图装饰 ${decoration.id} 的尺寸或坐标无效`,
      );
    }
  }

  for (const window of config.demandWindows) {
    assert(isRecord(window), "客流窗口必须是对象");
    for (const stationId of Object.keys((window.originWeights ?? {}) as UnknownRecord)) {
      assert(stationIds.has(stationId), `客流窗口引用了未知起点 ${stationId}`);
    }
    for (const stationId of Object.keys((window.destinationWeights ?? {}) as UnknownRecord)) {
      assert(stationIds.has(stationId), `客流窗口引用了未知终点 ${stationId}`);
    }
  }

  const unit = config.unit;
  assert(typeof unit.truckStartStationId === "string" && stationIds.has(unit.truckStartStationId), "货车起始站不存在");
  const hasTruckAllocations = config.stations.some(
    (station) => isRecord(station) && station.initialTrucks !== undefined,
  );
  if (hasTruckAllocations) {
    for (const station of config.stations) {
      if (isRecord(station) && station.initialTrucks === undefined) station.initialTrucks = 0;
    }
    unit.truckCount = config.stations.reduce(
      (sum, station) => sum + (isRecord(station) ? Number(station.initialTrucks ?? 0) : 0),
      0,
    );
  }
  const hasWorkerAllocations = config.stations.some(
    (station) => isRecord(station) && station.initialWorkers !== undefined,
  );
  if (hasWorkerAllocations) {
    for (const station of config.stations) {
      if (isRecord(station) && station.initialWorkers === undefined) station.initialWorkers = 0;
    }
    unit.workerCount = config.stations.reduce(
      (sum, station) => sum + (isRecord(station) ? Number(station.initialWorkers ?? 0) : 0),
      0,
    );
  }
  if (unit.truckCount === undefined) unit.truckCount = 1;
  if (unit.bikeLimit === undefined) {
    unit.bikeLimit = Math.max(
      1,
      ...config.stations.map((station) =>
        isRecord(station) && typeof station.capacity === "number" ? station.capacity : 1,
      ),
    );
  }
  if (unit.workerCount === undefined) unit.workerCount = 1;
  assert(
    typeof unit.truckCount === "number" && Number.isInteger(unit.truckCount) &&
      unit.truckCount >= 0 && unit.truckCount <= 12,
    "拖车数量必须为 0 到 12 的整数",
  );
  assert(
    typeof unit.bikeLimit === "number" && Number.isInteger(unit.bikeLimit) &&
      unit.bikeLimit >= 1,
    "单车上限必须为大于 0 的整数",
  );
  assert(
    typeof unit.workerCount === "number" && Number.isInteger(unit.workerCount) &&
      unit.workerCount >= 0 && unit.workerCount <= 8,
    "工人数量必须为 0 到 8 的整数",
  );
  assert(
    typeof unit.truckCapacity === "number" && Number.isInteger(unit.truckCapacity) &&
      unit.truckCapacity >= 1,
    "拖车容量必须为大于 0 的整数",
  );
  assert(
    typeof unit.truckWage === "number" && Number.isFinite(unit.truckWage) &&
      unit.truckWage >= 0,
    "拖车日薪必须为大于等于 0 的有限数值",
  );
  return config as unknown as LevelConfig;
}

export const tutorialLevel = parseLevelConfig(tutorialJson);
