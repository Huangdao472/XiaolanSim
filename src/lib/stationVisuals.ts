import type { StationConfig, StationGlyph, StationKind } from "../types/game";

export function stationGlyph(station: Pick<StationConfig, "kind" | "glyph">): StationGlyph {
  if (station.glyph) return station.glyph;
  const fallback: Record<StationKind, StationGlyph> = {
    dormitory: "dormitory",
    teaching: "teaching",
    academy: "academy",
    study: "study",
    life: "food",
  };
  return fallback[station.kind];
}

export function supplyColor(available: number, capacity: number) {
  const ratio = available / Math.max(1, capacity);
  if (ratio >= 0.5) {
    return { fill: "#19a56f", deep: "#08764e", pale: "#dcf7e9", state: "充足" };
  }
  if (ratio >= 0.22) {
    return { fill: "#e5a22e", deep: "#a46611", pale: "#fff0ce", state: "偏紧" };
  }
  return { fill: "#e35d4f", deep: "#a93831", pale: "#ffe4e0", state: "紧缺" };
}
