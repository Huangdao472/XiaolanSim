export type EditorTool =
  | "select"
  | "station"
  | "road"
  | "water"
  | "park"
  | "building";

export type EditorSelection =
  | { type: "station"; id: string }
  | { type: "edge"; id: string }
  | { type: "decoration"; id: string }
  | null;

export const editorToolLabels: Record<EditorTool, string> = {
  select: "选择",
  station: "站点",
  road: "道路",
  water: "水域",
  park: "绿地",
  building: "建筑",
};
