import { expect, test } from "vitest";
import { monthGrid } from "../../src/editor/DayPanel";

test("한 달: 2026년 12월은 화요일부터 31일, 오늘 다음 날부터 미래", () => {
  const month = monthGrid(2026, 12, "2026-12-30");
  expect(month.lead).toBe(2);
  expect(month.days).toHaveLength(31);
  expect(month.days[0]).toEqual({ date: "2026-12-01", day: 1, future: false });
  expect(month.days.filter(({ future }) => future).map(({ day }) => day)).toEqual([31]);
});

test("2월은 해마다 길이가 다르다", () => {
  expect(monthGrid(2024, 2, "2026-12-30").days).toHaveLength(29);
  expect(monthGrid(2026, 2, "2026-12-30")).toMatchObject({ lead: 0, days: { length: 28 } });
});
