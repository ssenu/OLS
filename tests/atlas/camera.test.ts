import { expect, test } from "vitest";
import { clampCamera, flight, homeCamera, MAX_SCALE, toScreen, zoomAt, type Camera } from "../../src/atlas/camera";
import { COUNTRIES } from "../../src/atlas/countries";

const korea = COUNTRIES[0]!;
const SIZES = [{ w: 640, h: 640 }, { w: 340, h: 330 }, { w: 340, h: 180 }];

test("처음에는 온 나라가 다 보인다", () => {
  const { x, y, w, h } = korea.frame;
  for (const size of SIZES) {
    const home = homeCamera(korea, size);
    const [left, top] = toScreen(home, size, [x - w / 2, y - h / 2]);
    const [right, bottom] = toScreen(home, size, [x + w / 2, y + h / 2]);
    expect(Math.min(left, top)).toBeGreaterThanOrEqual(-0.01);
    expect(right).toBeLessThanOrEqual(size.w + 0.01);
    expect(bottom).toBeLessThanOrEqual(size.h + 0.01);
  }
});

test("가장자리로 넓힌 만큼은 비워 두고 맞춘다", () => {
  const { x, y, w, h } = korea.frame;
  const size = { w: 732, h: 682 };
  const home = homeCamera(korea, size, [14, 52, 28, 40]);
  const [left, top] = toScreen(home, size, [x - w / 2, y - h / 2]);
  const [right, bottom] = toScreen(home, size, [x + w / 2, y + h / 2]);
  expect(left).toBeGreaterThanOrEqual(39.9);
  expect(top).toBeGreaterThanOrEqual(13.9);
  expect(right).toBeLessThanOrEqual(size.w - 51.9);
  expect(bottom).toBeLessThanOrEqual(size.h - 27.9);
});

test("한 점을 잡고 확대하면 그 점은 화면의 같은 자리", () => {
  const size = SIZES[0]!;
  const home = homeCamera(korea, size);
  const at: [number, number] = [430, 210];
  const from: Camera = { x: 9000, y: 6000, s: 0.2 };
  const point: [number, number] = [from.x + (at[0] - size.w / 2) / from.s, from.y + (at[1] - size.h / 2) / from.s];
  // 끝까지 확대하거나 축소해서 배율이 막혀도 그대로다.
  for (const times of [1.1, 2.2, 0.7, 1000, 0.0001]) {
    const [x, y] = toScreen(zoomAt(from, home, size, at, times), size, point);
    expect(Math.hypot(x - at[0], y - at[1]), String(times)).toBeLessThan(0.01);
  }
  expect(zoomAt(from, home, size, at, 1000).s).toBe(MAX_SCALE);
  expect(zoomAt(from, home, size, at, 0.0001).s).toBe(home.s);
});

test("가는 길의 처음과 끝은 from과 to이고 350~1900ms", () => {
  const size = SIZES[0]!;
  const spots: Camera[] = [{ x: 9000, y: 6000, s: 0.02 }, { x: 16400, y: 16400, s: 1.2 }, { x: 16400.5, y: 16400, s: 0.4 }, { x: 9000, y: 25000, s: 1.7 }];
  for (const from of spots)
    for (const to of spots) {
      const { at, ms } = flight(from, to, size);
      expect(ms).toBeGreaterThanOrEqual(350);
      expect(ms).toBeLessThanOrEqual(1900);
      for (const [k, want] of [[0, from], [1, to]] as const) {
        const got = at(k);
        expect(got.x).toBeCloseTo(want.x, 3);
        expect(got.y).toBeCloseTo(want.y, 3);
        expect(got.s).toBeCloseTo(want.s, 6);
      }
      for (let k = 0; k <= 1; k += 0.05) expect(Object.values(at(k)).every(Number.isFinite)).toBe(true);
    }
});

test("멀리 갈 때는 물러났다가 다가간다", () => {
  const { at } = flight({ x: 9000, y: 6000, s: 1 }, { x: 16400, y: 16400, s: 1 }, SIZES[0]!);
  expect(at(0.5).s).toBeLessThan(0.3);
});

test("바다 밖으로 끌고 나갈 수 없고 처음보다 작아지지 않는다", () => {
  const home = homeCamera(korea, SIZES[0]!);
  const [x0, y0, x1, y1] = korea.bounds;
  expect(clampCamera({ x: -1e6, y: -1e6, s: 0 }, home, korea)).toEqual({ x: x0, y: y0, s: home.s });
  expect(clampCamera({ x: 1e6, y: 1e6, s: 99 }, home, korea)).toEqual({ x: x1, y: y1, s: MAX_SCALE });
  expect(clampCamera(home, home, korea)).toEqual(home);
});
