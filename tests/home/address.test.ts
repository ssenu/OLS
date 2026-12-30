import { expect, test } from "vitest";
import { readAddress, writeAddress } from "../../src/home/address";

const read = (query: string, remembered?: string) => readAddress(new URLSearchParams(query), remembered);

test("적기: 달력은 해, 지도는 나라", () => {
  expect(writeAddress({ mode: "cal", board: "date", year: 2026, country: "kr" })).toBe("/?board=date&year=2026");
  expect(writeAddress({ mode: "map", board: null, year: 2026, country: "kr" })).toBe("/?country=kr");
  expect(writeAddress({ mode: "cal", board: "a b&c", year: 2026, country: "kr" })).toBe("/?board=a+b%26c&year=2026");
  expect(writeAddress({ mode: "cal", board: null, year: null, country: "kr" })).toBe("/");
});

test("읽기: 나라가 있으면 지도, 해가 있으면 달력", () => {
  expect(read("country=kr", "cal")).toEqual({ mode: "map", board: null, year: null, country: "kr" });
  expect(read("board=daily&year=2025", "map")).toEqual({ mode: "cal", board: "daily", year: 2025, country: "kr" });
});

test("둘 다 없으면 이 기기에서 마지막으로 고른 쪽, 고른 적이 없으면 달력", () => {
  expect(read("", "map").mode).toBe("map");
  expect(read("board=date", "map")).toMatchObject({ mode: "map", board: "date" });
  expect(read("", undefined).mode).toBe("cal");
});

test("알 수 없는 값은 없는 것으로 본다", () => {
  expect(read("year=abc&country=zz&board=", "???")).toEqual({ mode: "cal", board: null, year: null, country: "kr" });
  expect(read("year=20260", "map").mode).toBe("map");
});

test("적은 것을 읽으면 그대로", () => {
  for (const view of [
    { mode: "cal", board: "우리 집", year: 2025, country: "kr" },
    { mode: "map", board: "date", year: null, country: "kr" },
  ] as const) {
    expect(readAddress(new URL(writeAddress(view), "http://x").searchParams, undefined)).toEqual(view);
  }
});
