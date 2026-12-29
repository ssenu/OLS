import { expect, test } from "vitest";
import { formatClock, parseClock } from "../../src/lib/clock";

test.each([
  ["1:05", 65], ["0:09", 9], ["1:02:03", 3723], ["65", 65], [" 1:05 ", 65], ["75:00", 4500],
  ["1:75", null], ["가", null], ["1:5", null], ["1:005", null], ["1:02:3", null], ["1:2:03", null],
  ["", null], [":30", null], ["1:", null], ["-5", null], ["1.5", null], ["1:02:03:04", null],
])("%s", (text, seconds) => expect(parseClock(text)).toBe(seconds));

test.each([[65, "1:05"], [9, "0:09"], [0, "0:00"], [3723, "1:02:03"], [3600, "1:00:00"]])("formatClock(%i) → %s", (seconds, text) =>
  expect(formatClock(seconds)).toBe(text),
);
