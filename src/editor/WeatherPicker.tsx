import { useRef } from "react";
import { WeatherIcon } from "../components/WeatherIcon";
import { TIME_LABEL, WEATHER_LABEL } from "../lib/sky";
import { TIMES, WEATHERS } from "../lib/types";
import { fieldProps, Pill, Reason } from "./fields";
import { LoginExpired } from "./LoginExpired";
import { chooseWeather, isStaleWeather, leaveTemp, typeTemp } from "./post-info";
import type { InfoProps } from "./PostInfo";
import type { WeatherLookup } from "./use-weather";

const NOTES = {
  looking: "날씨를 찾는 중이에요",
  missing: "그날의 날씨를 찾지 못했어요. 직접 골라 주세요",
  login: "",
};

/** 날씨, 기온, 시간대. 장소와 날짜로 저절로 채우고, 손대면 그대로 둔다. */
export function WeatherPicker({ post, change, reasons, lookup: { state, retry } }: InfoProps & { lookup: WeatherLookup }) {
  const { weather, temp, time, place, weatherMode, typed } = post;
  const auto = weatherMode === "auto";
  const section = useRef<HTMLElement>(null);
  return (
    <section ref={section} tabIndex={-1} aria-labelledby="info-weather-heading">
      <h3 id="info-weather-heading">날씨 · {auto ? "자동 입력" : "직접 입력"}</h3>
      <div className="info-pills" role="radiogroup" aria-label="날씨">
        {WEATHERS.map((each) => (
          <Pill key={each} name="info-weather" checked={weather === each} onPick={() => change((current) => chooseWeather(current, each))}>
            <WeatherIcon weather={each} time={time} />
            {WEATHER_LABEL[each]}
          </Pill>
        ))}
        {/* 자동일 때 비어 있는 것은 고른 것이 아니라 아직 모르는 것이다. */}
        <Pill name="info-weather" checked={weather === null && !auto} onPick={() => change((current) => chooseWeather(current, null))}>
          없음
        </Pill>
      </div>
      <p className="info-note" role="status">
        {state ? NOTES[state] : auto && !place && "장소를 정하면 자동으로 채워요"}
      </p>
      {state === "login" && <LoginExpired onRetry={retry} />}
      <div className="info-temp">
        <label htmlFor="info-temp">기온</label>
        {/* 아이폰의 숫자 자판에는 빼기가 없어서 보통 자판을 쓴다. */}
        <input
          {...fieldProps("temp", reasons)}
          type="text"
          autoComplete="off"
          // 곧 새로 채울 날씨에는 기온을 적을 수 없다.
          disabled={weather === null || isStaleWeather(post)}
          value={typed.temp ?? temp ?? ""}
          onChange={(event) => change((current) => typeTemp(current, event.target.value))}
          onBlur={() => change(leaveTemp)}
        />
        <span aria-hidden="true">°C</span>
        {!auto && place && (
          <button
            type="button"
            onClick={() => {
              section.current!.focus({ preventScroll: true });
              change({ weatherMode: "auto" });
            }}
          >
            자동으로 되돌리기
          </button>
        )}
      </div>
      <Reason field="temp" reasons={reasons} />
      <div className="info-pills" role="radiogroup" aria-label="시간대">
        {TIMES.map((each) => (
          <Pill key={each} name="info-time" checked={time === each} onPick={() => change({ time: each })}>
            {TIME_LABEL[each]}
          </Pill>
        ))}
      </div>
      <p className="info-credits">
        <a href="https://open-meteo.com/" target="_blank">
          날씨 자료 Open-Meteo
        </a>
      </p>
    </section>
  );
}
