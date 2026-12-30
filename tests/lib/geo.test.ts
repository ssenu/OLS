import { expect, test } from "vitest";
import { boundsOf, coarse, kmBetween, wrapNear } from "../../src/lib/geo";

const seoul = { lng: 126.978, lat: 37.5665 };
const busan = { lng: 129.0756, lat: 35.1796 };
const honolulu = { lng: -157.8583, lat: 21.3069 };

test("두 곳 사이의 거리", () => {
  expect(kmBetween(seoul, seoul)).toBe(0);
  expect(kmBetween(seoul, busan)).toBeCloseTo(325, -1);
  expect(kmBetween(busan, seoul)).toBe(kmBetween(seoul, busan));
});

test("날짜 변경선을 넘는 두 곳도 가까운 쪽으로 잰다", () => {
  expect(kmBetween({ lng: 179.9, lat: 0 }, { lng: -179.9, lat: 0 })).toBeCloseTo(22.2, 0);
});

test("기준과 가까운 쪽의 경도", () => {
  expect(wrapNear(-179, 178)).toBe(181);
  expect(wrapNear(179, -178)).toBe(-181);
  expect(wrapNear(127, 100)).toBe(127);
});

test("모두 담는 범위", () => {
  expect(boundsOf([seoul, busan])).toEqual([126.978, 35.1796, 129.0756, 37.5665]);
  expect(boundsOf([seoul])).toEqual([126.978, 37.5665, 126.978, 37.5665]);
});

test("날짜 변경선을 넘는 편이 좁으면 넘어서 담는다", () => {
  const [w, s, e, n] = boundsOf([honolulu, seoul]);
  expect([w, s, n]).toEqual([seoul.lng, honolulu.lat, seoul.lat]);
  expect(e).toBeCloseTo(202.1417, 4);
});

test("날씨를 물을 좌표는 소수 둘째 자리까지", () => {
  expect([37.5443878, 127.0374424, -33.8688, -0.001, 180].map(coarse).map(String)).toEqual(["37.54", "127.04", "-33.87", "0", "180"]);
});
