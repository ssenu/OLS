import { coarse } from "../lib/geo";
import type { Song, TimeOfDay, Weather } from "../lib/types";

// 장소, 날씨, 노래를 우리 서버에 묻는다. 바깥 서비스에 직접 묻지 않는다.

const TIMEOUT_MS = 12_000;

export type FoundPlace = { name: string; address: string; lat: number; lng: number };
export type FoundWeather = { weather: Weather; temp: number } | { weather: null; temp: null };
export type SongStatus = "ok" | "blocked" | "not-found" | "unavailable";
export type FoundSong = { status: "ok"; title: string; artist: string } | { status: Exclude<SongStatus, "ok"> };

export const placesPath = (query: string) => `/api/places?${new URLSearchParams({ q: query })}`;
/** 핀을 조금 옮긴 것은 같은 주소라서 다시 묻지 않는다. */
export const weatherPath = ({ lat, lng }: { lat: number; lng: number }, date: string, time: TimeOfDay) =>
  `/api/weather?${new URLSearchParams({ lat: String(coarse(lat)), lng: String(coarse(lng)), date, time })}`;
export const songPath = (url: string) => `/api/song?${new URLSearchParams({ url })}`;
/** 영상 하나의 짧은 링크 */
export const songLink = ({ videoId }: Pick<Song, "videoId">) => `https://youtu.be/${videoId}`;

/** found가 없으면 problem은 보여줄 까닭이다. 서버가 까닭을 주지 않았으면 비어 있다. login: 로그인이 풀려서 찾지 못했다. */
export type Answer<T> = { found: T; login?: undefined } | { found?: undefined; problem: string; login?: true };

export type Asker = {
  /** 앞에 물은 것을 그만두고 새로 묻는다. 답이 오기 전에 또 묻거나 그만두면 null */
  ask<T>(path: string): Promise<Answer<T> | null>;
  stop(): void;
};

/** 잇달아 물으면 마지막에 물은 것의 답만 준다. */
export function createAsker(): Asker {
  let latest: AbortController | null = null;
  const stop = () => {
    latest?.abort();
    latest = null;
  };
  return {
    stop,
    async ask<T>(path: string) {
      stop();
      const mine = new AbortController();
      latest = mine;
      const timer = setTimeout(() => mine.abort(), TIMEOUT_MS);
      const answer = await get<T>(path, mine.signal);
      clearTimeout(timer);
      if (latest !== mine) return null;
      latest = null;
      return answer;
    },
  };
}

async function get<T>(path: string, signal: AbortSignal): Promise<Answer<T>> {
  try {
    const res = await fetch(path, { signal });
    if (res.status === 401) return { problem: "", login: true };
    const body = await res.json();
    return res.ok ? { found: body as T } : { problem: typeof body?.error === "string" ? body.error : "" };
  } catch {
    // 연결이 끊겼거나, 너무 오래 걸렸거나, JSON이 아닌 답이 왔다.
    return { problem: "" };
  }
}
