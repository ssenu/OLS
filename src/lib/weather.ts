import type { Weather } from "./types";

export const WEATHER_LABEL: Record<Weather, string> = { clear: "맑음", partly: "구름 조금", cloudy: "흐림", rain: "비", snow: "눈" };

/** "맑음 3°". 기온은 반올림한다. 날씨가 없으면 빈 글 */
export function weatherText({ weather, temp }: { weather: Weather | null; temp: number | null }): string {
  if (weather === null) return "";
  return temp === null ? WEATHER_LABEL[weather] : `${WEATHER_LABEL[weather]} ${Math.round(temp)}°`;
}
