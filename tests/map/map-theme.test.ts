import type { StyleSpecification } from "maplibre-gl";
import { expect, test } from "vitest";
import { koreanSky } from "../../src/map/map-theme";

// 2026-12-29의 https://tiles.openfreemap.org/styles/positron에서 필요한 층만 옮겨 적었다.
const LAND = ["match", ["geometry-type"], ["MultiPolygon", "Polygon"], true, false];
const NAME = ["case", ["has", "name:nonlatin"], ["concat", ["get", "name:latin"], "\n", ["get", "name:nonlatin"]], ["coalesce", ["get", "name_en"], ["get", "name"]]];
const positron = {
  version: 8,
  sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
  sprite: "https://tiles.openfreemap.org/sprites/ofm_f384/ofm",
  glyphs: "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf",
  layers: [
    { id: "background", type: "background", paint: { "background-color": "rgb(242,243,240)" } },
    { id: "park", type: "fill", source: "openmaptiles", "source-layer": "park", filter: LAND, paint: { "fill-color": "rgb(230, 233, 229)" } },
    { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-antialias": true, "fill-color": "rgb(194, 200, 202)" } },
    { id: "landcover_wood", type: "fill", source: "openmaptiles", "source-layer": "landcover", minzoom: 10, paint: { "fill-color": "rgb(220,224,220)", "fill-opacity": 0.5 } },
    { id: "waterway", type: "line", source: "openmaptiles", "source-layer": "waterway", paint: { "line-color": "hsl(195,17%,78%)" } },
    { id: "highway_minor", type: "line", source: "openmaptiles", "source-layer": "transportation", paint: { "line-color": "hsl(0,0%,88%)", "line-width": 2 } },
    { id: "highway_major_inner", type: "line", source: "openmaptiles", "source-layer": "transportation", paint: { "line-color": "#fff" } },
    { id: "highway_motorway_inner", type: "line", source: "openmaptiles", "source-layer": "transportation", paint: { "line-color": ["interpolate", ["linear"], ["zoom"], 5.8, "hsla(0,0%,85%,0.53)", 6, "#fff"] } },
    { id: "highway-name-major", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", layout: { "text-field": NAME, "text-font": ["Noto Sans Regular"] } },
    { id: "highway-shield-non-us", type: "symbol", source: "openmaptiles", "source-layer": "transportation_name", layout: { "text-field": ["to-string", ["get", "ref"]] } },
    { id: "label_city", type: "symbol", source: "openmaptiles", "source-layer": "place", layout: { "text-field": NAME, "text-size": 14 }, paint: { "text-color": "#000" } },
    { id: "label_icon_only", type: "symbol", source: "openmaptiles", "source-layer": "place", layout: { "icon-image": "circle" } },
  ],
} as unknown as StyleSpecification;

type AnyLayer = { layout?: Record<string, unknown>; paint?: Record<string, unknown> };
const layer = (style: StyleSpecification, id: string) => style.layers.find((l) => l.id === id) as AnyLayer;

const themed = koreanSky(positron);

test("이름은 한국어로, 없으면 그곳의 이름으로", () => {
  const korean = ["coalesce", ["get", "name:ko"], ["get", "name"]];
  expect(layer(themed, "label_city").layout).toEqual({ "text-field": korean, "text-size": 14 });
  expect(layer(themed, "highway-name-major").layout!["text-field"]).toEqual(korean);
});

test("이름이 아닌 글자(도로 번호)와 글자가 없는 층은 그대로", () => {
  for (const id of ["highway-shield-non-us", "label_icon_only"]) expect(layer(themed, id)).toEqual(layer(positron, id));
});

test("땅, 물, 녹지, 큰길, 작은 길의 색", () => {
  expect(layer(themed, "background").paint).toEqual({ "background-color": "#e8eff6" });
  expect(layer(themed, "water").paint).toEqual({ "fill-antialias": true, "fill-color": "#b7d3ec" });
  expect(layer(themed, "waterway").paint).toEqual({ "line-color": "#b7d3ec" });
  expect(layer(themed, "park").paint).toEqual({ "fill-color": "#cde4d6" });
  expect(layer(themed, "landcover_wood").paint).toEqual({ "fill-color": "#cde4d6", "fill-opacity": 0.5 });
  expect(layer(themed, "highway_major_inner").paint).toEqual({ "line-color": "#ffffff" });
  expect(layer(themed, "highway_motorway_inner").paint).toEqual({ "line-color": "#ffffff" });
  expect(layer(themed, "highway_minor").paint).toEqual({ "line-color": "#f3f7fb", "line-width": 2 });
});

test("층의 순서와 나머지는 그대로이고, 받은 스타일은 고치지 않는다", () => {
  const before = structuredClone(positron);
  const again = koreanSky(positron);
  expect(positron).toEqual(before);
  expect(again.layers.map((l) => l.id)).toEqual(positron.layers.map((l) => l.id));
  expect({ ...again, layers: [] }).toEqual({ ...positron, layers: [] });
  expect(again.layers.find((l) => l.id === "landcover_wood")).toMatchObject({ minzoom: 10 });
});

test("층이 없는 스타일도 그대로 돌려준다", () => {
  expect(koreanSky({ version: 8, sources: {}, layers: [] })).toEqual({ version: 8, sources: {}, layers: [] });
});
