import Supercluster from "supercluster";
import { wrapNear, type Bounds } from "../lib/geo";
import type { Place, PostSummary } from "../lib/types";

export type PinPost = PostSummary & { place: Place };

/** 지도의 핀 하나. posts는 최신 글이 먼저다. key는 담긴 글이 같으면 같다. */
export type PinGroup = { key: string; lat: number; lng: number; posts: PinPost[] };

/** 지도를 가장 크게 확대했을 때 */
export const MAX_ZOOM = 18;

/** 핀 사이의 가장 가까운 거리(px). 누르는 자리의 크기와 같다. */
const RADIUS = 44;
/** 확대 0에서 세계의 너비(px) */
const WORLD = 512;
/** 메르카토르 지도가 끝나는 위도 */
const MAX_LAT = 85.0511;

/** 글들을 한 묶음으로 만든다. 자리는 그 가운데다. */
export function groupOf(posts: PinPost[]): PinGroup {
  const first = posts[0]!.place;
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  const lat = mean(posts.map((post) => post.place.lat));
  // 날짜 변경선 양쪽의 가운데가 지구 반대편이 되지 않게 한다.
  const lng = mean(posts.map((post) => wrapNear(post.place.lng, first.lng)));
  return {
    key: posts.map((post) => post.id).sort().join(" "),
    lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)),
    lng: wrapNear(lng, 0),
    posts: posts.toSorted((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
  };
}

/** 그 확대에서 두 핀 사이의 화면 거리 */
function pixelsBetween(a: PinGroup, b: PinGroup, zoom: number): number {
  const x = (wrapNear(a.lng, b.lng) - b.lng) / 360;
  const mercator = (lat: number) => Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI);
  return WORLD * 2 ** zoom * Math.hypot(x, mercator(a.lat) - mercator(b.lat));
}

/**
 * supercluster는 묶은 뒤에 옮겨 간 가운데끼리의 거리와 날짜 변경선 너머는 보지 않는다.
 * 그래서 아직 겹치는 것을 마저 합친다.
 */
function mergeOverlaps(groups: PinGroup[], zoom: number): PinGroup[] {
  const apart: PinGroup[] = [];
  for (let group of groups) {
    let near: number;
    while ((near = apart.findIndex((other) => pixelsBetween(other, group, zoom) < RADIUS)) !== -1) {
      group = groupOf([...apart.splice(near, 1)[0]!.posts, ...group.posts]);
    }
    apart.push(group);
  }
  return apart;
}

type Index = { clusters: Supercluster<{ order: number }>; byZoom: Map<number, PinGroup[]> };
const indexes = new WeakMap<PinPost[], Index>();

/** 온 세계의 묶음. 지도가 움직일 때마다 부르므로 핀 목록과 확대마다 한 번만 만든다. */
function groupsAt(pins: PinPost[], zoom: number): PinGroup[] {
  let index = indexes.get(pins);
  if (!index) {
    const clusters = new Supercluster<{ order: number }>({ radius: RADIUS, extent: WORLD, maxZoom: MAX_ZOOM });
    clusters.load(
      pins.map(({ place }, order) => ({ type: "Feature", geometry: { type: "Point", coordinates: [place.lng, place.lat] }, properties: { order } })),
    );
    index = { clusters, byZoom: new Map() };
    indexes.set(pins, index);
  }
  const { clusters, byZoom } = index;
  const level = Math.min(Math.floor(zoom), MAX_ZOOM);
  let groups = byZoom.get(level);
  if (!groups) {
    groups = clusters.getClusters([-180, -90, 180, 90], level).map(({ properties }) => {
      const members = "cluster_id" in properties ? clusters.getLeaves(properties.cluster_id, Infinity).map((leaf) => leaf.properties) : [properties];
      // 받은 순서로 되돌려야 같은 날의 글이 최신순으로 남는다.
      return groupOf(members.map(({ order }) => order).sort((a, b) => a - b).map((order) => pins[order]!));
    });
    groups = mergeOverlaps(groups, level);
    byZoom.set(level, groups);
  }
  return groups;
}

/** 범위 안의 핀을 화면에서 겹치지 않게 묶는다. 범위의 경도는 180을 넘어도 된다. */
export function clusterPins(pins: PinPost[], [w, s, e, n]: Bounds, zoom: number): PinGroup[] {
  return groupsAt(pins, zoom).filter(({ lat, lng }) => {
    const eastOfWest = (((lng - w) % 360) + 360) % 360;
    return lat >= s && lat <= n && eastOfWest <= e - w;
  });
}

/** 묶음이 처음으로 나뉘는 확대. 가장 크게 확대해도 나뉘지 않으면 null. */
export function dividingZoom(pins: PinPost[], group: PinGroup, zoom: number): number | null {
  for (let level = Math.floor(zoom) + 1; level <= MAX_ZOOM; level++) {
    const now = groupWith(groupsAt(pins, level), group.posts[0]!.id);
    if (now && group.posts.some((post) => !now.posts.includes(post))) return level;
  }
  return null;
}

/** 그 글이 들어 있는 묶음 */
export function groupWith(groups: PinGroup[], postId: string): PinGroup | undefined {
  return groups.find((group) => group.posts.some((post) => post.id === postId));
}

/** 핀을 서버에서 다시 받은 뒤의 같은 묶음. 지운 글은 빠지고, 남은 글이 없으면 null. */
export function refreshGroup(group: PinGroup, pins: PinPost[]): PinGroup | null {
  const ids = new Set(group.posts.map((post) => post.id));
  const posts = pins.filter((post) => ids.has(post.id));
  return posts.length ? groupOf(posts) : null;
}
