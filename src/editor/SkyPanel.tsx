import { useEffect, useRef } from "react";
import { WeatherMark } from "../components/WeatherMark";
import { dateParts } from "../lib/dates";
import { WEATHERS } from "../lib/types";
import { WEATHER_LABEL } from "../lib/weather";
import { fieldProps, Reason, type InfoProps } from "./fields";
import { LoginExpired } from "./LoginExpired";
import { Panel } from "./Panel";
import { chooseWeather, isStaleWeather, leaveTemp, typeTemp } from "./post-info";
import type { WeatherLookup } from "./use-weather";

const NOTES = {
  looking: "날씨를 찾는 중이에요",
  missing: "그날의 날씨를 찾지 못했어요. 직접 골라 주세요",
  login: "",
};

type Props = InfoProps & { lookup: WeatherLookup; onClose: () => void };

/** 날씨와 기온. 장소와 날짜로 저절로 채우고, 손대면 그대로 둔다. */
export function SkyPanel({ post, change, reasons, lookup: { state, retry }, onClose }: Props) {
  const { weather, temp, date, place, weatherMode, typed } = post;
  const auto = weatherMode === "auto";
  const panel = useRef<HTMLElement>(null);
  useEffect(() => (panel.current!.querySelector<HTMLElement>(":checked") ?? panel.current!).focus({ preventScroll: true }), []);

  function note() {
    if (!auto) return "직접 골랐어요.";
    if (state) return NOTES[state];
    const { month, day } = dateParts(date);
    return place ? `${month}월 ${day}일 ${place.name} 날씨로 채웠어요` : "장소를 정하면 자동으로 채워요";
  }

  return (
    <Panel ref={panel} name="날씨" onClose={onClose}>
      <h2>날씨</h2>
      <div className="skies" role="radiogroup" aria-label="날씨">
        {[...WEATHERS, null].map((each) => {
          // 자동일 때 비어 있는 것은 고른 것이 아니라 아직 모르는 것이다.
          const checked = weather === each && (each !== null || !auto);
          const pick = () => change((current) => chooseWeather(current, each));
          return (
            <label key={each ?? "none"}>
              {/* 이미 골라진 것을 눌러도 직접 고른 것이 된다. */}
              <input type="radio" name="info-weather" checked={checked} onChange={pick} onClick={() => checked && pick()} />
              <WeatherMark weather={each} />
              {each === null ? "없음" : WEATHER_LABEL[each]}
            </label>
          );
        })}
      </div>
      {weather !== null && (
        <div className="temp">
          <label htmlFor="info-temp">기온</label>
          {/* 아이폰의 숫자 자판에는 빼기가 없어서 보통 자판을 쓴다. */}
          <input
            {...fieldProps("temp", reasons)}
            type="text"
            autoComplete="off"
            // 곧 새로 채울 날씨에는 기온을 적을 수 없다.
            disabled={isStaleWeather(post)}
            value={typed.temp ?? temp ?? ""}
            onChange={(event) => change((current) => typeTemp(current, event.target.value))}
            onBlur={() => change(leaveTemp)}
          />
          <span aria-hidden="true">°</span>
        </div>
      )}
      <Reason field="temp" reasons={reasons} />
      <p className="panel-note">
        <span role="status">{note()}</span>{" "}
        {!auto && place && (
          <button
            type="button"
            onClick={() => {
              panel.current!.focus({ preventScroll: true });
              change({ weatherMode: "auto" });
            }}
          >
            자동으로 되돌리기
          </button>
        )}
      </p>
      {state === "login" && <LoginExpired onRetry={retry} />}
      <p className="info-credits">
        <a href="https://open-meteo.com/" target="_blank">
          날씨 자료 Open-Meteo
        </a>
      </p>
    </Panel>
  );
}
