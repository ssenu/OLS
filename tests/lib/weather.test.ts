import { expect, test } from "vitest";
import { weatherText } from "../../src/lib/weather";

test("날씨와 기온", () => {
  expect(weatherText({ weather: "clear", temp: 3 })).toBe("맑음 3°");
  expect(weatherText({ weather: "snow", temp: 0 })).toBe("눈 0°");
  expect(weatherText({ weather: "rain", temp: null })).toBe("비");
  // 기온은 소수로도 저장되지만 정수로 보여 준다.
  expect(weatherText({ weather: "rain", temp: 6.4 })).toBe("비 6°");
  expect(weatherText({ weather: "snow", temp: -0.4 })).toBe("눈 0°");
  expect(weatherText({ weather: null, temp: null })).toBe("");
});
