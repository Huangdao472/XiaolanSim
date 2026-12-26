import type { LevelConfig } from "../types/game";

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
      Number.isFinite(config.coordinateSystem.width) && config.coordinateSystem.width > 0 &&
      typeof config.coordinateSystem.height === "number" &&
      Number.isFinite(config.coordinateSystem.height) && config.coordinateSystem.height > 0,
    "coordinateSystem 的宽高必须大于 0",
  );
  assert(Number.isInteger(config.coordinateSystem.precision) && (config.coordinateSystem.precision as number) >= 0 && (config.coordinateSystem.precision as number) <= 10, "坐标精度必须为 0 到 10 的整数");
  const coordinateWidth = config.coordinateSystem.width;
  const coordinateHeight = config.coordinateSystem.height;
  assert(Array.isArray(config.stations) && config.stations.length >= 2, "至少需要 2 个站点");
  assert(Array.isArray(config.edges) && config.edges.length >= 1, "至少需要 1 条边");
  assert(Array.isArray(config.demandWindows), "demandWindows 必须是数组");
  assert(isRecord(config.unit), "缺少 unit 配置");
  for (const key of ["subtitle", "description"]) assert(typeof config[key] === "string", `${key} 必须是文本`);
  for (const key of ["startMinute", "endMinute", "startingFunds", "bankruptcyLine", "simulationStepMinutes", "complaintFailure"]) {
    assert(typeof config[key] === "number" && Number.isFinite(config[key]), `${key} 必须是有限数值`);
  }
  assert((config.endMinute as number) > (config.startMinute as number), "关卡结束时间必须晚于开始时间");
  assert((config.simulationStepMinutes as number) > 0, "模拟步长必须大于 0");
  assert((config.complaintFailure as number) > 0, "投诉阈值必须大于 0");
  assert((config.startingFunds as number) > (config.bankruptcyLine as number), "起始资金必须高于破产线");
  assert(isRecord(config.tutorial), "缺少 tutorial 配置");
  for (const key of ["eyebrow", "title", "description", "goal"]) assert(typeof config.tutorial[key] === "string", `tutorial.${key} 必须是文本`);
  assert(Array.isArray(config.tutorial.steps) && config.tutorial.steps.every(step => typeof step === "string"), "tutorial.steps 必须是文本数组");
  assert(typeof config.unit.truckName === "string" && config.unit.truckName.length > 0, "缺少货车名称");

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
    for (const key of ["name", "shortName"]) assert(typeof station[key] === "string" && (station[key] as string).length > 0, `站点 ${station.id} 缺少 ${key}`);
    assert(Number.isSafeInteger(station.capacity) && (station.capacity as number) > 0, `站点 ${station.id} 容量必须为正整数`);
    for (const key of ["initialAvailable", "initialLowBattery", "initialUnavailable", "initialWaiting"]) assert(Number.isSafeInteger(station[key]) && (station[key] as number) >= 0, `站点 ${station.id} 的 ${key} 必须为非负整数`);
    {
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
    const fallbackPopulation =
      typeof station.capacity === "number" && Number.isFinite(station.capacity)
        ? Math.max(0, station.capacity)
        : 1;
    if (station.population === undefined) station.population = fallbackPopulation;
    assert(
      typeof station.population === "number" &&
        Number.isFinite(station.population) &&
        station.population >= 0,
      `站点 ${station.id} 的区域人数必须为不小于 0 的有限数值`,
    );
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
    assert(typeof edge.arterial === "boolean", "道路 arterial 必须为布尔值");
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
        typeof decoration.x === "number" && Number.isFinite(decoration.x) &&
          typeof decoration.y === "number" && Number.isFinite(decoration.y) &&
          typeof decoration.width === "number" && Number.isFinite(decoration.width) &&
          decoration.width > 0 &&
          typeof decoration.height === "number" && Number.isFinite(decoration.height) &&
          decoration.height > 0,
        `地图装饰 ${decoration.id} 的尺寸或坐标无效`,
      );
    }
  }

  if (config.complaintFailureMinutes === undefined) config.complaintFailureMinutes = 20;
  assert(
    typeof config.complaintFailureMinutes === "number" &&
      Number.isFinite(config.complaintFailureMinutes) &&
      config.complaintFailureMinutes >= 3,
    "投诉失败持续时间必须为不小于 3 分钟的有限数值",
  );
  if (config.disableMaintenance !== undefined) {
    assert(typeof config.disableMaintenance === "boolean", "disableMaintenance 必须为布尔值");
  }
  if (config.nightPrepTarget !== undefined) {
    assert(isRecord(config.nightPrepTarget), "nightPrepTarget 必须是对象");
    assert(
      typeof config.nightPrepTarget.summary === "string" && config.nightPrepTarget.summary.length > 0,
      "nightPrepTarget 缺少 summary",
    );
    assert(
      Array.isArray(config.nightPrepTarget.stationTargets) && config.nightPrepTarget.stationTargets.length > 0,
      "nightPrepTarget 至少需要一个目标站点",
    );
    for (const target of config.nightPrepTarget.stationTargets) {
      assert(isRecord(target), "夜间预置目标必须是对象");
      assert(
        typeof target.stationId === "string" && stationIds.has(target.stationId),
        `夜间预置目标引用了未知站点 ${String(target.stationId)}`,
      );
      const targetStation = (config.stations as UnknownRecord[]).find((s) => s.id === target.stationId);
      assert(!targetStation?.isIntersection, `夜间预置目标不能为路口 ${target.stationId}`);
      assert(
        Number.isSafeInteger(target.minAvailable) && (target.minAvailable as number) > 0,
        `夜间预置目标 ${target.stationId} 的最低配车数必须为正整数`,
      );
    }
    if (config.nightPrepTarget.maxLowBattery !== undefined) {
      assert(
        Number.isSafeInteger(config.nightPrepTarget.maxLowBattery) &&
          (config.nightPrepTarget.maxLowBattery as number) >= 0,
        "nightPrepTarget.maxLowBattery 必须为非负整数",
      );
    }
  }

  const windowIds = new Set<string>();
  for (const window of config.demandWindows) {
    assert(isRecord(window), "客流窗口必须是对象");
    assert(typeof window.id === "string" && window.id.length > 0, "客流窗口缺少 id");
    assert(!windowIds.has(window.id), `客流窗口 id 重复：${window.id}`);
    windowIds.add(window.id);
    assert(typeof window.label === "string" && window.label.length > 0, `客流窗口 ${window.id} 缺少名称`);
    assert(
      typeof window.startMinute === "number" &&
        Number.isFinite(window.startMinute) &&
        typeof window.endMinute === "number" &&
        Number.isFinite(window.endMinute) &&
        window.endMinute > window.startMinute,
      `客流窗口 ${window.id} 的时间范围无效`,
    );
    assert(
      typeof window.baseRate === "number" &&
        Number.isFinite(window.baseRate) &&
        window.baseRate >= 0,
      `客流窗口 ${window.id} 的客流强度无效`,
    );
    if (window.phaseKind !== undefined) {
      assert(
        window.phaseKind === "normal" || window.phaseKind === "night_prep",
        `客流窗口 ${window.id} 的 phaseKind 无效`,
      );
    }
    if (window.originWeights !== undefined) {
      assert(isRecord(window.originWeights), `客流窗口 ${window.id} 的起点权重必须是对象`);
      for (const [stationId, weight] of Object.entries(window.originWeights)) {
        assert(stationIds.has(stationId), `客流窗口引用了未知起点 ${stationId}`);
        assert(
          typeof weight === "number" && Number.isFinite(weight) && weight >= 0,
          `客流窗口 ${window.id} 的起点权重无效`,
        );
      }
    }
    if (window.destinationWeights !== undefined) {
      assert(isRecord(window.destinationWeights), `客流窗口 ${window.id} 的终点权重必须是对象`);
      for (const [stationId, weight] of Object.entries(window.destinationWeights)) {
        assert(stationIds.has(stationId), `客流窗口引用了未知终点 ${stationId}`);
        assert(
          typeof weight === "number" && Number.isFinite(weight) && weight >= 0,
          `客流窗口 ${window.id} 的终点权重无效`,
        );
      }
    }
    if (window.flow !== undefined) {
      assert(isRecord(window.flow), `客流窗口 ${window.id} 的分类流模型无效`);
      assert(
        Array.isArray(window.flow.sources) && window.flow.sources.length > 0,
        `客流窗口 ${window.id} 至少需要一条来源类型规则`,
      );
      const sourceKinds = new Set<string>();
      let hasDestinationWeight = false;
      for (const source of window.flow.sources) {
        assert(isRecord(source), `客流窗口 ${window.id} 的来源类型规则必须是对象`);
        assert(
          typeof source.kind === "string" && validKinds.has(source.kind),
          `客流窗口 ${window.id} 的来源类型无效`,
        );
        assert(!sourceKinds.has(source.kind), `客流窗口 ${window.id} 的来源类型重复：${source.kind}`);
        sourceKinds.add(source.kind);
        assert(
          typeof source.share === "number" && Number.isFinite(source.share) && source.share >= 0,
          `客流窗口 ${window.id} 的来源占比无效`,
        );
        assert(
          isRecord(source.destinationKindWeights),
          `客流窗口 ${window.id} 缺少目的类型权重`,
        );
        for (const [kind, weight] of Object.entries(source.destinationKindWeights)) {
          assert(validKinds.has(kind), `客流窗口 ${window.id} 引用了未知目的类型 ${kind}`);
          assert(
            typeof weight === "number" && Number.isFinite(weight) && weight >= 0,
            `客流窗口 ${window.id} 的目的类型权重无效`,
          );
          if (weight > 0) hasDestinationWeight = true;
        }
      }
      assert(hasDestinationWeight, `客流窗口 ${window.id} 至少需要一个有效目的类型`);
    } else {
      assert(
        isRecord(window.originWeights) && isRecord(window.destinationWeights),
        `客流窗口 ${window.id} 缺少权重或分类流模型`,
      );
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

