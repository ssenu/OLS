import { useEffect, useRef, useState } from "react";
import { createAsker, weatherPath, type FoundWeather } from "./lookups";
import { dateProblem, fillWeather } from "./post-info";
import type { PostState } from "./post-state";
import { today } from "./today";
import type { ChangePost } from "./use-block-actions";

/** 날짜와 핀을 잇달아 바꾸는 동안에는 묻지 않는다. */
const PAUSE_MS = 600;

/** looking: 찾는 중. missing: 찾았지만 없다. */
export type WeatherLookup = "looking" | "missing" | null;

/** 지금 찾아야 할 날씨. 직접 정했거나, 장소나 날짜가 없으면 null */
const wantedPath = ({ weatherMode, place, date, time }: PostState) =>
  weatherMode === "auto" && place && !dateProblem(date, today()) ? weatherPath(place, date, time) : null;

/** 자동(auto)인 동안 장소, 날짜, 시간대가 바뀌면 그때의 날씨를 찾아 채운다. */
export function useWeather(post: PostState, change: ChangePost): WeatherLookup {
  const wanted = wantedPath(post);
  const [answered, setAnswered] = useState<{ path: string; missing: boolean } | null>(null);
  const [asker] = useState(createAsker);
  /** 바로 앞에 찾아야 했던 것. 없었으면 기다리지 않고 바로 찾는다. */
  const before = useRef<string | null>(null);
  /** 이어 쓰는 글에 이미 있던 날씨가 어느 때의 것인지 */
  const [known] = useState(() => (post.weather ? wanted : null));

  useEffect(() => {
    const pause = before.current === null ? 0 : PAUSE_MS;
    before.current = wanted;
    if (wanted === null) return setAnswered(null);
    const timer = setTimeout(async () => {
      const answer = await asker.ask<FoundWeather>(wanted);
      if (!answer) return;
      const found = answer.found?.weather ? answer.found : null;
      // 보관해 둔 날씨는 지금 못 찾아도 그대로 둔다.
      const missing = !found && wanted !== known;
      setAnswered({ path: wanted, missing });
      // 답이 온 순간에 직접 고쳤으면 그것이 이긴다.
      if (found || missing) change((current) => (wantedPath(current) === wanted ? fillWeather(current, found ?? { weather: null, temp: null }) : current));
    }, pause);
    return () => {
      clearTimeout(timer);
      asker.stop();
    };
  }, [wanted, known, asker, change]);

  if (wanted === null) return null;
  if (answered?.path !== wanted) return "looking";
  return answered.missing ? "missing" : null;
}
