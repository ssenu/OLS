import type { Weather } from "../lib/types";
import { Moving } from "./Moving";
import { WeatherMark } from "./WeatherMark";

/** OLS. O 자리에 그날의 날씨 표시가 들어간다. 크기는 --s로 정한다. moving이면 글을 열 때 O가 글의 날짜로 옮겨 간다. */
export function Logo({ weather, moving = false }: { weather: Weather | null; moving?: boolean }) {
  return (
    <span className="logo ols" role="img" aria-label="OLS">
      <Moving name={moving ? "sky" : null}>
        <WeatherMark weather={weather} size="big" />
      </Moving>
      <span>LS</span>
    </span>
  );
}
