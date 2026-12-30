import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";

const LAND = "#e8eff6";
const WATER = "#b7d3ec";
const GREEN = "#cde4d6";
const MAIN_ROAD = "#ffffff";
const SMALL_ROAD = "#f3f7fb";

/** OpenFreeMap positron의 층 이름마다의 색. 여기 없는 층은 원래 색 그대로다. */
const COLORS: Record<string, string> = {
  background: LAND,
  landuse_residential: LAND,
  road_area_pier: LAND,
  road_pier: LAND,
  water: WATER,
  waterway: WATER,
  park: GREEN,
  landcover_wood: GREEN,
  highway_major_inner: MAIN_ROAD,
  highway_major_subtle: MAIN_ROAD,
  highway_motorway_inner: MAIN_ROAD,
  highway_motorway_subtle: MAIN_ROAD,
  highway_motorway_bridge_inner: MAIN_ROAD,
  tunnel_motorway_inner: MAIN_ROAD,
  highway_minor: SMALL_ROAD,
  highway_path: SMALL_ROAD,
};

const KOREAN_NAME: ExpressionSpecification = ["coalesce", ["get", "name:ko"], ["get", "name"]];

function themed(layer: LayerSpecification): LayerSpecification {
  if (layer.type === "symbol") {
    // 도로 번호처럼 이름이 아닌 글자는 그대로 둔다.
    const showsName = JSON.stringify(layer.layout?.["text-field"] ?? "").includes('"name');
    return showsName ? { ...layer, layout: { ...layer.layout, "text-field": KOREAN_NAME } } : layer;
  }
  const color = COLORS[layer.id];
  if (color === undefined) return layer;
  return { ...layer, paint: { ...layer.paint, [`${layer.type}-color`]: color } } as LayerSpecification;
}

/** 받은 지도 스타일의 이름을 한국어로, 색을 하늘 유리에 맞는 옅은 파랑으로 바꾼 것. */
export function koreanSky(style: StyleSpecification): StyleSpecification {
  return { ...style, layers: style.layers.map(themed) };
}
