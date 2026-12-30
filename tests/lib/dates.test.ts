import { afterEach, expect, test, vi } from "vitest";
import { dateParts, formatDate, koreanYear } from "../../src/lib/dates";

afterEach(() => vi.unstubAllEnvs());

test.each(["Pacific/Kiritimati", "UTC", "Pacific/Pago_Pago"])("서버 시간대가 %s여도 적은 날짜 그대로", (zone) => {
  vi.stubEnv("TZ", zone);
  expect(formatDate("2026-11-23")).toBe("2026.11.23");
  expect(formatDate("2026-01-01")).toBe("2026.01.01");
});

test.each(["Pacific/Kiritimati", "UTC", "Pacific/Pago_Pago"])("서버 시간대가 %s여도 적은 날짜의 해, 달, 날, 요일", (zone) => {
  vi.stubEnv("TZ", zone);
  expect(dateParts("2026-12-30")).toEqual({ year: 2026, month: 12, day: 30, weekday: "수" });
  expect(dateParts("2024-02-29")).toEqual({ year: 2024, month: 2, day: 29, weekday: "목" });
});

test("올해는 한국 시간으로 센다", () => {
  expect(koreanYear(new Date("2026-12-31T14:59:59Z"))).toBe(2026);
  expect(koreanYear(new Date("2026-12-31T15:00:00Z"))).toBe(2027);
});
