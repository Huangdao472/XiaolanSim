import tutorialJson from '../src/content/maps/tutorial.json';
import * as campaign from '../src/content/campaign';
import { parseLevelConfig } from '../src/content/loadLevel';

export * from '../src/content/loadLevel';
export const tutorialLevel = parseLevelConfig(tutorialJson);
export const campaignLevels = await Promise.all(campaign.campaignLevels.map((item) => campaign.loadCampaignLevel(item.index)));
export const campaignLevelAt = (index: number) => campaignLevels.find((item) => item.index === index) ?? campaignLevels[0];
export const loadCampaignLevel = campaign.loadCampaignLevel;
export const mainMenuMap = campaign.mainMenuMap;
export const MAX_UNLOCKED_LEVELS = campaign.MAX_UNLOCKED_LEVELS;
export const starScoreThresholds = campaign.starScoreThresholds;
export const resolveUnlockedTools = campaign.resolveUnlockedTools;
export * from '../src/content/campaignProgress';
export * from '../src/content/runSave';
export * from '../src/sim/pathfinding';
export {
  resolveDemandWeights as testResolveDemandWeights,
  resolveOriginWeights as testResolveOriginWeights,
  resolveDestinationKindWeights as testResolveDestinationKindWeights,
  defaultFlowConfig as testDefaultFlowConfig,
  inferFlowConfig as testInferFlowConfig,
} from '../src/sim/personFlow';
export * from '../src/sim/GameEngine';
export * from '../src/sim/endless';
export * from '../src/sim/autoOperator';
export * from '../src/content/endlessRecords';
export * from '../src/content/endlessPresets';
export * from '../src/content/endlessSync';
export * from '../src/lib/format';
export * from '../src/editor/mapEdits';
export * from '../src/render/MapRenderer';
export * from '../src/content/workshop';
export * from '../src/lib/nativeBridge';
