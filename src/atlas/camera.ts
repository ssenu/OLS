import type { Country } from "./countries";
import type { Point } from "./projection";

/** 화면 가운데에 있는 지도 좌표와, 지도 1칸이 화면의 몇 px인지 */
export type Camera = { x: number; y: number; s: number };
export type Size = { w: number; h: number };

/** 가장 가까이 볼 때 */
export const MAX_SCALE = 1.7;

/** 위아래로 조금 더 비워 두는 폭 */
const ROOM = 22;

/** 나라가 화면에 다 들어오는 자리. edges(위, 오른쪽, 아래, 왼쪽)는 지도를 제 칸보다 넓힌 만큼이라 비워 둔다. */
export function homeCamera({ frame }: Country, { w, h }: Size, [top, right, bottom, left] = [0, 0, 0, 0]): Camera {
  const s = Math.min((h - ROOM - top! - bottom!) / frame.h, (w - left! - right!) / frame.w);
  return { s, x: frame.x + (right! - left!) / 2 / s, y: frame.y + (ROOM + bottom! - top!) / 2 / s };
}

const between = (low: number, value: number, high: number) => Math.max(low, Math.min(high, value));

export function clampCamera(c: Camera, home: Camera, { bounds: [x0, y0, x1, y1] }: Country): Camera {
  return { s: between(home.s, c.s, MAX_SCALE), x: between(x0, c.x, x1), y: between(y0, c.y, y1) };
}

export const toScreen = (c: Camera, { w, h }: Size, [x, y]: Point): Point => [(x - c.x) * c.s + w / 2, (y - c.y) * c.s + h / 2];

/** 화면의 at에 있는 곳을 그 자리에 둔 채 times배로 */
export function zoomAt(c: Camera, home: Camera, { w, h }: Size, [px, py]: Point, times: number): Camera {
  const s = between(home.s, c.s * times, MAX_SCALE);
  const [dx, dy] = [px - w / 2, py - h / 2];
  return { s, x: c.x + dx / c.s - dx / s, y: c.y + dy / c.s - dy / s };
}

const ease = (k: number) => (k < 0.5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);

/** 멀리 갈수록 크게 물러났다가 다가간다. */
const CURVE = 1.35;
/** 한 걸음에 걸리는 시간(ms). 너무 짧거나 길지 않게 자른다. */
const PACE = 520;

/** from에서 to까지 가는 길. at은 시간(0~1)에 맞는 자리를 준다. (van Wijk와 Nuij의 "Smooth and efficient zooming and panning") */
export function flight(from: Camera, to: Camera, { w }: Size): { at(k: number): Camera; ms: number } {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const far = Math.hypot(dx, dy);
  const [w0, w1] = [w / from.s, w / to.s];
  const [length, path] = far < 1 ? straight() : curved();
  return {
    at: (k) => (k <= 0 ? from : k >= 1 ? to : path(ease(k))),
    ms: between(350, Math.abs(length) * PACE, 1900),
  };

  /** 제자리에서 다가가거나 물러나기 */
  function straight(): [number, (k: number) => Camera] {
    return [Math.log(w1 / w0) / CURVE, (k) => ({ x: from.x + dx * k, y: from.y + dy * k, s: from.s * (to.s / from.s) ** k })];
  }

  function curved(): [number, (k: number) => Camera] {
    const square = CURVE ** 2;
    const angle = (width: number, sign: 1 | -1) => {
      const b = (w1 ** 2 - w0 ** 2 + sign * square ** 2 * far ** 2) / (2 * width * square * far);
      return Math.asinh(-b);
    };
    const [r0, r1] = [angle(w0, 1), angle(w1, -1)];
    const length = (r1 - r0) / CURVE;
    return [
      length,
      (k) => {
        const r = CURVE * k * length + r0;
        const gone = (w0 / square) * (Math.cosh(r0) * Math.tanh(r) - Math.sinh(r0));
        return { x: from.x + (dx * gone) / far, y: from.y + (dy * gone) / far, s: (from.s * Math.cosh(r)) / Math.cosh(r0) };
      },
    ];
  }
}
