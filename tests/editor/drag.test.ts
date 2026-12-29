import { describe, expect, test } from "vitest";
import { rowAt } from "../../src/editor/drag";

// 높이가 다른 세 줄: 100~140, 140~440, 440~500
const rows = [
  { top: 100, bottom: 140 },
  { top: 140, bottom: 440 },
  { top: 440, bottom: 500 },
];

describe("rowAt", () => {
  test("손끝이 있는 줄", () => {
    expect([100, 139, 140, 439, 440, 499].map((y) => rowAt(y, rows))).toEqual([0, 0, 1, 1, 2, 2]);
  });

  test("맨 위와 맨 아래를 지나면 그 끝의 줄", () => {
    expect([-50, 99, 500, 2000].map((y) => rowAt(y, rows))).toEqual([0, 0, 2, 2]);
  });
});
