import { afterEach, expect, test, vi } from "vitest";
import { formatDate } from "../../src/lib/dates";

afterEach(() => vi.unstubAllEnvs());

test.each(["Pacific/Kiritimati", "UTC", "Pacific/Pago_Pago"])("서버 시간대가 %s여도 적은 날짜 그대로", (zone) => {
  vi.stubEnv("TZ", zone);
  expect(formatDate("2026-11-23")).toBe("2026.11.23");
  expect(formatDate("2026-01-01")).toBe("2026.01.01");
});
