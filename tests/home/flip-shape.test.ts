import { expect, test } from "vitest";
import { flipShape } from "../../src/home/flip-shape";

const numbers = (shape: string) => (shape.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

test("0은 달력, 1은 지도이고 사이에서 숫자가 끊기지 않는다", () => {
  const steps = Array.from({ length: 21 }, (_, n) => flipShape(n / 20));
  for (const [n, shape] of steps.entries()) {
    expect(shape).not.toMatch(/NaN|undefined|Infinity/);
    // 누를 때마다 같은 조각이 움직이는 것이라서, 조각의 수와 종류는 늘 같다.
    expect(shape.replace(/-?\d+(\.\d+)?/g, "#")).toBe(steps[0]!.replace(/-?\d+(\.\d+)?/g, "#"));
    if (n === 0) continue;
    const before = numbers(steps[n - 1]!);
    numbers(shape).forEach((value, i) => expect(Math.abs(value - before[i]!)).toBeLessThanOrEqual(6));
  }
  // 달력은 네모난 종이, 지도는 누운 마름모
  expect(steps[0]).toContain("M5.00 9.00L43.00 9.00L43.00 43.00L5.00 43.00Z");
  expect(steps[20]).toContain("M24.00 17.00L47.00 31.00L24.00 45.00L1.00 31.00Z");
});
