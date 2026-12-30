import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import type { Song } from "../lib/types";
import { createMusic } from "../music/music";
import { createYouTubePlayer } from "../music/yt-adapter";

/** 구간을 고친 뒤 이만큼 가만히 있으면, 새 구간의 밖에 있던 노래를 처음으로 옮긴다. 끄는 동안 자꾸 옮기지 않는다. */
const SETTLE_MS = 300;
/** 켜기 전에 곡의 길이가 왔는지 보는 간격 */
const LENGTH_MS = 500;

/**
 * 글에서처럼 들어 보는 노래. 구간을 고치면 바로 따른다. 방문자의 재생 기록(ols-music)은 읽지도 남기지도 않는다.
 * song.videoId는 바뀌지 않아야 한다. on: 틀 수 있는 영상이다.
 * onFail: 틀 수 없는 영상이거나, 플레이어를 만들지 못했다(그러면 code가 없다).
 */
export function usePreview(song: Song, on: boolean, onFail: (code?: number) => void) {
  const host = useRef<HTMLDivElement>(null);
  const [{ player, music }] = useState(() => {
    const player = createYouTubePlayer(() => host.current!);
    return { player, music: createMusic(player, { preview: true }) };
  });
  const { status } = useSyncExternalStore(music.subscribe, music.getState, music.getState);
  useSyncExternalStore(music.subscribe, music.getProgress, music.getProgress);
  const [length, setLength] = useState(0);
  /** 한 번이라도 재생됐다. */
  const [heard, setHeard] = useState(false);
  if (status === "playing" && !heard) setHeard(true);
  const fail = useEffectEvent(onFail);
  const open = useEffectEvent(() => music.open(song));

  useEffect(() => {
    if (!on) return;
    const stop = player.onEvent((event, code) => event === "error" && fail(code));
    const onVisibility = () => music.setPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    open();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      music.close();
      player.destroy();
      setHeard(false);
      setLength(0);
    };
  }, [on, player, music]);

  // 유튜브는 길이를 알게 된 때를 알려 주지 않는다. 켜야만 알 수 있는 영상도 있다.
  useEffect(() => {
    if (!on || length > 0) return;
    const timer = setInterval(() => setLength(Math.floor(player.duration())), LENGTH_MS);
    return () => clearInterval(timer);
  }, [on, length, player]);

  const { start, end } = song;
  const isOutside = () => player.currentTime() < (start ?? 0) || (end !== null && player.currentTime() >= end);
  const settle = useEffectEvent(() => heard && isOutside() && music.seekTo(0));
  useEffect(() => {
    music.retime(start, end);
    const timer = setTimeout(settle, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [music, start, end]);

  return {
    /** 유튜브 화면이 들어갈 곳 */
    host,
    status,
    /** 곡의 길이(초). 아직 모르면 0 */
    length,
    heard,
    /** 지금 재생 위치(초) */
    now: () => player.currentTime(),
    at: heard ? player.currentTime() : (start ?? 0),
    /** 구간을 들어 보거나 멈춘다. */
    listen: () => (heard || status !== "paused" ? music.toggle() : music.restart(song)),
  };
}
