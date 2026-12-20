import type { StationGlyph } from "../types/game";
import type { IconName } from "./Icons";
export { stationDemandColor, stationGlyph, supplyColor } from "../lib/stationVisuals";

export const stationGlyphIcons: Record<StationGlyph, IconName> = {
  dormitory: "home",
  teaching: "school",
  academy: "academy",
  study: "book",
  food: "food",
  gate: "gate",
  hospital: "alert",
  parcel: "download",
};
