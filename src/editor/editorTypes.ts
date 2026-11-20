export type EditorTool =
  | "select"
  | "marquee"
  | "station"
  | "intersection"
  | "road"
  | "water"
  | "park"
  | "building";

export type EditorSelection =
  | { type: "station"; id: string }
  | { type: "edge"; id: string }
  | { type: "decoration"; id: string }
  | null;

export type EditorItemSelection =
  | { type: "station"; id: string }
  | { type: "decoration"; id: string }
  | { type: "edgePoint"; id: string; index: number };

export const editorToolLabels: Record<EditorTool, string> = {
  select: "选择",
  marquee: "框选",
  station: "站点",
  intersection: "路口",
  road: "道路",
  water: "水域",
  park: "绿地",
  building: "建筑",
};
