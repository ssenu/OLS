import { expect, test } from "vitest";
import { weatherText } from "../../src/lib/weather";

test("날씨와 기온", () => {
  expect(weatherText({ weather: "clear", temp: 3 })).toBe("맑음 3°");
  expect(weatherText({ weather: "snow", temp: 0 })).toBe("눈 0°");
  expect(weatherText({ weather: "rain", temp: null })).toBe("비");
  expect(weatherText({ weather: null, temp: null })).toBe("");
});
