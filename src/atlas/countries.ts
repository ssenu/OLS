import type { LngLat } from "../lib/geo";
import type { CountryId } from "../lib/types";

/** 선은 첫 점 다음부터 바로 앞 점과의 차이로 적혀 있다. rank가 작을수록 큰 곳이라 멀리서도 이름을 쓴다. */
export type CountryMap = { names: [name: string, x: number, y: number, rank: number][]; lines: Record<string, number[][]> };

export type Country = {
  id: CountryId;
  name: string;
  holds(at: LngLat): boolean;
  /** 처음에 한눈에 보일 곳: 가운데와 크기 */
  frame: { x: number; y: number; w: number; h: number };
  /** 끌어도 화면의 가운데가 벗어날 수 없는 곳 */
  bounds: [x0: number, y0: number, x1: number, y1: number];
  load(): Promise<CountryMap>;
};

type Corner = [lng: number, lat: number];

/** 바다에서 이웃 나라와 갈리는 자리를 따라 두른 선. 쓰시마와 규슈는 밖이고 독도는 안이다. */
const KOREA: Corner[] = [
  [124.5, 33.0], [127.5, 33.0], [128.95, 34.6], [128.95, 34.95], [129.6, 35.1], [130.0, 36.5],
  [130.6, 37.2], [132.0, 37.0], [132.0, 37.7], [130.5, 37.7], [128.9, 38.7], [124.5, 38.7],
];

/** 점에서 동쪽으로 그은 선이 테두리를 홀수 번 지나면 안쪽이다. */
function inside(corners: Corner[], { lng, lat }: LngLat): boolean {
  let within = false;
  corners.forEach(([x1, y1], n) => {
    const [x0, y0] = corners.at(n - 1)!;
    if (y0 > lat !== y1 > lat && lng < x0 + ((x1 - x0) * (lat - y0)) / (y1 - y0)) within = !within;
  });
  return within;
}

/** 지도가 있는 나라를 더한 순서대로. 지금은 한국 하나다. */
export const COUNTRIES: readonly Country[] = [
  {
    id: "kr",
    name: "한국",
    holds: (at) => inside(KOREA, at),
    frame: { x: 15800, y: 12400, w: 23500, h: 26900 },
    bounds: [900, 200, 26800, 24800],
    load: () => import("./kr.json").then((file) => file.default as unknown as CountryMap),
  },
];

/** 그 자리가 들어 있는 나라. 아직 지도가 없는 곳이면 null */
export const countryOf = (at: LngLat): CountryId | null => COUNTRIES.find((country) => country.holds(at))?.id ?? null;
