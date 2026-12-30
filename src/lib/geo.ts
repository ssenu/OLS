export type LngLat = { lng: number; lat: number };

/** 서, 남, 동, 북. 날짜 변경선을 넘으면 동쪽이 180보다 크다. */
export type Bounds = [w: number, s: number, e: number, n: number];

const EARTH_RADIUS_KM = 6371;
const radians = (degrees: number) => (degrees * Math.PI) / 180;

/** 두 곳 사이의 직선거리(km). */
export function kmBetween(a: LngLat, b: LngLat): number {
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** 같은 곳을 가리키는 경도 가운데 기준에 가장 가까운 것. 180을 넘을 수 있다. */
export function wrapNear(lng: number, reference: number): number {
  return lng + 360 * Math.round((reference - lng) / 360);
}

/** 모든 곳을 담는 가장 좁은 범위. 한국과 하와이처럼 날짜 변경선을 넘는 편이 좁으면 넘는다. */
export function boundsOf(points: LngLat[]): Bounds {
  const lats = points.map((point) => point.lat);
  const lngs = points.map((point) => point.lng).sort((a, b) => a - b);
  // 가장 넓게 비어 있는 곳의 바로 동쪽에서 시작한다.
  let west = lngs[0]!;
  let east = lngs.at(-1)!;
  for (let i = 1; i < lngs.length; i++) {
    if (lngs[i]! - lngs[i - 1]! > west + 360 - east) [west, east] = [lngs[i]!, lngs[i - 1]! + 360];
  }
  return [west, Math.min(...lats), east, Math.max(...lats)];
}

/** 날씨를 찾을 좌표. 소수 둘째 자리(약 1km)면 넉넉해서, 바깥 서비스에는 정확한 곳을 알리지 않는다. */
export const coarse = (degrees: number) => Math.round(degrees * 100) / 100;
