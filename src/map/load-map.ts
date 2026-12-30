import type { ErrorEvent, Map, MapOptions, MapSourceDataEvent, Marker, StyleSpecification } from "maplibre-gl";
import type { Bounds } from "../lib/geo";
import { MAX_ZOOM } from "./cluster";
import { koreanSky } from "./map-theme";

// 지도를 불러오는 일. 첫 화면의 지도와 글쓰기의 작은 지도가 함께 쓴다.

const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
/** scripts/copy-maplibre.mjs가 복사해 둔다. */
const WORKER_URL = "/maplibre/maplibre-gl-worker.mjs";
const LOAD_TIMEOUT_MS = 15_000;

/** 세계를 모두 담을 수 있을 만큼 축소한다. */
const MIN_ZOOM = -1;
/** 한 곳을 보여줄 때의 확대 */
export const PLACE_ZOOM = 14;
export const KOREA: Bounds = [124.5, 33, 131, 38.7];

export type Loaded = { map: Map; MarkerClass: typeof Marker };

type Events = {
  /** 지도가 만들어졌다. 아직 그려지지는 않았다. */
  onCreated(loaded: Loaded): void;
  /** 처음으로 그려졌다. */
  onReady?(): void;
  /** 못 불러왔다. 만들던 지도는 이미 치웠다. */
  onFail(): void;
};

/** container에 지도를 불러온다. 돌려준 함수를 부르면 지도를 없애고, 그 뒤로는 아무것도 알리지 않는다. */
export function loadMap(container: HTMLElement, { onCreated, onReady, onFail }: Events, options: Partial<MapOptions> = {}): () => void {
  const controller = new AbortController();
  let map: Map | undefined;
  const remove = () => {
    clearTimeout(timer);
    controller.abort();
    map?.remove();
    // 못 불러온 뒤에 다시 부르거나 화면을 떠날 때 또 불린다.
    map = undefined;
  };
  const fail = () => {
    if (controller.signal.aborted) return;
    remove();
    onFail();
  };
  const timer = setTimeout(fail, LOAD_TIMEOUT_MS);

  createMap(container, controller.signal, options).then((created) => {
    map = created.map;
    // 첫 타일이 오거나, 타일이 안 와도 그릴 것을 다 그렸으면 쓸 수 있는 지도다.
    let usable = false;
    const settle = () => {
      if (usable) return;
      usable = true;
      clearTimeout(timer);
      onReady?.();
    };
    map.on("load", settle);
    map.on("sourcedata", (event: MapSourceDataEvent) => event.tile && settle());
    // 타일 한 장이 안 온 것은 넘어간다. 타일이 어디 있는지를 못 받으면 빈 지도만 남는다.
    map.on("error", (event: ErrorEvent & { sourceId?: string; tile?: unknown }) => {
      if (!usable && event.sourceId && !event.tile) fail();
    });
    onCreated(created);
  }).catch(fail);
  return remove;
}

/** 지도 코드와 스타일을 받아서 지도를 만든다. WebGL이 없으면 던진다. */
async function createMap(container: HTMLElement, signal: AbortSignal, options: Partial<MapOptions>): Promise<Loaded> {
  const [gl, style] = await Promise.all([
    import("maplibre-gl"),
    fetch(STYLE_URL, { signal }).then((res) => {
      if (!res.ok) throw new Error(`지도 스타일을 받지 못했어요: ${res.status}`);
      return res.json() as Promise<StyleSpecification>;
    }),
    import("maplibre-gl/dist/maplibre-gl.css"),
  ]);
  signal.throwIfAborted();
  gl.setWorkerUrl(WORKER_URL);
  const constrain = keepInWorld(container);
  const map = new gl.Map({
    ...options,
    container,
    style: koreanSky(style),
    minZoom: MIN_ZOOM,
    maxZoom: MAX_ZOOM,
    maxPitch: 0,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    // 출처는 끌어도 접히지 않게 직접 그린다.
    attributionControl: false,
    locale: { "Map.Title": "지도", "NavigationControl.ZoomIn": "확대", "NavigationControl.ZoomOut": "축소", ...options.locale },
    transformConstrain: (center, zoom) => {
      const kept = constrain(center, zoom);
      return { center: new gl.LngLat(kept.lng, kept.lat), zoom: kept.zoom };
    },
  });
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new gl.NavigationControl({ showCompass: false }), "bottom-right");
  return { map, MarkerClass: gl.Marker };
}

/** 기본 제한은 세계의 높이가 화면을 채울 때까지만 축소해서, 세로로 긴 폰에서는 먼 나라들이 한 번에 보이지 않는다. */
function keepInWorld(container: HTMLElement) {
  return (center: { lng: number; lat: number }, wanted: number) => {
    const zoom = Math.max(MIN_ZOOM, Math.min(wanted, MAX_ZOOM));
    const half = container.clientHeight / 2 / (512 * 2 ** zoom);
    const y = Math.asinh(Math.tan((center.lat * Math.PI) / 180)) / (2 * Math.PI);
    const room = Math.max(0, 0.5 - half);
    const lat = (Math.atan(Math.sinh(Math.max(-room, Math.min(y, room)) * 2 * Math.PI)) * 180) / Math.PI;
    return { lng: center.lng, lat, zoom };
  };
}
