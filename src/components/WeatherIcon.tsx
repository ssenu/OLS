import type { ReactNode } from "react";
import type { TimeOfDay, Weather } from "../lib/types";
import "./sky.css";

const SMALL_CLOUD = <path d="M9.5 20h8a3.6 3.6 0 0 0 .5-7.16A4.9 4.9 0 0 0 9 11.8 3.9 3.9 0 0 0 9.5 20Z" />;

const SHAPES: Record<Weather, ReactNode> = {
  clear: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.5v2.4M12 19.1v2.4M2.5 12h2.4M19.1 12h2.4M5.3 5.3l1.7 1.7M17 17l1.7 1.7M18.7 5.3L17 7M7 17l-1.7 1.7" />
    </>
  ),
  partly: (
    <>
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.8v1.6M1.8 8h1.6M3.6 3.6l1.1 1.1M12.4 3.6l-1.1 1.1" />
      {SMALL_CLOUD}
    </>
  ),
  cloudy: <path d="M7 18.5h9.5a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 6.6 9.9 4.3 4.3 0 0 0 7 18.5Z" />,
  rain: (
    <>
      <path d="M7 15h9.5a4 4 0 0 0 .6-7.96A5.5 5.5 0 0 0 6.6 6.4 4.3 4.3 0 0 0 7 15Z" />
      <path d="M8.5 18l-1 3M12.5 18l-1 3M16.5 18l-1 3" />
    </>
  ),
  snow: <path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9" />,
};

/** 밤에는 해 대신 달 */
const NIGHT_SHAPES: Partial<typeof SHAPES> = {
  clear: <path d="M20 14.2A8.4 8.4 0 1 1 9.8 4a6.6 6.6 0 0 0 10.2 10.2Z" />,
  partly: (
    <>
      <path d="M5.7 12.4A5 5 0 0 1 8.6 2.6a4.2 4.2 0 0 0 4.6 5.6" />
      {SMALL_CLOUD}
    </>
  ),
};

/** 날씨 그림. 글자 크기와 색을 따른다. 옆에 날씨 이름을 함께 적으므로 읽어 주지 않는다. */
export function WeatherIcon({ weather, time }: { weather: Weather; time?: TimeOfDay }) {
  return (
    <svg
      className="ols-wx"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {(time === "night" && NIGHT_SHAPES[weather]) || SHAPES[weather]}
    </svg>
  );
}
