import { chipOf, TIME_LABEL, WEATHER_LABEL } from "../lib/sky";
import type { TimeOfDay, Weather } from "../lib/types";
import { WeatherIcon } from "./WeatherIcon";

type Props = {
  weather: Weather | null;
  temp: number | null;
  time: TimeOfDay;
  /** 목록의 좁은 줄에서는 날씨 색을 칠하고 그림과 온도만 보인다. 이름은 읽어 주기만 한다. */
  compact?: boolean;
};

/** "비 6° · 밤". 날씨를 안 고른 글에는 아무것도 없다. compact가 아니면 유리 카드 위에 놓는다. */
export function WeatherChip({ weather, temp, time, compact = false }: Props) {
  if (weather === null) return null;
  const degrees = temp === null ? "" : `${Math.round(temp)}°`;
  const icon = <WeatherIcon weather={weather} time={time} />;
  if (!compact) {
    return (
      <span className="ols-chip">
        {icon}
        {`${WEATHER_LABEL[weather]}${degrees && ` ${degrees}`} · ${TIME_LABEL[time]}`}
      </span>
    );
  }
  const { stops, text } = chipOf({ weather, time });
  return (
    <span className="ols-chip" style={{ color: text, background: `linear-gradient(135deg, ${stops.join(", ")})` }}>
      {icon}
      {/* 온도가 없으면 날씨 이름이 그 자리에 보인다. */}
      {degrees ? (
        <>
          <span className="ols-sr">{`${WEATHER_LABEL[weather]} · ${TIME_LABEL[time]} `}</span>
          {degrees}
        </>
      ) : (
        <>
          {WEATHER_LABEL[weather]}
          <span className="ols-sr">{` · ${TIME_LABEL[time]}`}</span>
        </>
      )}
    </span>
  );
}
