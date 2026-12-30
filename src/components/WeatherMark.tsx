import { useId, type ReactNode } from "react";
import type { Weather } from "../lib/types";
import { weatherText } from "../lib/weather";
import "./mark.css";

/** small: 글자 옆. big: 제목의 O와 사진 자리. pin: 지도의 핀 */
type Size = "small" | "big" | "pin";

/** 가로줄(흐림)과 빗금(비)의 줄 수, 그리고 줄 사이에서 검은 부분이 차지하는 몫 */
const STRIPES: Record<Size, { count: number; cloudy: number; rain: number }> = {
  small: { count: 4, cloudy: 0.56, rain: 0.46 },
  big: { count: 7, cloudy: 0.56, rain: 0.46 },
  pin: { count: 5, cloudy: 0.56, rain: 0.48 },
};

/** 눈 결정의 한 갈래와 가지 한 쌍. 처음 것은 똑바로 위로 뻗는다. */
const ARM = "M50 50V0M35.9 12.3L50 25L64.1 12.3";
const TURNS = [60, 120, 180, 240, 300];

/** 그날의 날씨를 흑백 동그라미 하나로 보여준다. 색은 놓인 곳의 글자색을 따른다. 날씨가 없으면 빈 동그라미. */
export function WeatherMark({ weather, size = "small" }: { weather: Weather | null; size?: Size }) {
  return (
    <svg className="mark" data-weather={weather ?? "none"} viewBox="0 0 100 100" aria-hidden="true">
      {shapeOf(weather, size)}
    </svg>
  );
}

/** 날씨 표시와 "맑음 3°". 날씨를 안 적은 글이면 아무것도 없다. */
export function WeatherNote({ weather, temp }: { weather: Weather | null; temp: number | null }) {
  if (weather === null) return null;
  return (
    <span className="wx">
      <WeatherMark weather={weather} />
      {weatherText({ weather, temp })}
    </span>
  );
}

function shapeOf(weather: Weather | null, size: Size): ReactNode {
  const big = size === "big";
  switch (weather) {
    case null:
      return <Ring r={big ? 40 : 42} width={big ? 20 : 16} />;
    case "clear":
      return <circle cx="50" cy="50" r="50" />;
    case "partly":
      return (
        <>
          <path d="M0 50a50 50 0 0 0 100 0z" />
          <Ring r={big ? 46.5 : 45} width={big ? 7 : 10} />
        </>
      );
    case "snow":
      return (
        <g fill="none" stroke="currentColor" strokeWidth="10">
          <path d={ARM} />
          {TURNS.map((turn) => (
            <path key={turn} d={ARM} transform={`rotate(${turn} 50 50)`} />
          ))}
        </g>
      );
    default:
      return <Stripes weather={weather} size={size} />;
  }
}

const Ring = ({ r, width }: { r: number; width: number }) => <circle cx="50" cy="50" r={r} fill="none" stroke="currentColor" strokeWidth={width} />;

/** 동그라미 모양으로 오려낸 줄무늬 */
function Stripes({ weather, size }: { weather: "cloudy" | "rain"; size: Size }) {
  const id = useId();
  const { count, [weather]: ink } = STRIPES[size];
  const step = 100 / (count - 1 + ink);
  const at = (value: number) => Number(value.toFixed(1));
  return (
    <>
      <clipPath id={id}>
        <circle cx="50" cy="50" r="50" />
      </clipPath>
      <g clipPath={`url(#${id})`}>
        <g transform={weather === "rain" ? "rotate(24 50 50)" : undefined}>
          {Array.from({ length: count }, (_, i) =>
            weather === "rain" ? (
              <rect key={i} x={at(i * step)} y="-20" width={at(step * ink)} height="140" />
            ) : (
              <rect key={i} x="0" y={at(i * step)} width="100" height={at(step * ink)} />
            ),
          )}
        </g>
      </g>
    </>
  );
}
