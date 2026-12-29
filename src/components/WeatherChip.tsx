import { TIME_LABEL, WEATHER_LABEL } from "../lib/sky";
import type { TimeOfDay, Weather } from "../lib/types";
import { WeatherIcon } from "./WeatherIcon";

/** "비 6° · 밤". 날씨를 안 고른 글에는 아무것도 없다. 유리 카드 위에 놓는다. */
export function WeatherChip({ weather, temp, time }: { weather: Weather | null; temp: number | null; time: TimeOfDay }) {
  if (weather === null) return null;
  const degrees = temp === null ? "" : ` ${Math.round(temp)}°`;
  return (
    <span className="ols-chip">
      <WeatherIcon weather={weather} time={time} />
      {`${WEATHER_LABEL[weather]}${degrees} · ${TIME_LABEL[time]}`}
    </span>
  );
}
