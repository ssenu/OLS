import { useEffect, useRef, useState } from "react";
import { createAsker, type FoundWeather } from "./lookups";
import { fillWeather, hasWeather, wantedWeather } from "./post-info";
import type { PostState } from "./post-state";
import { today } from "./today";
import type { ChangePost } from "./use-block-actions";

/** 날짜와 핀을 잇달아 바꾸는 동안에는 묻지 않는다. */
const PAUSE_MS = 600;

export type WeatherLookup = {
  /** looking: 찾는 중. missing: 찾았지만 없다. login: 로그인이 풀려서 찾지 못했다. */
  state: "looking" | "missing" | "login" | null;
  retry(): void;
};

/** 자동(auto)인 동안 장소나 날짜가 바뀌면 그날의 날씨를 찾아 채운다. */
export function useWeather(post: PostState, change: ChangePost): WeatherLookup {
  const wanted = wantedWeather(post, today());
  const found = hasWeather(post);
  /** 마지막으로 답을 들은 것 */
  const [answered, setAnswered] = useState<{ path: string; login: boolean } | null>(null);
  /** 다시 찾아 달라고 한 횟수 */
  const [retries, setRetries] = useState(0);
  const [asker] = useState(createAsker);
  /** 바로 앞에 찾아야 했던 것. 없었으면 기다리지 않고 바로 찾는다. */
  const before = useRef<string | null>(null);

  useEffect(() => {
    const pause = before.current === null ? 0 : PAUSE_MS;
    before.current = wanted;
    if (wanted === null || found) return setAnswered(null);
    const timer = setTimeout(async () => {
      const answer = await asker.ask<FoundWeather>(wanted);
      if (!answer) return;
      setAnswered({ path: wanted, login: answer.login === true });
      const fresh = answer.found?.weather ? answer.found : null;
      // 답이 온 순간에 직접 고쳤으면 그것이 이긴다.
      change((current) => (wantedWeather(current, today()) === wanted ? fillWeather(current, fresh, wanted) : current));
    }, pause);
    return () => {
      clearTimeout(timer);
      asker.stop();
    };
  }, [wanted, found, retries, asker, change]);

  const retry = () => {
    setAnswered(null);
    setRetries((count) => count + 1);
  };
  const state =
    wanted === null || found ? null
    : answered?.path !== wanted ? "looking"
    : answered.login ? "login"
    : "missing";
  return { state, retry };
}
