import type { Weather } from "../lib/types";
import { WeatherMark } from "./WeatherMark";

/** OLS. O 자리에 그날의 날씨 표시가 들어간다. 크기는 --s로 정한다. */
export function Logo({ weather }: { weather: Weather | null }) {
  return (
    <span className="logo ols" role="img" aria-label="OLS">
      <WeatherMark weather={weather} size="big" />
      <span>LS</span>
    </span>
  );
}
